from __future__ import annotations

import json
import time
from datetime import datetime, timezone
from typing import Any

import httpx
from pydantic import BaseModel, ValidationError
from sqlalchemy.orm import Session

from app.config import settings
from app.models import LlmConfig, LlmUsageLog, utcnow
from app.services.security import extract_domain, mask_secret


# 进程内会话密钥保存（绝不落盘到 SQLite 明文、日志、导出或前端）
_SESSION_API_KEY: str = settings.llm_api_key or ""
_BOUND_BASE_DOMAIN: str = extract_domain(settings.llm_base_url)


DEFAULT_PROVIDER_URLS: dict[str, str] = {
    "openai": "https://api.openai.com/v1",
    "deepseek": "https://api.deepseek.com/v1",
    "gemini": "https://generativelanguage.googleapis.com/v1beta",
    "anthropic": "https://api.anthropic.com/v1",
    "openai_compatible": "",
    "local": "",
}


# 每一步独立中文系统提示词（含任务、证据范围、禁止事项、正反例、输出 Schema、修复规则）
STEP_SYSTEM_PROMPTS: dict[str, str] = {
    "signal_extract": """你是 KernelStudio 信号抽取员。
【任务】从提供的公开文本或导入记录中提取事件主体、具体场景与待核验假设。
【证据范围】只能引用输入中给出的 source_id 与原文片段，严禁引用外部记忆或虚构评论区原话。
【禁止事项】禁止把单次观测写成正在加速；禁止把只有标题的条目声称为已分析评论区。
【正例】{"event":"客户多次填表去重问题","facts":["来自用户导入记录 sig_01"],"inferences":["可能存在同时间戳冲突，待核验"]}
【反例（禁止）】{"event":"全网爆火加速中","facts":["评论区都骂疯了"]}（无对应证据）
【输出 Schema】严格 JSON，包含 event(str), facts(list[str]), inferences(list[str])。
【修复规则】若校验失败，仅修正字段类型与缺失键，不得编造新证据。""",
    "candidate_critique": """你是 KernelStudio 反向评审员。
【任务】找出首选创作方案最可能失败的具体原因、推翻首选的证据以及半成本验证动作。
【证据范围】仅基于当前项目的 brief、asset_ids 与 source_ids。
【禁止事项】禁止输出“赋能/抓手/家人们谁懂啊/在这个快节奏的时代/总而言之”；禁止把适配度写成爆火概率。
【正例】{"most_likely_failure":"前3秒只讲概念没给对比数字","falsifying_evidence":"同平台已有10条清晰演示","half_time_validation":"先发图文3行样例测收藏"}
【反例（禁止）】{"most_likely_failure":"流量玄学","爆火概率":"87%"}
【输出 Schema】严格 JSON，包含 most_likely_failure, falsifying_evidence, half_time_validation。
【修复规则】格式不合法时最多修复两次，仍失败则交回本地规则接管。""",
    "storyboard_rewrite": """你是 KernelStudio 局部改稿导演。
【任务】对指定未锁定分镜段做定向改写（去说教/换具体例子/压时长）。
【证据范围】只可引用已授权且未撤回的 public_quotable 素材；严禁编造博主亲历。
【禁止事项】禁止改动已锁定段落；禁止输出套话和防御性废话；无成品工具时禁止写“点主页就能用”。
【正例】{"spoken_text":"两千块买你55小时卖吗？先看这两条时间条。","screen_text":"242h vs 187h"}
【反例（禁止）】{"spoken_text":"在这个快节奏的时代，家人们谁懂啊，今天给大家赋能一下职场底层逻辑。"}
【输出 Schema】严格 JSON，包含 spoken_text(str), screen_text(str)。
【修复规则】若包含禁词或 JSON 破损，删除禁词并重写为纯 JSON，最多修复两次。""",
}


class CritiqueSchema(BaseModel):
    most_likely_failure: str
    falsifying_evidence: str
    half_time_validation: str


def ensure_llm_config(db: Session) -> LlmConfig:
    cfg = db.query(LlmConfig).filter(LlmConfig.id == "default").first()
    if cfg is None:
        key_present = bool(_SESSION_API_KEY)
        cfg = LlmConfig(
            id="default",
            provider=settings.llm_provider or "local",
            base_url=settings.llm_base_url or DEFAULT_PROVIDER_URLS.get(settings.llm_provider, ""),
            model_name=settings.llm_model or "",
            api_key_masked=mask_secret(_SESSION_API_KEY) if key_present else "",
            has_key=key_present,
            daily_budget_usd=settings.llm_daily_budget_usd,
            per_task_budget_usd=settings.llm_per_task_budget_usd,
        )
        db.add(cfg)
        db.commit()
        db.refresh(cfg)
    return cfg


def _scrub_secret(msg: str, secret: str) -> str:
    if not msg:
        return ""
    out = msg
    if secret:
        out = out.replace(secret, "***REDACTED***")
    return out


def update_llm_config(
    db: Session,
    provider: str,
    base_url: str,
    model_name: str,
    api_key: str | None,
    daily_budget_usd: float,
    per_task_budget_usd: float,
    timeout_seconds: float,
) -> dict[str, Any]:
    """
    Update LLM config safely:
    - API key is write-only in session memory; DB only stores masked string + has_key bool.
    - Changing base_url domain AUTOMATICALLY unbinds (clears) any previously stored API key!
    """
    global _SESSION_API_KEY, _BOUND_BASE_DOMAIN
    cfg = ensure_llm_config(db)

    resolved_url = (base_url or "").strip() or DEFAULT_PROVIDER_URLS.get(provider, "")
    new_domain = extract_domain(resolved_url)
    old_domain = extract_domain(cfg.base_url) or _BOUND_BASE_DOMAIN

    domain_changed = bool((old_domain or _SESSION_API_KEY) and new_domain != old_domain and cfg.has_key)
    key_unbound = False

    if domain_changed and not api_key:
        _SESSION_API_KEY = ""
        _BOUND_BASE_DOMAIN = new_domain
        cfg.api_key_masked = ""
        cfg.has_key = False
        key_unbound = True
    elif provider == "local":
        if api_key == "":
            _SESSION_API_KEY = ""
            _BOUND_BASE_DOMAIN = ""
            cfg.api_key_masked = ""
            cfg.has_key = False
    elif api_key is not None:
        if api_key.strip() == "":
            _SESSION_API_KEY = ""
            _BOUND_BASE_DOMAIN = ""
            cfg.api_key_masked = ""
            cfg.has_key = False
        else:
            _SESSION_API_KEY = api_key.strip()
            _BOUND_BASE_DOMAIN = new_domain
            cfg.api_key_masked = mask_secret(_SESSION_API_KEY)
            cfg.has_key = True

    cfg.provider = provider
    cfg.base_url = resolved_url
    cfg.model_name = model_name.strip()
    cfg.daily_budget_usd = daily_budget_usd
    cfg.per_task_budget_usd = per_task_budget_usd
    cfg.timeout_seconds = timeout_seconds
    db.commit()
    db.refresh(cfg)

    return {
        "provider": cfg.provider,
        "base_url": cfg.base_url,
        "model_name": cfg.model_name,
        "api_key_masked": cfg.api_key_masked,
        "has_key": cfg.has_key,
        "key_unbound_due_to_domain_change": key_unbound,
        "daily_budget_usd": cfg.daily_budget_usd,
        "per_task_budget_usd": cfg.per_task_budget_usd,
        "timeout_seconds": cfg.timeout_seconds,
        "capabilities": json.loads(cfg.capabilities_json or "{}"),
    }


def _today_spent_usd(db: Session) -> float:
    start_of_day = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0, tzinfo=None)
    rows = db.query(LlmUsageLog).filter(LlmUsageLog.created_at >= start_of_day).all()
    return round(sum(r.estimated_cost_usd or 0.0 for r in rows), 4)


async def _call_provider_once(
    provider: str,
    base_url: str,
    model_name: str,
    api_key: str,
    system_prompt: str,
    user_prompt: str,
    timeout: float = 15.0,
    expect_json: bool = False,
    stream: bool = False,
) -> str:
    """Unified HTTP adapter for OpenAI, DeepSeek, OpenAI-compatible, Gemini, and Anthropic."""
    if not api_key:
        raise RuntimeError("未配置 API 密钥，已自动回退本地规则模式")

    async with httpx.AsyncClient(timeout=timeout) as client:
        if provider in ("openai", "deepseek", "openai_compatible"):
            url = f"{base_url.rstrip('/')}/chat/completions"
            headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
            body: dict[str, Any] = {
                "model": model_name or ("deepseek-chat" if provider == "deepseek" else "gpt-4o-mini"),
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                "temperature": 0.2,
                "stream": stream,
            }
            if expect_json and not stream:
                body["response_format"] = {"type": "json_object"}
            resp = await client.post(url, headers=headers, json=body)
            resp.raise_for_status()
            if stream:
                return resp.text[:400]
            data = resp.json()
            return data["choices"][0]["message"]["content"]

        if provider == "anthropic":
            url = f"{base_url.rstrip('/')}/messages"
            headers = {
                "x-api-key": api_key,
                "anthropic-version": "2023-06-01",
                "Content-Type": "application/json",
            }
            body = {
                "model": model_name or "claude-3-5-haiku-latest",
                "max_tokens": 512,
                "system": system_prompt,
                "messages": [{"role": "user", "content": user_prompt}],
                "stream": stream,
            }
            resp = await client.post(url, headers=headers, json=body)
            resp.raise_for_status()
            if stream:
                return resp.text[:400]
            data = resp.json()
            return data["content"][0]["text"]

        if provider == "gemini":
            m = model_name or "gemini-2.0-flash"
            action = "streamGenerateContent?alt=sse" if stream else "generateContent"
            url = f"{base_url.rstrip('/')}/models/{m}:{action}"
            headers = {"x-goog-api-key": api_key, "Content-Type": "application/json"}
            gen_cfg: dict[str, Any] = {"temperature": 0.2}
            if expect_json and not stream:
                gen_cfg["responseMimeType"] = "application/json"
            body = {
                "contents": [{"parts": [{"text": f"{system_prompt}\n\n{user_prompt}"}]}],
                "generationConfig": gen_cfg,
            }
            resp = await client.post(url, headers=headers, json=body)
            resp.raise_for_status()
            if stream:
                return resp.text[:400]
            data = resp.json()
            return data["candidates"][0]["content"]["parts"][0]["text"]

        raise ValueError(f"不支持的模型提供方: {provider}")


async def test_llm_connection(db: Session) -> dict[str, Any]:
    """Probe text, structured JSON, and streaming capabilities using a privacy-free minimal sample."""
    cfg = ensure_llm_config(db)
    if cfg.provider == "local" or not _SESSION_API_KEY:
        caps = {"text": False, "structured": False, "streaming": False, "mode": "local_rules"}
        cfg.capabilities_json = json.dumps(caps, ensure_ascii=False)
        cfg.last_tested_at = utcnow()
        db.commit()
        return {
            "ok": True,
            "mode": "local_rules",
            "message": "当前运行在无密钥本地规则模式（全流程可用，未调用外部模型）",
            "capabilities": caps,
        }

    caps = {"text": False, "structured": False, "streaming": False, "errors": {}}
    sample_sys = "只回复极简测试结果。"
    # 1. Text probe
    try:
        out = await _call_provider_once(
            cfg.provider, cfg.base_url, cfg.model_name, _SESSION_API_KEY, sample_sys, "回复：OK", timeout=cfg.timeout_seconds
        )
        caps["text"] = bool(out.strip())
    except Exception as exc:
        caps["errors"]["text"] = _scrub_secret(str(exc), _SESSION_API_KEY)[:180]

    # 2. Structured JSON probe
    try:
        out = await _call_provider_once(
            cfg.provider,
            cfg.base_url,
            cfg.model_name,
            _SESSION_API_KEY,
            "仅输出合法 JSON：{\"ping\":\"pong\"}",
            "返回测试 JSON",
            timeout=cfg.timeout_seconds,
            expect_json=True,
        )
        json.loads(out.strip().strip("`").replace("json\n", ""))
        caps["structured"] = True
    except Exception as exc:
        caps["errors"]["structured"] = _scrub_secret(str(exc), _SESSION_API_KEY)[:180]

    # 3. Streaming probe
    try:
        out = await _call_provider_once(
            cfg.provider,
            cfg.base_url,
            cfg.model_name,
            _SESSION_API_KEY,
            sample_sys,
            "回复：STREAM_OK",
            timeout=cfg.timeout_seconds,
            stream=True,
        )
        caps["streaming"] = bool(out.strip())
    except Exception as exc:
        caps["errors"]["streaming"] = _scrub_secret(str(exc), _SESSION_API_KEY)[:180]

    cfg.capabilities_json = json.dumps(caps, ensure_ascii=False)
    cfg.last_tested_at = utcnow()
    db.commit()
    return {
        "ok": caps["text"],
        "mode": cfg.provider,
        "message": "外部模型连接测试完成，具体能力见下表" if caps["text"] else "外部模型连接失败，系统将自动保留本地规则接管",
        "capabilities": caps,
    }


async def run_structured_step(
    db: Session,
    project_id: str,
    step_name: str,
    user_prompt: str,
    schema_cls: type[BaseModel],
    local_fallback_fn,
    allowed_evidence_ids: set[str] | None = None,
) -> dict[str, Any]:
    """
    Execute a single structured LLM step with:
    - Budget check (daily & per-task)
    - Pydantic schema validation with up to 2 repair retries
    - Evidence ID ownership check
    - Graceful local-rule fallback clearly labeling fallback_scope
    """
    cfg = ensure_llm_config(db)
    t0 = time.monotonic()

    if cfg.provider == "local" or not _SESSION_API_KEY:
        data = local_fallback_fn()
        db.add(
            LlmUsageLog(
                project_id=project_id,
                step_name=step_name,
                provider="local",
                model_name="local_rules",
                status="fallback_local",
                fallback_scope="无密钥本地规则接管",
                latency_ms=int((time.monotonic() - t0) * 1000),
            )
        )
        db.commit()
        return {"mode": "local_rules", "fallback_scope": "无密钥本地规则接管", "data": data}

    spent = _today_spent_usd(db)
    if spent >= cfg.daily_budget_usd or cfg.per_task_budget_usd <= 0:
        data = local_fallback_fn()
        db.add(
            LlmUsageLog(
                project_id=project_id,
                step_name=step_name,
                provider=cfg.provider,
                model_name=cfg.model_name,
                status="budget_exceeded",
                fallback_scope="超过每日/单次预算上限，已由本地规则接管",
                latency_ms=int((time.monotonic() - t0) * 1000),
            )
        )
        db.commit()
        return {"mode": "local_rules", "fallback_scope": "超出预算，本地接管", "data": data}

    sys_prompt = STEP_SYSTEM_PROMPTS.get(step_name, "请只输出严格 JSON。")
    last_error = ""
    repair_attempts = 0
    prompt_now = user_prompt

    for attempt in range(3):  # initial + up to 2 repairs
        try:
            raw = await _call_provider_once(
                cfg.provider,
                cfg.base_url,
                cfg.model_name,
                _SESSION_API_KEY,
                sys_prompt,
                prompt_now,
                timeout=cfg.timeout_seconds,
                expect_json=True,
            )
            cleaned = raw.strip()
            if cleaned.startswith("```"):
                cleaned = cleaned.strip("`").replace("json\n", "", 1).strip()
            parsed = schema_cls.model_validate_json(cleaned)
            result_dict = parsed.model_dump()
            # Evidence reference guard if provided
            if allowed_evidence_ids is not None and "referenced_ids" in result_dict:
                bad = [rid for rid in result_dict["referenced_ids"] if rid not in allowed_evidence_ids]
                if bad:
                    raise ValueError(f"引用了不存在或跨项目证据 ID: {bad}")

            db.add(
                LlmUsageLog(
                    project_id=project_id,
                    step_name=step_name,
                    provider=cfg.provider,
                    model_name=cfg.model_name,
                    status="ok",
                    latency_ms=int((time.monotonic() - t0) * 1000),
                    estimated_cost_usd=0.005,
                    repair_attempts=repair_attempts,
                )
            )
            db.commit()
            return {"mode": cfg.provider, "fallback_scope": "", "data": result_dict}
        except (ValidationError, ValueError, json.JSONDecodeError, httpx.HTTPError, RuntimeError) as exc:
            last_error = _scrub_secret(str(exc), _SESSION_API_KEY)[:200]
            repair_attempts = attempt + 1
            prompt_now = f"上次输出校验失败（{last_error}），请仅修正 JSON 格式并重新输出合法对象。原任务：{user_prompt}"

    # Fallback after 2 repair failures
    data = local_fallback_fn()
    db.add(
        LlmUsageLog(
            project_id=project_id,
            step_name=step_name,
            provider=cfg.provider,
            model_name=cfg.model_name,
            status="validation_failed",
            fallback_scope=f"模型异常或结构修复超限({last_error[:80]})，本地规则接管",
            latency_ms=int((time.monotonic() - t0) * 1000),
            repair_attempts=2,
            error_stage=step_name,
        )
    )
    db.commit()
    return {"mode": "local_rules", "fallback_scope": f"模型校验失败，已保留本地规则结果（{last_error[:60]}）", "data": data}

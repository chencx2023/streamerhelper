from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal

import httpx
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy.orm import Session

from app.config import settings
from app.models import LlmConfig, LlmUsageLog, utcnow
from app.services.security import extract_domain, mask_secret


# 进程内按 DB 路径隔离的会话密钥缓存（绝不写入 SQLite 明文、日志、导出或前端）
_SESSION_API_KEYS: dict[str, str] = {}
_BOUND_BASE_DOMAINS: dict[str, str] = {}
_VAULT_LOADED_FOR: set[str] = set()

# 兼容旧代码直接引用的模块级只读镜像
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

PROVIDER_DISPLAY_NAMES: dict[str, str] = {
    "openai": "OpenAI",
    "deepseek": "DeepSeek",
    "gemini": "Gemini",
    "anthropic": "Anthropic",
    "openai_compatible": "自定义兼容模型",
    "local": "本地规则引擎",
}

# 每百万 Token 参考单价（USD: input_per_1m, output_per_1m）
MODEL_PRICING_PER_1M: dict[str, tuple[float, float]] = {
    "deepseek-chat": (0.27, 1.10),
    "deepseek-flash": (0.14, 0.28),
    "deepseek-reasoner": (0.55, 2.19),
    "gpt-4o-mini": (0.15, 0.60),
    "gpt-4o": (2.50, 10.00),
    "gpt-4.1-mini": (0.40, 1.60),
    "gpt-4.1": (2.00, 8.00),
    "gemini-2.0-flash": (0.10, 0.40),
    "gemini-2.5-flash": (0.15, 0.60),
    "gemini-2.5-pro": (1.25, 10.00),
    "claude-3-5-haiku": (0.80, 4.00),
    "claude-3-5-sonnet": (3.00, 15.00),
    "claude-3-7-sonnet": (3.00, 15.00),
}

PROVIDER_FALLBACK_PRICING_PER_1M: dict[str, tuple[float, float]] = {
    "deepseek": (0.27, 1.10),
    "gemini": (0.15, 0.60),
    "openai": (0.30, 1.20),
    "anthropic": (1.00, 5.00),
    "openai_compatible": (0.30, 1.20),
}


class ProviderText(str):
    """String subclass carrying real token usage metadata while remaining 100% str-compatible."""

    prompt_tokens: int
    completion_tokens: int

    def __new__(cls, text: str, prompt_tokens: int = 0, completion_tokens: int = 0):
        obj = super().__new__(cls, text)
        obj.prompt_tokens = max(0, int(prompt_tokens or 0))
        obj.completion_tokens = max(0, int(completion_tokens or 0))
        return obj


def estimate_llm_cost_usd(
    provider: str,
    model_name: str,
    prompt_tokens: int,
    completion_tokens: int,
    prompt_text: str = "",
    completion_text: str = "",
) -> float:
    """Calculate real LLM invocation cost from provider usage tokens (fallback to char-based estimate if missing)."""
    p_tok = prompt_tokens if prompt_tokens > 0 else max(1, len(prompt_text) // 2)
    c_tok = completion_tokens if completion_tokens > 0 else max(1, len(completion_text) // 2)

    m_lower = (model_name or "").lower()
    in_rate, out_rate = PROVIDER_FALLBACK_PRICING_PER_1M.get(provider, (0.30, 1.20))
    for prefix, rates in MODEL_PRICING_PER_1M.items():
        if prefix in m_lower:
            in_rate, out_rate = rates
            break

    cost = (p_tok / 1_000_000.0) * in_rate + (c_tok / 1_000_000.0) * out_rate
    return round(max(cost, 0.000001), 6)


# ============================================================================
# 本地加密持久化 Vault（位于 data/.llm_vault.json，绝不入库 SQLite，已 gitignore）
# ============================================================================


def _db_scope_key() -> str:
    return str(settings.resolved_db_path.resolve())


def _vault_paths() -> tuple[Path, Path]:
    base_dir = settings.resolved_db_path.parent
    return base_dir / ".llm_vault.json", base_dir / ".llm_vault.key"


def _get_or_create_vault_key(key_path: Path) -> bytes:
    if key_path.exists():
        raw = key_path.read_bytes().strip()
        try:
            decoded = base64.urlsafe_b64decode(raw)
            if len(decoded) == 32:
                return decoded
        except Exception:
            pass
    key = secrets.token_bytes(32)
    key_path.parent.mkdir(parents=True, exist_ok=True)
    key_path.write_bytes(base64.urlsafe_b64encode(key))
    try:
        os.chmod(key_path, 0o600)
    except OSError:
        pass
    return key


def _keystream(key: bytes, nonce: bytes, length: int) -> bytes:
    out = bytearray()
    counter = 0
    while len(out) < length:
        block = hmac.new(key, nonce + counter.to_bytes(4, "big"), hashlib.sha256).digest()
        out.extend(block)
        counter += 1
    return bytes(out[:length])


def _encrypt_secret(plaintext: str, key: bytes) -> dict[str, str]:
    nonce = secrets.token_bytes(16)
    pt = plaintext.encode("utf-8")
    ks = _keystream(key, nonce, len(pt))
    ct = bytes(a ^ b for a, b in zip(pt, ks))
    mac = hmac.new(key, nonce + ct, hashlib.sha256).digest()
    return {
        "v": "1",
        "nonce": base64.urlsafe_b64encode(nonce).decode("ascii"),
        "ct": base64.urlsafe_b64encode(ct).decode("ascii"),
        "mac": base64.urlsafe_b64encode(mac).decode("ascii"),
    }


def _decrypt_secret(blob: dict[str, Any], key: bytes) -> str:
    nonce = base64.urlsafe_b64decode(str(blob["nonce"]).encode("ascii"))
    ct = base64.urlsafe_b64decode(str(blob["ct"]).encode("ascii"))
    mac = base64.urlsafe_b64decode(str(blob["mac"]).encode("ascii"))
    expected = hmac.new(key, nonce + ct, hashlib.sha256).digest()
    if not hmac.compare_digest(mac, expected):
        raise ValueError("Vault integrity check failed")
    ks = _keystream(key, nonce, len(ct))
    pt = bytes(a ^ b for a, b in zip(ct, ks))
    return pt.decode("utf-8")


def _save_vault(provider: str, base_url: str, model_name: str, api_key: str) -> None:
    vault_path, key_path = _vault_paths()
    if not api_key:
        if vault_path.exists():
            try:
                vault_path.unlink()
            except OSError:
                pass
        return
    key = _get_or_create_vault_key(key_path)
    payload = {
        "provider": provider,
        "base_url": base_url,
        "model_name": model_name,
        "domain": extract_domain(base_url),
        "secret": _encrypt_secret(api_key, key),
        "updated_at": utcnow().isoformat(),
    }
    vault_path.parent.mkdir(parents=True, exist_ok=True)
    vault_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    try:
        os.chmod(vault_path, 0o600)
    except OSError:
        pass


def _load_vault_if_needed() -> dict[str, str] | None:
    scope = _db_scope_key()
    if scope in _VAULT_LOADED_FOR:
        return None
    _VAULT_LOADED_FOR.add(scope)
    vault_path, key_path = _vault_paths()
    if vault_path.exists() and key_path.exists():
        try:
            data = json.loads(vault_path.read_text(encoding="utf-8"))
            key = _get_or_create_vault_key(key_path)
            secret = _decrypt_secret(data["secret"], key)
            if secret:
                _set_session_secret(secret, data.get("domain") or extract_domain(data.get("base_url", "")))
                return {
                    "provider": str(data.get("provider") or ""),
                    "base_url": str(data.get("base_url") or ""),
                    "model_name": str(data.get("model_name") or ""),
                    "api_key": secret,
                }
        except Exception:
            pass
    # Fallback to environment variable if configured
    if settings.llm_api_key:
        _set_session_secret(settings.llm_api_key, extract_domain(settings.llm_base_url))
    return None


def _get_session_secret() -> str:
    _load_vault_if_needed()
    return _SESSION_API_KEYS.get(_db_scope_key(), "")


def _get_bound_domain() -> str:
    _load_vault_if_needed()
    return _BOUND_BASE_DOMAINS.get(_db_scope_key(), "")


def _set_session_secret(secret: str, domain: str) -> None:
    global _SESSION_API_KEY, _BOUND_BASE_DOMAIN
    scope = _db_scope_key()
    _SESSION_API_KEYS[scope] = secret
    _BOUND_BASE_DOMAINS[scope] = domain
    _SESSION_API_KEY = secret
    _BOUND_BASE_DOMAIN = domain


def reset_llm_memory_cache() -> None:
    """Clear in-memory key cache (useful for tests simulating backend restart)."""
    global _SESSION_API_KEY, _BOUND_BASE_DOMAIN
    scope = _db_scope_key()
    _SESSION_API_KEYS.pop(scope, None)
    _BOUND_BASE_DOMAINS.pop(scope, None)
    _VAULT_LOADED_FOR.discard(scope)
    _SESSION_API_KEY = ""
    _BOUND_BASE_DOMAIN = ""


# ============================================================================
# 中文网感系统提示词与严格 Pydantic Schema
# ============================================================================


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
    "three_layer_kernel_extract": """你是顶级中文短视频与小红书/B站爆款选题总编，擅长用「三层剥洋葱法」从热点新闻、帖文与高赞评论里挖出真正能打动普通人的共鸣内核。
【核心任务】基于输入的标题、正文摘要及高赞评论（如有），输出严格 JSON 结构的三层剥洋葱拆解：
1. L1 表层梗与半衰期：
   - 提炼最抓眼球的表层梗/槽点（surface_meme）和客观事件摘要（event_summary）；
   - 区分已观测事实（verified_facts）与待核验推断（title_only_inferences）；
   - 给出冷静的半衰期判断（half_life，如“24小时情绪快消梗，追晚了没人看”或“常青实用卡点，半年后仍有人搜”）；
   - 若未提供多轮快照，remaining_window_note 绝不编造“还剩X天”；若 has_comments=false，绝不声称已分析评论区。
2. L2 旧规训 vs 新共识冲突（或具体操作卡点）：
   - 识别真正刺痛普通人的核心矛盾：社会/职场/生活里的「旧规训 vs 新共识」冲突（old_norm_vs_new_consensus）；
   - 若本身是实用教程/工具操作题，诚实写成“实用操作卡点”，绝不强行拔高到空洞价值观对立；
   - 写清受众真正想要什么（audience_wants）、卡在哪（blocked_by）、选错/做错的代价（cost_if_wrong）。
3. L3 底层常青情绪母题：
   - 归类 demand_type 为「情绪母题 / 实用任务 / 娱乐体验」之一；
   - 命名一个极有中文网感、一针见血的母题名（kernel_name）和底层常青情绪母题（evergreen_emotion_motif，如“体面幻觉破灭后的止损欲”“隐性时间被白嫖的窒息感”“怕一步点错毁掉原文件的防错焦虑”）；
   - 给出 1 句直戳人心的生活洞察（life_insight）、心理机制（psych_mechanism），以及 3 个普通人明天就会遇到的具体生活场景（three_scenarios，必须够具体，带时间/动作/纠结）；
   - 补充 1~2 条犀利反例（counterexamples）与当前未知项（unknowns）。
【网感与合规禁令】
- 严禁官僚味/AI味废话：“赋能、抓手、家人们谁懂啊、在这个快节奏的时代、总而言之、底层逻辑闭环、颠覆认知、众所周知”。
- 只能基于输入事实与评论，禁止虚构评论区原话或明星内幕。
- 只输出纯 JSON 对象，不要包含 markdown 代码块或额外解释文字。""",
    "persona_angles_generate": """你是懂人性与平台算法的中文短视频总策划，为指定博主量身定制 3 个真正差异化的切入立意。
【核心任务】严格融合博主背景、目标观众、五维表达风格滑块（共情/锐度/荒诞/反思/实操）与已授权素材，输出 3 个彼此明显不同的立意（必须至少改变「观众要做出的决定 / 证明方法 / 结尾动作」中的两项）。
【语言要求】
- 口语化、有网感、直给画面与冲突，拒绝“赋能/抓手/家人们谁懂啊/在这个快节奏的时代/总而言之/底层逻辑闭环/颠覆认知/众所周知”。
- 严禁替博主编造未在素材中出现的个人亲历；只输出严格合法的 JSON 对象。""",
    "persona_storyboard_generate": """你是金牌中文短视频分镜导演 + Vibe Coding 互动工具产品经理。
【核心任务】严格融合输入中的：
1. 博主长期人设背景、专业边界、出镜隐私限制、已确认语言习惯；
2. 五维表达风格滑块权重（0~100：empathy 共情温度、sharpness 锐度金句、absurdity 荒诞反差、reflection 反思留白、practicality 硬核实操——高权重维度必须在台词语气和结构中肉眼可见！）；
3. 所选栏目容器（如有 fixed_opening / visual_rules / minimal_shoot_method 必须自然融入）；
4. 禁词黑名单（严禁出现任何禁区词以及“赋能/抓手/家人们谁懂啊/在这个快节奏的时代/总而言之/底层逻辑闭环/颠覆认知/众所周知”）；
5. 已授权 public_quotable 素材（严禁编造亲历）与锁定原话（如有 locked_sentence，第 1 镜 spoken_text 必须原样保留）。

【输出要求】严格输出纯 JSON，包含：
- angles: 3 个差异化立意（index 0,1,2，每个含 name, audience, decision_to_make, core_point, proof_method, format_hint, ending, expected_reaction, risk）
- titles: 3 个极具点击欲但不标题党的中文标题（适配目标平台语境）
- cover_text: 12~18 字封面大字
- hooks: 3 条前 3 秒生死钩子（type 必须依次为 "结果反差"、"具体问题"、"视觉动作"；要求第一句话就能把人定在屏幕前，绝不寒暄）
- recommended_hook_index: 0/1/2 及 recommended_hook_reason
- storyboard: 4~5 镜完整可实拍分镜，每镜含 index, camera_action, spoken_text（自然口语、短句、按五维权重定调，可直接照念）, screen_text（屏幕大字）, asset_ref, emotion_sound, viewer_question, payoff_flag（至少 1 镜为 true 表示核心兑现镜头）, ai_prompts（仅在要求视觉提示词时填 jimeng/keling/midjourney，否则空对象）
- prep_checklist (3~4 条开拍准备清单), shoot_order (3 条拍摄顺序)
- pinned_comment (1 条能引爆评论区代入感的置顶评论)
- next_episode_promise (1 条只改单一变量的下期钩子)
- interactive_tool_vibe_prompt: 一段可直接复制给 AI 写代码的「单文件 HTML 互动小工具（适配小红书/B站 Toy 互动网页）」Vibe Coding 提示词，紧扣本期主题设计具体输入项、趣味可视化反馈、本地隐私计算、防 NaN 校验和可截图分享结果卡片！若 has_artifact=false，口播和置顶评论严禁写“点主页就能用”。
只输出纯 JSON 对象，不要包含额外解释。""",
}


class CritiqueSchema(BaseModel):
    most_likely_failure: str
    falsifying_evidence: str
    half_time_validation: str


class StoryboardRewriteSchema(BaseModel):
    spoken_text: str
    screen_text: str = ""


class L1KernelSchema(BaseModel):
    event_summary: str
    surface_meme: str = ""
    half_life: str = ""
    verified_facts: list[str] = Field(default_factory=list)
    title_only_inferences: list[str] = Field(default_factory=list)
    lifecycle: Literal["new", "rising", "flat", "falling", "evergreen", "unknown"] = "unknown"
    remaining_window_note: str = ""


class L2KernelSchema(BaseModel):
    conflict_type: str
    old_norm_vs_new_consensus: str = ""
    audience_wants: str
    blocked_by: str
    cost_if_wrong: str


class L3KernelSchema(BaseModel):
    demand_type: Literal["情绪母题", "实用任务", "娱乐体验"] = "实用任务"
    kernel_name: str
    evergreen_emotion_motif: str = ""
    life_insight: str
    psych_mechanism: str
    three_scenarios: list[str] = Field(default_factory=list)


class ThreeLayerKernelSchema(BaseModel):
    entities: list[str] = Field(default_factory=list)
    amateur_friendly: bool = True
    celebrity_downweighted: bool = False
    lifecycle: Literal["new", "rising", "flat", "falling", "evergreen", "unknown"] = "unknown"
    l1: L1KernelSchema
    l2: L2KernelSchema
    l3: L3KernelSchema
    counterexamples: list[str] = Field(default_factory=list)
    unknowns: list[str] = Field(default_factory=list)


class AngleItemSchema(BaseModel):
    index: int = 0
    name: str
    audience: str = ""
    decision_to_make: str = ""
    core_point: str
    proof_method: str = ""
    format_hint: str = ""
    ending: str = ""
    expected_reaction: str = ""
    risk: str = ""


class PersonaAnglesSchema(BaseModel):
    angles: list[AngleItemSchema] = Field(..., min_length=3, max_length=3)


class HookItemSchema(BaseModel):
    type: str
    text: str


class GeneratedSegmentSchema(BaseModel):
    index: int
    camera_action: str
    spoken_text: str
    screen_text: str = ""
    asset_ref: str = ""
    emotion_sound: str = ""
    viewer_question: str = ""
    payoff_flag: bool = False
    ai_prompts: dict[str, str] = Field(default_factory=dict)


class PersonaStoryboardSchema(BaseModel):
    angles: list[AngleItemSchema] = Field(..., min_length=3, max_length=4)
    titles: list[str] = Field(..., min_length=1)
    cover_text: str
    hooks: list[HookItemSchema] = Field(..., min_length=3, max_length=3)
    recommended_hook_index: int = 0
    recommended_hook_reason: str = ""
    storyboard: list[GeneratedSegmentSchema] = Field(..., min_length=3, max_length=8)
    prep_checklist: list[str] = Field(default_factory=list)
    shoot_order: list[str] = Field(default_factory=list)
    pinned_comment: str = ""
    next_episode_promise: str = ""
    interactive_tool_vibe_prompt: str = ""


# ============================================================================
# 配置读写、状态查询与安全清理
# ============================================================================


def ensure_llm_config(db: Session) -> LlmConfig:
    vault_data = _load_vault_if_needed()
    session_key = _get_session_secret()
    cfg = db.query(LlmConfig).filter(LlmConfig.id == "default").first()
    if cfg is None:
        provider = (vault_data.get("provider") if vault_data else "") or settings.llm_provider or "local"
        base_url = (vault_data.get("base_url") if vault_data else "") or settings.llm_base_url or DEFAULT_PROVIDER_URLS.get(provider, "")
        model_name = (vault_data.get("model_name") if vault_data else "") or settings.llm_model or ""
        key_present = bool(session_key)
        cfg = LlmConfig(
            id="default",
            provider=provider,
            base_url=base_url,
            model_name=model_name,
            api_key_masked=mask_secret(session_key) if key_present else "",
            has_key=key_present,
            daily_budget_usd=settings.llm_daily_budget_usd,
            per_task_budget_usd=settings.llm_per_task_budget_usd,
        )
        db.add(cfg)
        db.commit()
        db.refresh(cfg)
    else:
        # Hydrate persisted vault state across backend restarts if DB had has_key=True or vault exists
        if session_key:
            expected_mask = mask_secret(session_key)
            changed = False
            if not cfg.has_key:
                cfg.has_key = True
                changed = True
            if cfg.api_key_masked != expected_mask:
                cfg.api_key_masked = expected_mask
                changed = True
            if vault_data and vault_data.get("provider") and cfg.provider == "local":
                cfg.provider = vault_data["provider"]
                if vault_data.get("base_url"):
                    cfg.base_url = vault_data["base_url"]
                if vault_data.get("model_name"):
                    cfg.model_name = vault_data["model_name"]
                changed = True
            if changed:
                db.commit()
                db.refresh(cfg)
        elif cfg.has_key:
            # Vault was missing/deleted while DB thought a key existed -> honestly reflect missing key
            cfg.has_key = False
            cfg.api_key_masked = ""
            db.commit()
            db.refresh(cfg)
    return cfg


def is_live_llm_configured(db: Session) -> bool:
    cfg = ensure_llm_config(db)
    return bool(cfg.provider != "local" and _get_session_secret())


def get_llm_engine_status(db: Session) -> dict[str, Any]:
    cfg = ensure_llm_config(db)
    secret = _get_session_secret()
    live = bool(cfg.provider != "local" and secret)
    vault_path, _ = _vault_paths()
    provider_label = PROVIDER_DISPLAY_NAMES.get(cfg.provider, cfg.provider)
    return {
        "mode": "llm" if live else "local_rules",
        "provider": cfg.provider,
        "provider_label": provider_label,
        "model_name": cfg.model_name or (
            "deepseek-chat" if cfg.provider == "deepseek"
            else "gemini-2.0-flash" if cfg.provider == "gemini"
            else "gpt-4o-mini" if cfg.provider == "openai"
            else "claude-3-5-haiku-latest" if cfg.provider == "anthropic"
            else "local_rules"
        ),
        "has_key": bool(secret),
        "persisted": bool(live and vault_path.exists()),
        "badge_text": f"{provider_label} 真模型在线" if live else "本地模板降级中",
    }


def _scrub_secret(msg: str, secret: str) -> str:
    if not msg:
        return ""
    out = msg
    if secret:
        out = out.replace(secret, "***REDACTED***")
    return out


class _NonRetryableProviderError(RuntimeError):
    """Raised on deterministic HTTP 4xx upstream errors (401/402/403/404) where retrying wastes latency."""


def _is_reasoning_model(model_name: str) -> bool:
    m = (model_name or "").lower().strip()
    return any(tok in m for tok in ("reasoner", "deepseek-r1", "o1-", "o3-", "o4-")) or m in ("o1", "o3", "o4")


def _normalize_base_url(provider: str, base_url: str) -> str:
    url = (base_url or "").strip().rstrip("/")
    if not url:
        return DEFAULT_PROVIDER_URLS.get(provider, "")
    if provider in ("openai", "deepseek", "openai_compatible"):
        for suffix in ("/chat/completions", "/completions"):
            if url.lower().endswith(suffix):
                url = url[: -len(suffix)].rstrip("/")
    elif provider == "anthropic":
        if url.lower().endswith("/messages"):
            url = url[: -len("/messages")].rstrip("/")
    return url


def _extract_http_error_detail(resp: httpx.Response) -> str:
    try:
        err_j = resp.json()
        if isinstance(err_j, dict):
            err_obj = err_j.get("error")
            if isinstance(err_obj, dict) and err_obj.get("message"):
                return str(err_obj["message"])[:180]
            if err_j.get("message"):
                return str(err_j["message"])[:180]
    except Exception:
        pass
    return (resp.text or resp.reason_phrase or "")[:180]


def _raise_for_provider_error(resp: Any) -> None:
    status = getattr(resp, "status_code", None)
    if status is None:
        resp.raise_for_status()
        return
    if status >= 400:
        detail = _extract_http_error_detail(resp)
        msg = f"HTTP {status}: {detail or getattr(resp, 'reason_phrase', '')}"
        if status in (400, 401, 402, 403, 404):
            raise _NonRetryableProviderError(msg)
        raise RuntimeError(msg)


def _infer_provider_from_hint(base_url: str, model_name: str, api_key: str = "") -> str:
    url_low = (base_url or "").strip().lower()
    model_low = (model_name or "").strip().lower()
    if url_low:
        if "deepseek" in url_low:
            return "deepseek"
        if "generativelanguage" in url_low:
            return "gemini"
        if "anthropic" in url_low:
            return "anthropic"
        if "openai.com" in url_low:
            return "openai"
        return "openai_compatible"
    if model_low:
        if "deepseek" in model_low:
            return "deepseek"
        if "gemini" in model_low:
            return "gemini"
        if "claude" in model_low:
            return "anthropic"
        if (
            model_low.startswith("gpt-")
            or model_low.startswith("o1")
            or model_low.startswith("o3")
            or model_low.startswith("o4")
        ):
            return "openai"
        return "openai_compatible"
    clean_k = (api_key or "").strip()
    if clean_k.startswith("sk-ant-"):
        return "anthropic"
    if clean_k.startswith("AIza"):
        return "gemini"
    return "deepseek"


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
    - API key is encrypted locally in data/.llm_vault.json (outside SQLite, gitignored);
      SQLite only stores masked string + has_key bool, and responses NEVER echo plaintext.
    - Changing base_url domain AUTOMATICALLY unbinds (clears) any previously stored API key!
    - If a user pastes a non-empty api_key while provider is still 'local', auto-infer the real
      provider from base_url/model_name instead of silently dropping the API key!
    """
    cfg = ensure_llm_config(db)
    current_secret = _get_session_secret()
    bound_domain = _get_bound_domain()

    provider_auto_inferred = False
    effective_provider = provider
    if provider == "local" and api_key is not None and api_key.strip() != "":
        effective_provider = _infer_provider_from_hint(base_url, model_name, api_key)
        provider_auto_inferred = True

    resolved_url = _normalize_base_url(effective_provider, base_url)
    new_domain = extract_domain(resolved_url)
    old_domain = extract_domain(cfg.base_url) or bound_domain

    domain_changed = bool((old_domain or current_secret) and new_domain != old_domain and cfg.has_key)
    key_unbound = False

    if domain_changed and not (api_key and api_key.strip()):
        _set_session_secret("", new_domain)
        _save_vault(effective_provider, resolved_url, model_name.strip(), "")
        cfg.api_key_masked = ""
        cfg.has_key = False
        key_unbound = True
    elif effective_provider == "local":
        if api_key == "":
            _set_session_secret("", "")
            _save_vault("local", "", "", "")
            cfg.api_key_masked = ""
            cfg.has_key = False
    elif api_key is not None:
        if api_key.strip() == "":
            _set_session_secret("", "")
            _save_vault(effective_provider, resolved_url, model_name.strip(), "")
            cfg.api_key_masked = ""
            cfg.has_key = False
        else:
            clean_key = api_key.strip()
            _set_session_secret(clean_key, new_domain)
            _save_vault(effective_provider, resolved_url, model_name.strip(), clean_key)
            cfg.api_key_masked = mask_secret(clean_key)
            cfg.has_key = True
    elif current_secret and cfg.has_key:
        # Provider/model updated on same domain: keep encrypted vault metadata synced
        _save_vault(effective_provider, resolved_url, model_name.strip(), current_secret)

    cfg.provider = effective_provider
    cfg.base_url = resolved_url
    cfg.model_name = model_name.strip()
    cfg.daily_budget_usd = daily_budget_usd
    cfg.per_task_budget_usd = per_task_budget_usd
    cfg.timeout_seconds = timeout_seconds
    db.commit()
    db.refresh(cfg)

    status = get_llm_engine_status(db)
    return {
        "provider": cfg.provider,
        "base_url": cfg.base_url,
        "model_name": cfg.model_name,
        "api_key_masked": cfg.api_key_masked,
        "has_key": cfg.has_key,
        "persisted": status["persisted"],
        "engine_status": status,
        "provider_auto_inferred": provider_auto_inferred,
        "key_unbound_due_to_domain_change": key_unbound,
        "daily_budget_usd": cfg.daily_budget_usd,
        "per_task_budget_usd": cfg.per_task_budget_usd,
        "timeout_seconds": cfg.timeout_seconds,
        "capabilities": json.loads(cfg.capabilities_json or "{}"),
    }


def _today_spent_usd(db: Session) -> float:
    start_of_day = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0, tzinfo=None)
    rows = db.query(LlmUsageLog).filter(LlmUsageLog.created_at >= start_of_day).all()
    return round(sum(r.estimated_cost_usd or 0.0 for r in rows), 6)


async def _call_provider_once(
    provider: str,
    base_url: str,
    model_name: str,
    api_key: str,
    system_prompt: str,
    user_prompt: str,
    timeout: float = 30.0,
    expect_json: bool = False,
    stream: bool = False,
    max_tokens: int = 2400,
) -> ProviderText:
    """Unified HTTP adapter for OpenAI, DeepSeek, OpenAI-compatible, Gemini, and Anthropic with real usage capture."""
    if not api_key:
        raise RuntimeError("未配置 API 密钥，已自动回退本地规则模式")

    norm_base = _normalize_base_url(provider, base_url)
    if not norm_base:
        raise _NonRetryableProviderError("未配置模型 Base URL，请前往系统设置选择提供方或填写接口地址")

    async with httpx.AsyncClient(timeout=timeout) as client:
        if provider in ("openai", "deepseek", "openai_compatible"):
            url = f"{norm_base}/chat/completions"
            headers = {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}
            resolved_model = model_name or ("deepseek-chat" if provider == "deepseek" else "gpt-4o-mini")
            body: dict[str, Any] = {
                "model": resolved_model,
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_prompt},
                ],
                "max_tokens": max_tokens,
                "stream": stream,
            }
            if not _is_reasoning_model(resolved_model):
                body["temperature"] = 0.45 if not expect_json else 0.35
                if expect_json and not stream:
                    body["response_format"] = {"type": "json_object"}
            resp = await client.post(url, headers=headers, json=body)
            _raise_for_provider_error(resp)
            if stream:
                return ProviderText(resp.text[:400])
            data = resp.json()
            usage = data.get("usage") or {}
            message = (data.get("choices") or [{}])[0].get("message") or {}
            content = message.get("content")
            if content is None:
                content = ""
            return ProviderText(
                str(content),
                prompt_tokens=usage.get("prompt_tokens", 0),
                completion_tokens=usage.get("completion_tokens", 0),
            )

        if provider == "anthropic":
            url = f"{norm_base}/messages"
            headers = {
                "x-api-key": api_key,
                "anthropic-version": "2023-06-01",
                "Content-Type": "application/json",
            }
            body = {
                "model": model_name or "claude-3-5-haiku-latest",
                "max_tokens": max_tokens,
                "system": system_prompt,
                "messages": [{"role": "user", "content": user_prompt}],
                "stream": stream,
            }
            resp = await client.post(url, headers=headers, json=body)
            _raise_for_provider_error(resp)
            if stream:
                return ProviderText(resp.text[:400])
            data = resp.json()
            usage = data.get("usage") or {}
            blocks = data.get("content") or [{}]
            content = blocks[0].get("text") if isinstance(blocks[0], dict) else ""
            return ProviderText(
                str(content or ""),
                prompt_tokens=usage.get("input_tokens", 0),
                completion_tokens=usage.get("output_tokens", 0),
            )

        if provider == "gemini":
            m = model_name or "gemini-2.0-flash"
            action = "streamGenerateContent?alt=sse" if stream else "generateContent"
            url = f"{norm_base}/models/{m}:{action}"
            headers = {"x-goog-api-key": api_key, "Content-Type": "application/json"}
            gen_cfg: dict[str, Any] = {"temperature": 0.35, "maxOutputTokens": max_tokens}
            if expect_json and not stream:
                gen_cfg["responseMimeType"] = "application/json"
            body = {
                "contents": [{"parts": [{"text": f"{system_prompt}\n\n{user_prompt}"}]}],
                "generationConfig": gen_cfg,
            }
            resp = await client.post(url, headers=headers, json=body)
            _raise_for_provider_error(resp)
            if stream:
                return ProviderText(resp.text[:400])
            data = resp.json()
            usage = data.get("usageMetadata") or {}
            content = data["candidates"][0]["content"]["parts"][0].get("text") or ""
            return ProviderText(
                str(content),
                prompt_tokens=usage.get("promptTokenCount", 0),
                completion_tokens=usage.get("candidatesTokenCount", 0),
            )

        raise ValueError(f"不支持的模型提供方: {provider}")


def _extract_json_block(raw: str) -> str:
    cleaned = (raw or "").strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.strip("`")
        if cleaned.startswith("json"):
            cleaned = cleaned[4:]
        cleaned = cleaned.strip()
    if not cleaned.startswith("{"):
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start != -1 and end > start:
            cleaned = cleaned[start : end + 1]
    return cleaned


async def test_llm_connection(db: Session) -> dict[str, Any]:
    """Probe text, structured JSON, and streaming capabilities using a privacy-free minimal sample."""
    cfg = ensure_llm_config(db)
    secret = _get_session_secret()
    if cfg.provider == "local" or not secret:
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

    caps: dict[str, Any] = {"text": False, "structured": False, "streaming": False, "errors": {}}
    sample_sys = "只回复极简测试结果。"
    is_reasoning = _is_reasoning_model(cfg.model_name)
    probe_text_tokens = 512 if is_reasoning else 64
    probe_json_tokens = 1024 if is_reasoning else 128
    # 1. Text probe
    short_circuit_error = ""
    try:
        out = await _call_provider_once(
            cfg.provider, cfg.base_url, cfg.model_name, secret, sample_sys, "回复：OK", timeout=cfg.timeout_seconds, max_tokens=probe_text_tokens
        )
        caps["text"] = bool(out.strip())
    except (_NonRetryableProviderError, httpx.TimeoutException, httpx.ConnectError) as exc:
        err = _scrub_secret(str(exc), secret)[:180]
        caps["errors"]["text"] = err
        short_circuit_error = err
    except Exception as exc:
        caps["errors"]["text"] = _scrub_secret(str(exc), secret)[:180]

    # 2. Structured JSON probe (skip redundant probes on deterministic 4xx / network failure)
    if not short_circuit_error:
        try:
            out = await _call_provider_once(
                cfg.provider,
                cfg.base_url,
                cfg.model_name,
                secret,
                '仅输出合法 JSON：{"ping":"pong"}',
                "返回测试 JSON",
                timeout=cfg.timeout_seconds,
                expect_json=True,
                max_tokens=probe_json_tokens,
            )
            json.loads(_extract_json_block(out))
            caps["structured"] = True
        except Exception as exc:
            caps["errors"]["structured"] = _scrub_secret(str(exc), secret)[:180]

    # 3. Streaming probe
    if not short_circuit_error:
        try:
            out = await _call_provider_once(
                cfg.provider,
                cfg.base_url,
                cfg.model_name,
                secret,
                sample_sys,
                "回复：STREAM_OK",
                timeout=cfg.timeout_seconds,
                stream=True,
                max_tokens=probe_text_tokens,
            )
            caps["streaming"] = bool(out.strip())
        except Exception as exc:
            caps["errors"]["streaming"] = _scrub_secret(str(exc), secret)[:180]

    cfg.capabilities_json = json.dumps(caps, ensure_ascii=False)
    cfg.last_tested_at = utcnow()
    db.commit()
    first_err = next((v for v in (caps.get("errors") or {}).values() if v), "")
    return {
        "ok": caps["text"],
        "mode": cfg.provider,
        "message": (
            f"外部模型（{PROVIDER_DISPLAY_NAMES.get(cfg.provider, cfg.provider)} / {cfg.model_name or '默认模型'}）连接正常，全部能力探测完成"
            if caps["text"]
            else f"外部模型连接失败（{first_err or '请检查模型名、Base URL 与 API Key'}），系统将自动保留本地规则接管"
        ),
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
    - Real token usage cost calculation
    - Pydantic schema validation with up to 2 repair retries
    - Evidence ID ownership check
    - Graceful local-rule fallback clearly labeling fallback_scope
    """
    cfg = ensure_llm_config(db)
    secret = _get_session_secret()
    t0 = time.monotonic()

    if cfg.provider == "local" or not secret:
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
    total_prompt_tokens = 0
    total_completion_tokens = 0
    total_cost_usd = 0.0

    is_reasoning = _is_reasoning_model(cfg.model_name)
    base_min_timeout = (90.0 if is_reasoning else 60.0) if step_name == "persona_storyboard_generate" else (60.0 if is_reasoning else 45.0)
    step_timeout = max(float(cfg.timeout_seconds or 30.0), base_min_timeout)
    step_max_tokens = (
        (6144 if is_reasoning else 4096)
        if step_name == "persona_storyboard_generate"
        else (4096 if is_reasoning else 2800)
    )

    for attempt in range(3):  # initial + up to 2 repairs
        try:
            raw = await _call_provider_once(
                cfg.provider,
                cfg.base_url,
                cfg.model_name,
                secret,
                sys_prompt,
                prompt_now,
                timeout=step_timeout,
                expect_json=True,
                max_tokens=step_max_tokens,
            )
            p_tok = getattr(raw, "prompt_tokens", 0)
            c_tok = getattr(raw, "completion_tokens", 0)
            step_cost = estimate_llm_cost_usd(
                cfg.provider,
                cfg.model_name,
                p_tok,
                c_tok,
                prompt_text=f"{sys_prompt}\n{prompt_now}",
                completion_text=str(raw),
            )
            total_prompt_tokens += p_tok
            total_completion_tokens += c_tok
            total_cost_usd = round(total_cost_usd + step_cost, 6)

            cleaned = _extract_json_block(str(raw))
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
                    model_name=cfg.model_name or get_llm_engine_status(db)["model_name"],
                    status="ok",
                    latency_ms=int((time.monotonic() - t0) * 1000),
                    estimated_cost_usd=total_cost_usd,
                    repair_attempts=repair_attempts,
                )
            )
            db.commit()
            return {
                "mode": cfg.provider,
                "fallback_scope": "",
                "data": result_dict,
                "usage": {
                    "prompt_tokens": total_prompt_tokens,
                    "completion_tokens": total_completion_tokens,
                    "estimated_cost_usd": total_cost_usd,
                },
            }
        except _NonRetryableProviderError as exc:
            last_error = _scrub_secret(str(exc), secret)[:200]
            data = local_fallback_fn()
            db.add(
                LlmUsageLog(
                    project_id=project_id,
                    step_name=step_name,
                    provider=cfg.provider,
                    model_name=cfg.model_name,
                    status="provider_error",
                    fallback_scope=f"上游接口鉴权或参数错误({last_error[:80]})，已即时回退本地规则",
                    latency_ms=int((time.monotonic() - t0) * 1000),
                    estimated_cost_usd=total_cost_usd,
                    repair_attempts=0,
                    error_stage=step_name,
                )
            )
            db.commit()
            return {"mode": "local_rules", "fallback_scope": f"模型接口报错({last_error[:60]})，本地规则接管", "data": data}
        except (ValidationError, ValueError, json.JSONDecodeError, httpx.HTTPError, RuntimeError) as exc:
            last_error = _scrub_secret(str(exc), secret)[:200]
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
            estimated_cost_usd=total_cost_usd,
            repair_attempts=2,
            error_stage=step_name,
        )
    )
    db.commit()
    return {"mode": "local_rules", "fallback_scope": f"模型校验失败，已保留本地规则结果（{last_error[:60]}）", "data": data}

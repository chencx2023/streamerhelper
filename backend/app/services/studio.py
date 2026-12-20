from __future__ import annotations

import csv
import io
import json
import math
from typing import Any

from sqlalchemy.orm import Session

from app.models import (
    Account,
    Asset,
    Brief,
    DraftVersion,
    FormatTemplate,
    Kernel,
    ProductionDraft,
    Recommendation,
    utcnow,
)
from app.services.security import sanitize_csv_cell


BANNED_CLICHES = (
    "赋能",
    "抓手",
    "家人们谁懂啊",
    "在这个快节奏的时代",
    "总而言之",
    "底层逻辑闭环",
    "颠覆认知",
    "众所周知",
)

# 正常口播约每秒 4.2 个汉字
CHARS_PER_SECOND = 4.2


def estimate_spoken_seconds(text: str, min_sec: int = 3) -> int:
    clean = "".join(ch for ch in (text or "") if not ch.isspace())
    return max(min_sec, int(math.ceil(len(clean) / CHARS_PER_SECOND)))


def _fmt_mmss(sec: int) -> str:
    s = max(0, int(sec or 0))
    return f"{s // 60:02d}:{s % 60:02d}"


def strip_cliches(text: str) -> str:
    out = text or ""
    for phrase in BANNED_CLICHES:
        out = out.replace(phrase, "")
    return out.strip()


def audit_storyboard(
    storyboard: list[dict[str, Any]],
    hook_sentence: str,
    forbidden_zones: str = "",
    has_artifact: bool = False,
) -> dict[str, Any]:
    """Check reading duration, non-overlapping timestamps, clichés, forbidden words, promise delivery, and artifact honesty."""
    issues: list[str] = []
    cliches_found: list[str] = []
    total_sec = 0
    prev_end = 0
    has_payoff = False

    for idx, seg in enumerate(storyboard):
        s = int(seg["start_sec"])
        e = int(seg["end_sec"])
        if s < prev_end:
            issues.append(f"第 {idx + 1} 镜开始时间 ({s}s) 与上一镜结束 ({prev_end}s) 存在重叠")
        if e <= s:
            issues.append(f"第 {idx + 1} 镜时长无效 ({s}s -> {e}s)")
        prev_end = e
        total_sec = max(total_sec, e)

        spoken = seg.get("spoken_text") or ""
        for phrase in BANNED_CLICHES:
            if phrase in spoken and phrase not in cliches_found:
                cliches_found.append(phrase)

        if not has_artifact and ("点主页就能用" in spoken or "主页链接直接用" in spoken):
            issues.append(f"第 {idx + 1} 镜无可用成品却出现「点主页就能用」引导，请改为手算或评论替代路径")

        if forbidden_zones:
            for fw in [w.strip() for w in forbidden_zones.replace("，", ",").split(",") if w.strip()]:
                if fw in spoken:
                    issues.append(f"第 {idx + 1} 镜触碰本期禁区词「{fw}」")

        if seg.get("payoff_flag"):
            has_payoff = True

    if cliches_found:
        issues.append(f"检测到套话/废话词：{', '.join(cliches_found)}，建议点击「去说教」清理")
    if not has_payoff:
        issues.append("承诺检查未通过：分镜中未标记任何兑现镜头（payoff_flag），观众被开头吸引后无对应交付帧")

    return {
        "passed": len(issues) == 0,
        "total_duration_sec": total_sec,
        "cliches_found": cliches_found,
        "issues": issues,
        "promise_check": {
            "hook_sentence": hook_sentence,
            "payoff_segment_index": next((i for i, seg in enumerate(storyboard) if seg.get("payoff_flag")), None),
            "aligned": has_payoff,
            "note": "开头承诺与兑现镜头已对齐，请核对对应素材编号可实拍" if has_payoff else "需指定明确兑现镜头并绑定证据",
        },
    }


def _recalculate_timeline(storyboard: list[dict[str, Any]], respect_locked: bool = True) -> list[dict[str, Any]]:
    """Recalculate strictly contiguous, non-overlapping start_sec / end_sec from spoken text length."""
    cursor = 0
    out: list[dict[str, Any]] = []
    for idx, seg in enumerate(storyboard):
        new_seg = dict(seg)
        new_seg["index"] = idx + 1
        if respect_locked and seg.get("locked"):
            dur = max(3, int(seg["end_sec"]) - int(seg["start_sec"]))
        else:
            dur = estimate_spoken_seconds(seg.get("spoken_text", ""), min_sec=4 if idx == 0 else 5)
        new_seg["start_sec"] = cursor
        new_seg["end_sec"] = cursor + dur
        cursor += dur
        out.append(new_seg)
    return out


def build_three_angles(topic: str, audience: str, goal: str, asset_titles: list[str]) -> list[dict[str, Any]]:
    """Generate 3 genuinely differentiated angles altering >=2 of: audience decision, proof method, ending."""
    proof_a = asset_titles[0] if asset_titles else "脱敏 3 行实操/算例对照表"
    return [
        {
            "index": 0,
            "name": "立意 A · 账本反差实证法",
            "audience": audience or "正在两个选项间犹豫、明天就要做决定的人",
            "decision_to_make": "先算清真实代价再做取舍（立刻决定选 A 还是 B）",
            "core_point": f"关于「{topic[:28]}」，先别听泛泛建议，直接把隐性时间/返工代价摊在纸上算清。",
            "proof_method": f"直接展示「{proof_a}」逐行算式/对照结果",
            "format_hint": "纸笔特写 / 录屏对比",
            "ending": "给出今晚 5 分钟自测口径 + 预告下一期单一新增变量",
            "expected_reaction": "观众截图保存口径并在评论区代入自己的真实数字",
            "risk": "若未说清计算前提和适用范围，容易引来边缘特例反驳",
        },
        {
            "index": 1,
            "name": "立意 B · 避坑错题复盘法",
            "audience": audience or "已经按常规办法试过一次但踩坑返工的人",
            "decision_to_make": "决定停用哪种默认错误操作，换成防错检查顺序",
            "core_point": f"做「{topic[:28]}」最容易翻车的那一步，恰恰是大家最常直接点下去的默认按钮。",
            "proof_method": "先演一遍错误结果长什么样，再对照演一遍正确步骤与边界处理",
            "format_hint": "三行脱敏样例录屏教程",
            "ending": "定格 3 步检查清单供收藏，不强行升华大道理",
            "expected_reaction": "高收藏率，适合直接转发给同组同事防出错",
            "risk": "若开头错误演示不够直观，前 3 秒流失会偏高",
        },
        {
            "index": 2,
            "name": "立意 C · 现场小实验推演法",
            "audience": audience or "想先低成本验证想法但不敢贸然投入的人",
            "decision_to_make": "决定今天先用半小时验证哪一个最关键假设",
            "core_point": f"不用等万事俱备，关于「{topic[:28]}」，先拿最容易推翻结论的那个场景测一遍。",
            "proof_method": "把过程拍成前后对比卡片或互动测试样例，现场看结果",
            "format_hint": "实测切片 / 互动小工具",
            "ending": "邀请观众在评论区报出最想看下一期验证的具体变体",
            "expected_reaction": "产生高质量具体追问，直接喂给下一期选题",
            "risk": "如果现场没有拿到明确结论，结尾会显得发散",
        },
    ]


def build_interactive_tool_spec(topic: str, has_artifact: bool, artifact_title: str = "") -> dict[str, Any]:
    """Interactive tool design + copyable single-file HTML dev prompt. Strictly forbids claiming live link when unbuilt."""
    discovery_path = (
        f"视频中演示已就绪的「{artifact_title}」，引导观众按评论区置顶口径或自测入口打开使用"
        if has_artifact
        else "【当前无可用成品，严禁口播说「点主页就能用」】视频内先用手算 3 行公式或引导观众评论区留下 2 个数字，由博主或后续成品统一回复。"
    )
    topic_lower = (topic or "").lower()
    is_offer_commute = any(k in topic_lower for k in ("offer", "通勤", "时薪", "月薪", "租房", "跳槽"))

    if is_offer_commute:
        html_prompt = f"""请帮我生成一个单文件 HTML 互动小工具（不依赖任何后端服务与外部 CDN），主题围绕「{topic}」：
1. 页面与移动端布局：纯 HTML + CSS + 原生 JavaScript 写在同一个 .html 文件内；适配 375px 手机竖屏和桌面端，字号清晰，输入项不超过 4 个。
2. 核心输入与规则：
   - 输入 A（如选项一月薪与每日往返通勤小时）与输入 B（选项二月薪与通勤小时），支持自定义每月工作天数（默认 22 天）与每日工时（默认 8 小时）。
   - 实时计算两者的真实时薪、每月多占用小时数、每多占 1 小时的增量收入，并明确显示计算口径与免责假设（不含隐性加班与成长溢价）。
3. 隐私与异常输入处理：
   - 所有数据仅在浏览器本地内存计算，绝不上传服务器，页面底部注明「本地计算，不收集数据」。
   - 对空值、负数、0 天、超长数字给出中文提示，严禁出现 NaN 或 Infinity。
4. 截图分享文案区：自动生成一段 40 字以内可直接截图发朋友圈/评论区的结果卡片。
5. 内置 3 组一键测试算例：
   - 算例 1（教学默认）：A=12000元/通勤3h vs B=10000元/通勤0.5h（22天×8h -> A 49.59元/h, B 53.48元/h, 增量 36.36元/h）。
   - 算例 2（同通勤比月薪）：验证差额为正且无除零异常。
   - 算例 3（非法输入 0 天或负数）：验证友好报错拦截。"""
        return {
            "enabled": True,
            "has_live_artifact": has_artifact,
            "inputs": ["选项 A 关键参数（如月薪/往返通勤小时）", "选项 B 关键参数", "每月工作天数与日工时（默认 22天×8h）"],
            "rules": "按真实占用总时长（工作+通勤）计算真实时薪与增量每小时收益，明确排除隐性加班并防除零",
            "outputs": ["两条可视化时间条对比", "真实时薪与增量时薪数字卡片", "可截图的一句话结论"],
            "screenshot_copy": "多拿 2000 元，换走每月 55 小时，增量时薪 36.36 元（仅计工作与通勤教学口径）",
            "video_demo_point": "第 10~25 秒先展示两个时间条的结果反差，再演示拖动一个滑块看数字瞬间翻转",
            "discovery_path": discovery_path,
            "measurement_metric": (
                "可归因首次完成数 + 完成数/独立打开人数（未上线成品前，严禁把评论数当成工具使用数）"
            ),
            "fallback_without_artifact": "手算 3 步公式卡片或评论区格式自测（月薪/往返分钟），不虚构主页链接",
            "single_file_html_prompt": html_prompt,
        }

    html_prompt = f"""请帮我生成一个单文件 HTML 互动小工具（不依赖任何后端服务与外部 CDN），主题围绕「{topic}」：
1. 页面与移动端布局：纯 HTML + CSS + 原生 JavaScript 写在同一个 .html 文件内；适配 375px 手机竖屏和桌面端，界面简约清晰，核心输入项不超过 4 个。
2. 核心输入与实时反馈：
   - 围绕「{topic}」设置 2~3 个最关键的现状参数或选项开关，用户拖动滑块/填入数字后实时渲染方案 A vs 方案 B 的清晰对比条与风险提示。
   - 明确展示计算/判定前提与不适用边界，避免给出绝对化误导结论。
3. 隐私与异常输入处理：
   - 所有数据仅在浏览器本地内存计算，绝不上传服务器，页面底部注明「本地计算，不收集数据」。
   - 对空值、负数、0、超长数字给出中文友好提示，严禁出现 NaN 或 Infinity。
4. 截图分享卡片区：自动生成一段 40 字以内、可直接截图发评论区/朋友圈的结果摘要卡片。
5. 内置 3 组一键切换示例（常规场景 / 边界反例 / 非法输入拦截测试），方便视频录制直接演示。"""
    return {
        "enabled": True,
        "has_live_artifact": has_artifact,
        "inputs": [f"围绕「{topic[:16]}」的 2~3 个核心参数", "自定义边界条件/权重滑块"],
        "rules": f"围绕「{topic[:20]}」即时对比不同方案的耗时、成本或防错风险，明确标注假设口径并防止非法输入",
        "outputs": ["可视化方案对比条", "核心结论数字卡片", "可截图的一句话分享摘要"],
        "screenshot_copy": f"围绕「{topic[:18]}」30 秒测完方案差价与避坑要点（本地离线测算）",
        "video_demo_point": "第 10~25 秒先给直观对比结果，再现场切换一个参数演示结论如何翻转",
        "discovery_path": discovery_path,
        "measurement_metric": (
            "可归因首次完成数 + 完成数/独立打开人数（未上线成品前，严禁把评论数当成工具使用数）"
        ),
        "fallback_without_artifact": "视频内展示 3 步手算/检查卡片，或请观众在评论区留 2 个参数做实测演示，不虚构主页链接",
        "single_file_html_prompt": html_prompt,
    }


def generate_production_draft(
    db: Session,
    project_id: str,
    account_id: str,
    recommendation_id: str | None = None,
    brief_id: str | None = None,
    custom_topic: str = "",
    kernel_ids: list[str] | None = None,
    format_id: str | None = None,
    platform: str = "抖音",
    selected_angle_index: int = 0,
    custom_angle: dict[str, str] | None = None,
    previewed_angles: list[dict[str, Any]] | None = None,
    include_interactive_tool: bool = False,
    include_visual_prompts: bool = False,
) -> tuple[ProductionDraft, DraftVersion]:
    account = db.query(Account).filter(Account.id == account_id, Account.project_id == project_id).first()
    if not account:
        raise ValueError("账号不存在或不属于当前项目")

    rec: Recommendation | None = None
    if recommendation_id:
        rec = db.query(Recommendation).filter(Recommendation.id == recommendation_id, Recommendation.project_id == project_id).first()

    brief: Brief | None = None
    if brief_id:
        brief = db.query(Brief).filter(Brief.id == brief_id, Brief.project_id == project_id).first()
    elif rec and rec.brief_id:
        brief = db.query(Brief).filter(Brief.id == rec.brief_id, Brief.project_id == project_id).first()

    fmt: FormatTemplate | None = None
    fid = format_id or (rec.format_id if rec else None)
    if fid:
        fmt = (
            db.query(FormatTemplate)
            .filter(
                FormatTemplate.id == fid,
                (FormatTemplate.project_id == project_id) | (FormatTemplate.project_id.is_(None)),
            )
            .first()
        )
        if not fmt:
            raise ValueError("表达形式不存在或不属于当前项目")

    if kernel_ids:
        valid_k_ids = {
            k.id for k in db.query(Kernel).filter(Kernel.project_id == project_id, Kernel.id.in_(kernel_ids)).all()
        }
        if len(valid_k_ids) != len(set(kernel_ids)):
            raise ValueError("引用的母题不存在或不属于当前项目")

    # Load only authorized public_quotable assets (NEVER revoked or private_only)
    public_assets = (
        db.query(Asset)
        .filter(
            Asset.project_id == project_id,
            Asset.revoked.is_(False),
            Asset.visibility == "public_quotable",
        )
        .order_by(Asset.created_at.desc())
        .all()
    )
    has_artifact = any(a.asset_type == "artifact" for a in public_assets)
    artifact_asset = next((a for a in public_assets if a.asset_type == "artifact"), None)

    card = json.loads(rec.card_payload_json) if (rec and rec.card_payload_json) else {}
    topic = (
        custom_topic.strip()
        or card.get("what_to_shoot", {}).get("title")
        or (brief.core_judgment if brief else "")
        or "把模糊选择折算成可比数字"
    )
    audience = card.get("what_to_shoot", {}).get("target_audience") or account.target_audience or "需要立刻做决定的目标观众"
    goal = (brief.primary_goal if brief else None) or account.primary_goal or "followers"
    forbidden = brief.forbidden_zones if brief else ""
    locked_brief_items = json.loads(brief.locked_items_json) if (brief and brief.locked_items_json) else []

    angles = (
        [dict(a, index=i) for i, a in enumerate(previewed_angles[:3])]
        if previewed_angles and len(previewed_angles) >= 1
        else build_three_angles(topic, audience, goal, [a.title for a in public_assets])
    )
    if custom_angle:
        chosen_angle = {
            "index": 3,
            "name": custom_angle.get("name") or "用户自定义立意",
            "audience": custom_angle.get("audience") or audience,
            "decision_to_make": custom_angle.get("decision_to_make") or "按用户自定义方向推进",
            "core_point": custom_angle.get("core_point") or topic,
            "proof_method": custom_angle.get("proof_method") or "已授权个人证据",
            "format_hint": fmt.name if fmt else "真人口播",
            "ending": custom_angle.get("ending") or "给出可验证下一步",
            "expected_reaction": "按主指标复盘",
            "risk": "需核对首尾承诺一致",
        }
    else:
        idx = min(max(selected_angle_index, 0), len(angles) - 1)
        chosen_angle = angles[idx]

    # Platform-adapted titles, cover, 3 hooks (result contrast, concrete problem, visual action)
    hook_1 = (
        card.get("how_to_shoot", {}).get("hook_3s")
        or (f"{fmt.fixed_opening}——关于「{topic[:18]}」，先看这组直白对照。" if (fmt and fmt.fixed_opening) else None)
        or f"别再靠感觉选了，关于「{topic[:18]}」，先看这组直白对照。"
    )
    hook_2 = f"明天中午之前你就要拍板「{topic[:18]}」，最容易算漏的是哪一项？"
    hook_3 = f"拿一张纸画 3 行对照，30 秒把「{topic[:18]}」的真实代价圈出来。"
    hooks = [
        {"type": "结果反差", "text": strip_cliches(hook_1)},
        {"type": "具体问题", "text": strip_cliches(hook_2)},
        {"type": "视觉动作", "text": strip_cliches(hook_3)},
    ]

    primary_asset_ref = f"{public_assets[0].id} · {public_assets[0].title}" if public_assets else "教学算例/脱敏3行样本（明确标明口径）"
    locked_sentence = next((it.get("text", "") for it in locked_brief_items if it.get("kind") == "sentence"), "")

    raw_segments: list[dict[str, Any]] = [
        {
            "index": 1,
            "start_sec": 0,
            "end_sec": 5,
            "camera_action": (
                card.get("how_to_shoot", {}).get("first_frame")
                or (f"按「{fmt.name}」视觉规则：{fmt.visual_rules}" if (fmt and fmt.visual_rules) else None)
                or "桌面/近景直给实物或数字卡片，手部圈出核心差额"
            ),
            "spoken_text": strip_cliches(locked_sentence or hooks[0]["text"]),
            "screen_text": f"{topic[:16]} · 先算这笔账",
            "asset_ref": primary_asset_ref,
            "emotion_sound": "干脆利落，第一秒直接进画面无寒暄，配清脆画圈声",
            "viewer_question": "凭什么你一开口就说我算漏了？",
            "payoff_flag": False,
            "locked": bool(locked_sentence),
        },
        {
            "index": 2,
            "start_sec": 5,
            "end_sec": 18,
            "camera_action": "特写切换对比表/白纸三行，先展示常见错误做法或直觉误区",
            "spoken_text": strip_cliches(
                f"大多数人处理「{topic[:20]}」时只看表面数字，忽略了隐性耗时和返工成本。先看把口径写全之后的结果长什么样。"
            ),
            "screen_text": "常见直觉误区 vs 真实口径",
            "asset_ref": primary_asset_ref,
            "emotion_sound": "节奏略收紧，屏幕高亮标红误区行",
            "viewer_question": "那具体怎么算/怎么做才不会错？",
            "payoff_flag": False,
            "locked": False,
        },
        {
            "index": 3,
            "start_sec": 18,
            "end_sec": 36,
            "camera_action": "完整演示可验证步骤/算式，镜头停留在最终结果与边界条件上",
            "spoken_text": strip_cliches(
                card.get("how_to_shoot", {}).get("mid_evidence")
                or f"核心判断：{chosen_angle.get('core_point', '')} 证明方式：{chosen_angle.get('proof_method', '按唯一判断口径排好顺序并用三行脱敏样例当场核对结果')}。"
            ),
            "screen_text": "3 步可复核结果（附口径前提）",
            "asset_ref": primary_asset_ref,
            "emotion_sound": "语速平稳清晰，关键数字出现时配轻微提示音",
            "viewer_question": "这个方法在我自己的情况里也成立吗？",
            "payoff_flag": True,
            "locked": False,
        },
        {
            "index": 4,
            "start_sec": 36,
            "end_sec": 48,
            "camera_action": "收尾切回整张检查清单/时间条卡片，留 2 秒给观众截图",
            "spoken_text": strip_cliches(
                card.get("how_to_shoot", {}).get("end_payoff")
                or f"{chosen_angle.get('ending', '把这套检查步骤存下来，今晚花 5 分钟套一次自己的数字')}。下一期我只多加一个现实变量，继续拿真样例算给你看。"
            ),
            "screen_text": "今晚第一步 + 下期单变量预告",
            "asset_ref": artifact_asset.id if artifact_asset else "检查清单卡片",
            "emotion_sound": "收尾克制，不喊口号，留出截图停顿",
            "viewer_question": "下一期会解决我紧接着遇到的什么问题？",
            "payoff_flag": False,
            "locked": False,
        },
    ]

    if include_visual_prompts:
        for seg in raw_segments:
            seg["ai_prompts"] = {
                "jimeng": f"写实俯拍桌面镜头，{seg['camera_action']}，自然柔和台灯光线，高清无杂物，16:9/9:16 竖屏构图",
                "keling": f"稳定微距运镜，展示{seg['screen_text']}，真实手部动作与纸笔质感，节奏克制",
                "midjourney": f"minimalist desk overhead photography, {seg['screen_text']}, clean lighting, editorial style --ar 9:16",
            }
    else:
        for seg in raw_segments:
            seg["ai_prompts"] = {}

    storyboard = _recalculate_timeline(raw_segments, respect_locked=False)
    audit = audit_storyboard(storyboard, storyboard[0]["spoken_text"], forbidden_zones=forbidden, has_artifact=has_artifact)

    # Platform specific packaging
    if platform == "小红书":
        platform_pack = {
            "platform": "小红书",
            "carousel_slides": [
                f"P1 封面大字：{topic[:16]}（直给结果反差）",
                "P2 常见踩坑演示（红框标出为什么容易错）",
                "P3 三步实操与脱敏样例（逐行对照）",
                "P4 口径边界与不适用场景说明",
                "P5 一页截图收藏检查清单 + 评论区互动题",
            ],
            "search_keywords": [topic[:10], "实用避坑", "真实算账", "检查清单"],
        }
    elif platform == "B站":
        platform_pack = {
            "platform": "B站",
            "chapters": [
                {"time": _fmt_mmss(storyboard[0]["start_sec"]), "label": "结论前置与对比画面"},
                {"time": _fmt_mmss(storyboard[1]["start_sec"]), "label": "常见直觉误区拆解"},
                {"time": _fmt_mmss(storyboard[2]["start_sec"]), "label": "完整样例实操与口径前提"},
                {"time": _fmt_mmss(storyboard[3]["start_sec"]), "label": "边界反例与下期预告"},
            ],
            "demo_assets": [primary_asset_ref],
        }
    else:
        platform_pack = {
            "platform": platform,
            "first_frame_action": storyboard[0]["camera_action"],
            "voiceover_pace": f"预计总长 {audit['total_duration_sec']} 秒，按每秒 {CHARS_PER_SECOND} 字朗读节奏控制短句",
        }

    interactive_tool = (
        build_interactive_tool_spec(topic, has_artifact, artifact_asset.title if artifact_asset else "")
        if include_interactive_tool
        else None
    )

    payload: dict[str, Any] = {
        "angles": angles,
        "selected_angle": chosen_angle,
        "titles": [
            topic,
            f"别只看表面数字：{topic[:22]}（附检查步骤）",
            f"30秒算清：{topic[:22]}到底值不值？",
        ],
        "cover_text": f"{topic[:14]}｜一眼看懂差在哪",
        "first_frame_sketch": storyboard[0]["camera_action"],
        "hooks": hooks,
        "recommended_hook_index": 0,
        "recommended_hook_reason": "首帧结果反差直给具体数字/画面，最短时间筛选出真正面临该处境的目标受众，且正文第 3 镜完整兑现。",
        "platform_pack": platform_pack,
        "storyboard": storyboard,
        "prep_checklist": [
            card.get("how_to_shoot", {}).get("min_materials")
            or (f"按「{fmt.name}」最简拍法准备：{fmt.minimal_shoot_method}" if (fmt and fmt.minimal_shoot_method) else "手机支架 + 白纸粗笔 / 录屏软件"),
            f"核对引用素材权限：{primary_asset_ref}",
            "正式开拍前先朗读一遍逐字稿，确认每句一口气能说完",
        ],
        "shoot_order": [
            "1. 先拍第 3 镜核心证据/操作特写（确保证据画面拍得出且清晰）",
            "2. 再拍第 1 镜首帧视觉动作（与第 3 镜画面风格统一）",
            "3. 最后连拍口播过渡与结尾定格画面",
        ],
        "estimated_minutes": rec.cost_minutes if rec else (fmt.default_cost_minutes if fmt else (brief.budget_minutes if brief else 40)),
        "pinned_comment": f"你现在卡在「{topic[:18]}」的哪一步？按「现状 + 最纠结的一个数字」发在评论区，下一期挑一条直接拿来实测。",
        "next_episode_promise": card.get("what_to_learn", {}).get("next_single_variable") or "下一期保持同框架，只新增一个真实变量做对照。",
        "interactive_tool": interactive_tool,
        "audit_report": audit,
        "forbidden_zones": forbidden,
        "has_artifact": has_artifact,
    }

    used_asset_ids = [a.id for a in public_assets[:3]]
    used_kernel_ids = kernel_ids or (json.loads(rec.kernel_ids_json) if rec else [])

    draft = ProductionDraft(
        project_id=project_id,
        account_id=account_id,
        recommendation_id=rec.id if rec else None,
        brief_id=brief.id if brief else None,
        title=topic[:220],
        platform=platform,
        format_id=fmt.id if fmt else None,
        kernel_ids_json=json.dumps(used_kernel_ids, ensure_ascii=False),
        asset_ids_json=json.dumps(used_asset_ids, ensure_ascii=False),
        current_version_num=1,
    )
    db.add(draft)
    db.flush()

    ver = DraftVersion(
        draft_id=draft.id,
        project_id=project_id,
        version_num=1,
        change_summary="初始生成可编辑制作包（本地规则引擎）",
        generation_mode="local_rules",
        payload_json=json.dumps(payload, ensure_ascii=False),
    )
    db.add(ver)
    db.commit()
    db.refresh(draft)
    db.refresh(ver)
    return draft, ver


def _build_persona_context(
    account: Account,
    fmt: FormatTemplate | None,
    kernels: list[Kernel],
    public_assets: list[Asset],
    forbidden: str,
    locked_sentence: str,
) -> dict[str, Any]:
    return {
        "account_name": account.name,
        "platform": account.platform,
        "background": account.background or "",
        "target_audience": account.target_audience or "",
        "value_promise": account.value_promise or "",
        "expertise_boundary": account.expertise_boundary or "",
        "camera_privacy_limits": account.camera_privacy_limits or "可出镜",
        "equipment_budget": account.equipment_budget or "",
        "extracted_style": json.loads(account.extracted_style_json or "{}"),
        "style_sliders_0_to_100": {
            "empathy_共情温度": account.style_empathy,
            "sharpness_锐度金句": account.style_sharpness,
            "absurdity_荒诞反差": account.style_absurdity,
            "reflection_反思留白": account.style_reflection,
            "practicality_硬核实操": account.style_practicality,
        },
        "selected_format_container": (
            {
                "name": fmt.name,
                "fixed_opening": fmt.fixed_opening,
                "visual_rules": fmt.visual_rules,
                "minimal_shoot_method": fmt.minimal_shoot_method,
                "default_cost_minutes": fmt.default_cost_minutes,
            }
            if fmt
            else None
        ),
        "linked_kernels": [
            {"name": k.name, "category": k.category, "life_insight": k.life_insight}
            for k in kernels
        ],
        "authorized_public_assets": [
            {"id": a.id, "type": a.asset_type, "title": a.title, "content": a.content[:220]}
            for a in public_assets[:6]
        ],
        "forbidden_words_blacklist": [
            *BANNED_CLICHES,
            *[w.strip() for w in (forbidden or "").replace("，", ",").split(",") if w.strip()],
        ],
        "locked_opening_sentence": locked_sentence or None,
    }


async def build_three_angles_smart(
    db: Session,
    project_id: str,
    account: Account,
    topic: str,
    audience: str,
    goal: str,
    public_assets: list[Asset],
    fmt: FormatTemplate | None = None,
) -> tuple[list[dict[str, Any]], str, str]:
    """Generate 3 differentiated angles via live LLM when configured, falling back to deterministic templates."""
    from app.services.llm import PersonaAnglesSchema, is_live_llm_configured, run_structured_step

    fallback_angles = lambda: {  # noqa: E731
        "angles": build_three_angles(topic, audience, goal, [a.title for a in public_assets])
    }
    if not is_live_llm_configured(db):
        return fallback_angles()["angles"], "local_rules", "无密钥本地规则接管"

    user_prompt = json.dumps(
        {
            "topic": topic,
            "goal": goal,
            "audience": audience,
            "persona": _build_persona_context(account, fmt, [], public_assets, "", ""),
        },
        ensure_ascii=False,
    )
    res = await run_structured_step(
        db=db,
        project_id=project_id,
        step_name="persona_angles_generate",
        user_prompt=user_prompt,
        schema_cls=PersonaAnglesSchema,
        local_fallback_fn=fallback_angles,
    )
    angles_out: list[dict[str, Any]] = []
    for i, item in enumerate((res["data"].get("angles") or [])[:3]):
        d = dict(item)
        d["index"] = i
        d["name"] = strip_cliches(str(d.get("name") or f"立意 {i + 1}"))
        d["core_point"] = strip_cliches(str(d.get("core_point") or ""))
        angles_out.append(d)
    if len(angles_out) < 3:
        angles_out = fallback_angles()["angles"]
    return angles_out, str(res.get("mode", "local_rules")), str(res.get("fallback_scope", ""))


async def generate_production_draft_smart(
    db: Session,
    project_id: str,
    account_id: str,
    recommendation_id: str | None = None,
    brief_id: str | None = None,
    custom_topic: str = "",
    kernel_ids: list[str] | None = None,
    format_id: str | None = None,
    platform: str = "抖音",
    selected_angle_index: int = 0,
    custom_angle: dict[str, str] | None = None,
    previewed_angles: list[dict[str, Any]] | None = None,
    include_interactive_tool: bool = False,
    include_visual_prompts: bool = False,
) -> tuple[ProductionDraft, DraftVersion]:
    """
    Generate complete production package using live LLM (`persona_storyboard_generate`) when configured;
    falls back seamlessly to local deterministic rule engine if unconfigured or on provider failure.
    """
    from app.services.llm import PersonaStoryboardSchema, is_live_llm_configured, run_structured_step

    if not is_live_llm_configured(db):
        return generate_production_draft(
            db=db,
            project_id=project_id,
            account_id=account_id,
            recommendation_id=recommendation_id,
            brief_id=brief_id,
            custom_topic=custom_topic,
            kernel_ids=kernel_ids,
            format_id=format_id,
            platform=platform,
            selected_angle_index=selected_angle_index,
            custom_angle=custom_angle,
            previewed_angles=previewed_angles,
            include_interactive_tool=include_interactive_tool,
            include_visual_prompts=include_visual_prompts,
        )

    # Validate ownership & load all persona/brief/format/kernel/asset context
    account = db.query(Account).filter(Account.id == account_id, Account.project_id == project_id).first()
    if not account:
        raise ValueError("账号不存在或不属于当前项目")

    rec: Recommendation | None = None
    if recommendation_id:
        rec = db.query(Recommendation).filter(Recommendation.id == recommendation_id, Recommendation.project_id == project_id).first()

    brief: Brief | None = None
    if brief_id:
        brief = db.query(Brief).filter(Brief.id == brief_id, Brief.project_id == project_id).first()
    elif rec and rec.brief_id:
        brief = db.query(Brief).filter(Brief.id == rec.brief_id, Brief.project_id == project_id).first()

    fmt: FormatTemplate | None = None
    fid = format_id or (rec.format_id if rec else None)
    if fid:
        fmt = (
            db.query(FormatTemplate)
            .filter(
                FormatTemplate.id == fid,
                (FormatTemplate.project_id == project_id) | (FormatTemplate.project_id.is_(None)),
            )
            .first()
        )
        if not fmt:
            raise ValueError("表达形式不存在或不属于当前项目")

    kernels: list[Kernel] = []
    if kernel_ids:
        kernels = db.query(Kernel).filter(Kernel.project_id == project_id, Kernel.id.in_(kernel_ids)).all()
        if len(kernels) != len(set(kernel_ids)):
            raise ValueError("引用的母题不存在或不属于当前项目")

    public_assets = (
        db.query(Asset)
        .filter(
            Asset.project_id == project_id,
            Asset.revoked.is_(False),
            Asset.visibility == "public_quotable",
        )
        .order_by(Asset.created_at.desc())
        .all()
    )
    has_artifact = any(a.asset_type == "artifact" for a in public_assets)
    artifact_asset = next((a for a in public_assets if a.asset_type == "artifact"), None)

    card = json.loads(rec.card_payload_json) if (rec and rec.card_payload_json) else {}
    topic = (
        custom_topic.strip()
        or card.get("what_to_shoot", {}).get("title")
        or (brief.core_judgment if brief else "")
        or "把模糊选择折算成可比数字"
    )
    audience = card.get("what_to_shoot", {}).get("target_audience") or account.target_audience or "需要立刻做决定的目标观众"
    goal = (brief.primary_goal if brief else None) or account.primary_goal or "followers"
    forbidden = brief.forbidden_zones if brief else ""
    locked_brief_items = json.loads(brief.locked_items_json) if (brief and brief.locked_items_json) else []
    locked_sentence = next((it.get("text", "") for it in locked_brief_items if it.get("kind") == "sentence"), "")

    selected_preview_angle = (
        previewed_angles[selected_angle_index]
        if (previewed_angles and 0 <= selected_angle_index < len(previewed_angles))
        else None
    )
    user_prompt = json.dumps(
        {
            "topic": topic,
            "target_platform": platform,
            "primary_goal": goal,
            "target_audience": audience,
            "selected_angle_index": selected_angle_index,
            "chosen_angle_must_follow": custom_angle or selected_preview_angle,
            "custom_angle": custom_angle,
            "has_live_artifact": has_artifact,
            "include_interactive_tool": include_interactive_tool,
            "include_visual_prompts": include_visual_prompts,
            "recommendation_hints": card.get("how_to_shoot") or {},
            "persona_context": _build_persona_context(account, fmt, kernels, public_assets, forbidden, locked_sentence),
        },
        ensure_ascii=False,
    )

    llm_res = await run_structured_step(
        db=db,
        project_id=project_id,
        step_name="persona_storyboard_generate",
        user_prompt=user_prompt,
        schema_cls=PersonaStoryboardSchema,
        local_fallback_fn=lambda: {"__fallback__": True},
    )
    if llm_res["mode"] == "local_rules" or llm_res["data"].get("__fallback__"):
        draft, ver = generate_production_draft(
            db=db,
            project_id=project_id,
            account_id=account_id,
            recommendation_id=recommendation_id,
            brief_id=brief_id,
            custom_topic=custom_topic,
            kernel_ids=kernel_ids,
            format_id=format_id,
            platform=platform,
            selected_angle_index=selected_angle_index,
            custom_angle=custom_angle,
            previewed_angles=previewed_angles,
            include_interactive_tool=include_interactive_tool,
            include_visual_prompts=include_visual_prompts,
        )
        p = json.loads(ver.payload_json)
        p["generation_meta"] = {"mode": "local_rules", "fallback_scope": llm_res.get("fallback_scope", "")}
        ver.payload_json = json.dumps(p, ensure_ascii=False)
        db.commit()
        db.refresh(ver)
        return draft, ver

    data = llm_res["data"]
    primary_asset_ref = f"{public_assets[0].id} · {public_assets[0].title}" if public_assets else "教学算例/脱敏3行样本（明确标明口径）"

    # Normalize angles & chosen angle (preserve user-previewed angles when provided)
    if previewed_angles and len(previewed_angles) >= 3:
        angles = [dict(a, index=i) for i, a in enumerate(previewed_angles[:3])]
    else:
        angles = []
        for i, ang in enumerate(data.get("angles") or []):
            item = dict(ang)
            item["index"] = i
            item["name"] = strip_cliches(str(item.get("name") or f"立意 {i + 1}"))
            item["core_point"] = strip_cliches(str(item.get("core_point") or ""))
            angles.append(item)
    if custom_angle:
        chosen_angle = {
            "index": 3,
            "name": custom_angle.get("name") or "用户自定义立意",
            "audience": custom_angle.get("audience") or audience,
            "decision_to_make": custom_angle.get("decision_to_make") or "按用户自定义方向推进",
            "core_point": custom_angle.get("core_point") or topic,
            "proof_method": custom_angle.get("proof_method") or "已授权个人证据",
            "format_hint": fmt.name if fmt else "真人口播",
            "ending": custom_angle.get("ending") or "给出可验证下一步",
            "expected_reaction": "按主指标复盘",
            "risk": "需核对首尾承诺一致",
        }
    else:
        idx = min(max(selected_angle_index, 0), max(len(angles) - 1, 0))
        chosen_angle = angles[idx] if angles else build_three_angles(topic, audience, goal, [a.title for a in public_assets])[0]

    # Normalize 3 hooks & enforce custom format fixed_opening if provided
    hooks_raw = data.get("hooks") or []
    hook_types = ["结果反差", "具体问题", "视觉动作"]
    hooks = []
    for i in range(3):
        h = hooks_raw[i] if i < len(hooks_raw) else {"type": hook_types[i], "text": topic}
        txt = strip_cliches(str(h.get("text") or topic))
        if i == 0 and fmt and fmt.fixed_opening and fmt.fixed_opening not in txt:
            txt = f"{fmt.fixed_opening}——{txt}"
        hooks.append({"type": str(h.get("type") or hook_types[i]), "text": txt})

    # Normalize storyboard segments & enforce safety invariants
    raw_segments: list[dict[str, Any]] = []
    for idx_seg, seg in enumerate(data.get("storyboard") or []):
        spoken = strip_cliches(str(seg.get("spoken_text") or ""))
        if not has_artifact:
            spoken = spoken.replace("点主页就能用", "先按这三步手算").replace("主页链接直接用", "在评论区留两个数字")
        if idx_seg == 0 and locked_sentence:
            spoken = strip_cliches(locked_sentence)
        cam = str(seg.get("camera_action") or "桌面近景直给核心画面")
        if idx_seg == 0 and fmt and fmt.visual_rules and fmt.visual_rules not in cam:
            cam = f"按「{fmt.name}」视觉规则（{fmt.visual_rules}）：{cam}"
        ai_p = seg.get("ai_prompts") or {}
        if include_visual_prompts and not ai_p.get("jimeng"):
            ai_p = {
                "jimeng": f"写实镜头，{cam}，自然光线，高清构图",
                "keling": f"稳定运镜，展示{seg.get('screen_text') or topic[:16]}，真实质感",
                "midjourney": f"editorial photography, {seg.get('screen_text') or 'minimal desk setup'}, clean lighting --ar 9:16",
            }
        elif not include_visual_prompts:
            ai_p = {}
        raw_segments.append(
            {
                "index": idx_seg + 1,
                "start_sec": 0,
                "end_sec": 6,
                "camera_action": cam,
                "spoken_text": spoken or hooks[0]["text"],
                "screen_text": strip_cliches(str(seg.get("screen_text") or "")),
                "asset_ref": str(seg.get("asset_ref") or primary_asset_ref),
                "emotion_sound": str(seg.get("emotion_sound") or "自然口语节奏，干脆利落"),
                "viewer_question": str(seg.get("viewer_question") or ""),
                "payoff_flag": bool(seg.get("payoff_flag", False)),
                "locked": bool(idx_seg == 0 and locked_sentence),
                "ai_prompts": ai_p,
            }
        )

    if not any(s["payoff_flag"] for s in raw_segments) and raw_segments:
        raw_segments[max(0, len(raw_segments) - 2)]["payoff_flag"] = True

    storyboard = _recalculate_timeline(raw_segments, respect_locked=False)
    audit = audit_storyboard(storyboard, storyboard[0]["spoken_text"], forbidden_zones=forbidden, has_artifact=has_artifact)

    # Platform packaging
    if platform == "小红书":
        platform_pack = {
            "platform": "小红书",
            "carousel_slides": [
                f"P1 封面大字：{strip_cliches(str(data.get('cover_text') or topic[:16]))}",
                *[f"P{i + 2} {seg['screen_text'] or seg['spoken_text'][:26]}" for i, seg in enumerate(storyboard[:4])],
            ],
            "search_keywords": [topic[:10], "避坑清单", "真实算账", platform],
        }
    elif platform == "B站":
        platform_pack = {
            "platform": "B站",
            "chapters": [
                {"time": _fmt_mmss(seg["start_sec"]), "label": seg["screen_text"] or f"第 {seg['index']} 段"}
                for seg in storyboard
            ],
            "demo_assets": [primary_asset_ref],
        }
    else:
        platform_pack = {
            "platform": platform,
            "first_frame_action": storyboard[0]["camera_action"],
            "voiceover_pace": f"预计总长 {audit['total_duration_sec']} 秒，按每秒 {CHARS_PER_SECOND} 字朗读节奏控制短句",
        }

    # Interactive tool vibe coding prompt
    vibe_prompt = str(data.get("interactive_tool_vibe_prompt") or "").strip()
    if include_interactive_tool or vibe_prompt:
        base_tool = build_interactive_tool_spec(topic, has_artifact, artifact_asset.title if artifact_asset else "")
        if vibe_prompt:
            base_tool["single_file_html_prompt"] = vibe_prompt
        interactive_tool = base_tool if include_interactive_tool else None
    else:
        interactive_tool = None

    prep_list = list(data.get("prep_checklist") or [])
    if fmt and fmt.minimal_shoot_method and not any(fmt.minimal_shoot_method in line for line in prep_list):
        prep_list.insert(0, f"按「{fmt.name}」最简拍法准备：{fmt.minimal_shoot_method}")
    if not prep_list:
        prep_list = [f"核对引用素材权限：{primary_asset_ref}", "开拍前通读一遍逐字稿确认口语顺畅"]

    rec_hook_idx = min(max(int(data.get("recommended_hook_index") or 0), 0), len(hooks) - 1)
    payload: dict[str, Any] = {
        "angles": angles,
        "selected_angle": chosen_angle,
        "titles": [strip_cliches(str(t)) for t in (data.get("titles") or [topic])][:3],
        "cover_text": strip_cliches(str(data.get("cover_text") or f"{topic[:14]}｜一眼看懂")),
        "first_frame_sketch": storyboard[0]["camera_action"],
        "hooks": hooks,
        "recommended_hook_index": rec_hook_idx,
        "recommended_hook_reason": strip_cliches(str(data.get("recommended_hook_reason") or "直给核心冲突与具体画面，筛选精准目标受众。")),
        "platform_pack": platform_pack,
        "storyboard": storyboard,
        "prep_checklist": prep_list,
        "shoot_order": list(data.get("shoot_order") or ["1. 先拍核心证据特写", "2. 再拍首帧视觉动作", "3. 最后连拍口播与结尾定格"]),
        "estimated_minutes": rec.cost_minutes if rec else (fmt.default_cost_minutes if fmt else (brief.budget_minutes if brief else 40)),
        "pinned_comment": strip_cliches(str(data.get("pinned_comment") or f"关于「{topic[:18]}」，你现在最纠结哪一步？评论区留下具体情况。")),
        "next_episode_promise": strip_cliches(str(data.get("next_episode_promise") or "下一期保持同框架，只新增一个真实变量做对照。")),
        "interactive_tool": interactive_tool,
        "interactive_tool_vibe_prompt": vibe_prompt,
        "audit_report": audit,
        "forbidden_zones": forbidden,
        "has_artifact": has_artifact,
        "generation_meta": {
            "mode": llm_res["mode"],
            "fallback_scope": llm_res.get("fallback_scope", ""),
            "usage": llm_res.get("usage") or {},
        },
    }

    used_asset_ids = [a.id for a in public_assets[:3]]
    used_kernel_ids = kernel_ids or (json.loads(rec.kernel_ids_json) if rec else [])

    draft = ProductionDraft(
        project_id=project_id,
        account_id=account_id,
        recommendation_id=rec.id if rec else None,
        brief_id=brief.id if brief else None,
        title=topic[:220],
        platform=platform,
        format_id=fmt.id if fmt else None,
        kernel_ids_json=json.dumps(used_kernel_ids, ensure_ascii=False),
        asset_ids_json=json.dumps(used_asset_ids, ensure_ascii=False),
        current_version_num=1,
    )
    db.add(draft)
    db.flush()

    ver = DraftVersion(
        draft_id=draft.id,
        project_id=project_id,
        version_num=1,
        change_summary=f"真大模型生成可编辑制作包（{llm_res['mode']}）",
        generation_mode=f"llm:{llm_res['mode']}",
        payload_json=json.dumps(payload, ensure_ascii=False),
    )
    db.add(ver)
    db.commit()
    db.refresh(draft)
    db.refresh(ver)
    return draft, ver


def apply_draft_rewrite(
    db: Session,
    project_id: str,
    draft_id: str,
    action: str,
    segment_index: int | None = None,
    asset_id: str | None = None,
    manual_text: str | None = None,
    manual_screen_text: str | None = None,
    locked: bool | None = None,
    force_unlock: bool = False,
) -> dict[str, Any]:
    """
    Apply localized rewrite / lock / compress to current draft version and save a new DraftVersion.
    NEVER silently overwrites locked segments: returns conflict details if a rewrite targets a locked segment.
    Recalculates non-overlapping timestamps, promise check, clichés, and forbidden words.
    """
    draft = (
        db.query(ProductionDraft)
        .filter(ProductionDraft.id == draft_id, ProductionDraft.project_id == project_id)
        .first()
    )
    if not draft:
        raise ValueError("草稿不存在或不属于当前项目")

    latest = (
        db.query(DraftVersion)
        .filter(DraftVersion.draft_id == draft.id, DraftVersion.version_num == draft.current_version_num)
        .first()
    )
    if not latest:
        raise ValueError("找不到当前草稿版本")

    old_payload = json.loads(latest.payload_json)
    new_payload = json.loads(latest.payload_json)
    sb: list[dict[str, Any]] = new_payload.get("storyboard", [])
    if not sb:
        raise ValueError("分镜为空")

    # Resolve target segment
    idx = (segment_index if segment_index is not None else 0)
    if idx < 0 or idx >= len(sb):
        raise ValueError(f"分镜序号超出范围: {idx}")

    # Toggle lock does not overwrite text
    if action == "toggle_lock":
        sb[idx]["locked"] = (not sb[idx].get("locked", False)) if locked is None else bool(locked)
        summary = f"第 {idx + 1} 镜已{'锁定' if sb[idx]['locked'] else '解锁'}"
    else:
        # Check lock conflict!
        if action in ("shorten_20", "compress_45s"):
            # Global compression skips locked segments and reports if locked segments prevent hitting target
            pass
        elif sb[idx].get("locked") and not force_unlock:
            return {
                "conflict": True,
                "message": f"第 {idx + 1} 镜已锁定，系统禁止静默覆盖锁定段。请先解锁该段或改选未锁定段落。",
                "locked_segment_index": idx,
                "version_num": draft.current_version_num,
                "payload": old_payload,
            }

        if action == "de_preach":
            orig = sb[idx]["spoken_text"]
            cleaned = strip_cliches(orig)
            cleaned = cleaned.replace("其实我们要明白", "").replace("你一定要记住", "直接照做：")
            if cleaned == orig:
                cleaned = f"直接看动作：{cleaned.lstrip('所以其实')}"
            sb[idx]["spoken_text"] = cleaned
            summary = f"第 {idx + 1} 镜去说教、删套话"

        elif action == "concrete_example":
            topic_lower = (draft.title or "").lower()
            if any(k in topic_lower for k in ("表格", "填表", "去重", "excel")):
                sb[idx]["spoken_text"] = (
                    "拿具体三行样本对照：第 1 行客户张三 10:01 填表，第 2 行张三 14:20 再次填表，直接点去重会误留 10:01；按时间降序后再去重，才稳留 14:20 这条。"
                )
                sb[idx]["screen_text"] = "具体三行对照样例（防踩坑）"
            else:
                sb[idx]["spoken_text"] = (
                    f"直接拿一组可复核对照来看：围绕「{(draft.title or '这个选择')[:18]}」，把方案 A 的表面收益和隐性耗时写在同一行，"
                    "对比方案 B 的真实净得，30 秒就能看出差在哪一步。"
                )
                sb[idx]["screen_text"] = "具体方案 A vs B 实测对照"
            summary = f"第 {idx + 1} 镜替换为具体可核验例子"

        elif action == "swap_hook_3s":
            if sb[0].get("locked") and not force_unlock:
                return {
                    "conflict": True,
                    "message": "第 1 镜（前三秒开场）已锁定，不能静默替换前三秒。请先解锁第 1 镜。",
                    "locked_segment_index": 0,
                    "version_num": draft.current_version_num,
                    "payload": old_payload,
                }
            hooks = new_payload.get("hooks", [])
            next_idx = (int(new_payload.get("recommended_hook_index", 0)) + 1) % max(len(hooks), 1)
            new_payload["recommended_hook_index"] = next_idx
            new_hook = hooks[next_idx]["text"] if hooks else sb[0]["spoken_text"]
            sb[0]["spoken_text"] = new_hook
            summary = f"切换前三秒开场为「{hooks[next_idx]['type']}」版本"

        elif action == "inject_asset":
            if not asset_id:
                raise ValueError("请选择要插入的个人素材")
            ast = db.query(Asset).filter(Asset.id == asset_id, Asset.project_id == project_id).first()
            if not ast:
                raise ValueError("素材不存在或不属于当前项目")
            if ast.revoked or ast.visibility != "public_quotable":
                raise ValueError(
                    f"素材 [{ast.id}] 当前状态为「{'已撤回' if ast.revoked else ast.visibility}」，无权公开引用到脚本文案中"
                )
            sb[idx]["spoken_text"] = strip_cliches(f"{sb[idx]['spoken_text']} 拿我手头这份真实记录举例：{ast.content[:60]}。")
            sb[idx]["asset_ref"] = f"{ast.id} · {ast.title}"
            used = json.loads(draft.asset_ids_json or "[]")
            if ast.id not in used:
                used.append(ast.id)
                draft.asset_ids_json = json.dumps(used, ensure_ascii=False)
            summary = f"第 {idx + 1} 镜插入已授权素材 [{ast.id}]"

        elif action == "shorten_20":
            for seg in sb:
                if seg.get("locked"):
                    continue
                txt = seg["spoken_text"]
                target_len = max(14, int(len(txt) * 0.8))
                if len(txt) > target_len:
                    seg["spoken_text"] = txt[:target_len].rstrip("，,、 ") + "。"
            summary = "非锁定分镜整体压缩约 20%（锁定段原样保留）"

        elif action == "compress_45s":
            # Iteratively trim unlocked segments until total <= 45s
            for _ in range(8):
                sb = _recalculate_timeline(sb, respect_locked=True)
                if sb[-1]["end_sec"] <= 45:
                    break
                for seg in sb:
                    if seg.get("locked"):
                        continue
                    txt = seg["spoken_text"]
                    if len(txt) > 16:
                        seg["spoken_text"] = txt[: int(len(txt) * 0.82)].rstrip("，,、 ") + "。"
            sb = _recalculate_timeline(sb, respect_locked=True)
            if sb[-1]["end_sec"] > 45:
                return {
                    "conflict": True,
                    "message": f"受已锁定段落时长限制，无法在不修改锁定段的前提下压至 45 秒以内（当前最短 {sb[-1]['end_sec']} 秒）。请解锁部分段落或放宽时长目标。",
                    "locked_segment_index": next((i for i, s in enumerate(sb) if s.get("locked")), None),
                    "version_num": draft.current_version_num,
                    "payload": old_payload,
                }
            summary = f"已压缩至 {sb[-1]['end_sec']} 秒（<=45 秒目标，锁定段未被改动）"

        elif action == "manual_edit":
            if manual_text is not None:
                sb[idx]["spoken_text"] = manual_text.strip()
            if manual_screen_text is not None:
                sb[idx]["screen_text"] = manual_screen_text.strip()
            summary = f"手动编辑第 {idx + 1} 镜文案"
        else:
            raise ValueError(f"不支持的改稿动作: {action}")

    sb = _recalculate_timeline(sb, respect_locked=True)
    new_payload["storyboard"] = sb
    hook_txt = sb[0]["spoken_text"]
    new_payload["audit_report"] = audit_storyboard(
        sb,
        hook_txt,
        forbidden_zones=new_payload.get("forbidden_zones", ""),
        has_artifact=bool(new_payload.get("has_artifact", False)),
    )

    # Compute segment-level diff
    diffs: list[dict[str, Any]] = []
    old_sb = old_payload.get("storyboard", [])
    for i, seg in enumerate(sb):
        old_s = old_sb[i] if i < len(old_sb) else {}
        if old_s.get("spoken_text") != seg.get("spoken_text") or old_s.get("locked") != seg.get("locked"):
            diffs.append(
                {
                    "segment_index": i,
                    "before_text": old_s.get("spoken_text", ""),
                    "after_text": seg.get("spoken_text", ""),
                    "before_locked": old_s.get("locked", False),
                    "after_locked": seg.get("locked", False),
                }
            )

    next_ver_num = draft.current_version_num + 1
    draft.current_version_num = next_ver_num
    draft.updated_at = utcnow()

    ver = DraftVersion(
        draft_id=draft.id,
        project_id=project_id,
        version_num=next_ver_num,
        change_summary=summary,
        generation_mode="manual_edit" if action == "manual_edit" else "local_rules",
        payload_json=json.dumps(new_payload, ensure_ascii=False),
    )
    db.add(ver)
    db.commit()
    db.refresh(ver)

    return {
        "conflict": False,
        "draft_id": draft.id,
        "version_num": next_ver_num,
        "change_summary": summary,
        "diffs": diffs,
        "payload": new_payload,
    }


async def apply_draft_rewrite_smart(
    db: Session,
    project_id: str,
    draft_id: str,
    action: str,
    segment_index: int | None = None,
    asset_id: str | None = None,
    manual_text: str | None = None,
    manual_screen_text: str | None = None,
    locked: bool | None = None,
    force_unlock: bool = False,
) -> dict[str, Any]:
    """
    Smart local director rewrite:
    - Enforces locked-segment protection deterministically BEFORE any LLM call.
    - When live LLM is configured and action is de_preach / concrete_example, calls `storyboard_rewrite`
      with draft topic, persona style, and authorized assets; gracefully falls back to local rules on failure.
    """
    from app.services.llm import StoryboardRewriteSchema, is_live_llm_configured, run_structured_step

    if action not in ("de_preach", "concrete_example") or not is_live_llm_configured(db):
        return apply_draft_rewrite(
            db=db,
            project_id=project_id,
            draft_id=draft_id,
            action=action,
            segment_index=segment_index,
            asset_id=asset_id,
            manual_text=manual_text,
            manual_screen_text=manual_screen_text,
            locked=locked,
            force_unlock=force_unlock,
        )

    draft = (
        db.query(ProductionDraft)
        .filter(ProductionDraft.id == draft_id, ProductionDraft.project_id == project_id)
        .first()
    )
    if not draft:
        raise ValueError("草稿不存在或不属于当前项目")
    latest = (
        db.query(DraftVersion)
        .filter(DraftVersion.draft_id == draft.id, DraftVersion.version_num == draft.current_version_num)
        .first()
    )
    if not latest:
        raise ValueError("找不到当前草稿版本")

    old_payload = json.loads(latest.payload_json)
    new_payload = json.loads(latest.payload_json)
    sb: list[dict[str, Any]] = new_payload.get("storyboard", [])
    idx = segment_index if segment_index is not None else 0
    if not sb or idx < 0 or idx >= len(sb):
        raise ValueError(f"分镜序号超出范围: {idx}")

    # Deterministic lock protection BEFORE any LLM invocation!
    was_locked = bool(sb[idx].get("locked", False))
    if was_locked and not force_unlock:
        return {
            "conflict": True,
            "message": f"第 {idx + 1} 镜已锁定，系统禁止静默覆盖锁定段。请先解锁该段或改选未锁定段落。",
            "locked_segment_index": idx,
            "version_num": draft.current_version_num,
            "payload": old_payload,
        }

    acc = db.query(Account).filter(Account.id == draft.account_id, Account.project_id == project_id).first()
    public_assets = (
        db.query(Asset)
        .filter(Asset.project_id == project_id, Asset.revoked.is_(False), Asset.visibility == "public_quotable")
        .order_by(Asset.created_at.desc())
        .limit(4)
        .all()
    )
    instruction = (
        "将当前分镜口播改得更干脆、口语化，去掉任何说教感与套话，保留核心信息与画面感"
        if action == "de_preach"
        else "把当前分镜里的抽象说法替换为贴合本期主题的具体、可核验数字或对照样例（严禁编造博主亲历，可用教学算例或已授权素材）"
    )
    user_prompt = json.dumps(
        {
            "draft_title": draft.title,
            "platform": draft.platform,
            "action": action,
            "instruction": instruction,
            "target_segment_index": idx + 1,
            "current_segment": sb[idx],
            "has_live_artifact": bool(old_payload.get("has_artifact", False)),
            "forbidden_words": old_payload.get("forbidden_zones", ""),
            "style_sliders": (
                {
                    "empathy": acc.style_empathy,
                    "sharpness": acc.style_sharpness,
                    "absurdity": acc.style_absurdity,
                    "reflection": acc.style_reflection,
                    "practicality": acc.style_practicality,
                }
                if acc
                else {}
            ),
            "authorized_public_assets": [{"id": a.id, "title": a.title, "content": a.content[:140]} for a in public_assets],
        },
        ensure_ascii=False,
    )
    res = await run_structured_step(
        db=db,
        project_id=project_id,
        step_name="storyboard_rewrite",
        user_prompt=user_prompt,
        schema_cls=StoryboardRewriteSchema,
        local_fallback_fn=lambda: {"__fallback__": True},
    )
    if res["mode"] == "local_rules" or res["data"].get("__fallback__"):
        return apply_draft_rewrite(
            db=db,
            project_id=project_id,
            draft_id=draft_id,
            action=action,
            segment_index=segment_index,
            asset_id=asset_id,
            manual_text=manual_text,
            manual_screen_text=manual_screen_text,
            locked=locked,
            force_unlock=force_unlock,
        )

    rewritten_spoken = strip_cliches(str(res["data"].get("spoken_text") or sb[idx]["spoken_text"]))
    if not old_payload.get("has_artifact", False):
        rewritten_spoken = rewritten_spoken.replace("点主页就能用", "先按这三步手算").replace("主页链接直接用", "在评论区留两个数字")
    rewritten_screen = strip_cliches(str(res["data"].get("screen_text") or sb[idx].get("screen_text", "")))

    if force_unlock and was_locked:
        sb[idx]["locked"] = False
    sb[idx]["spoken_text"] = rewritten_spoken
    if rewritten_screen:
        sb[idx]["screen_text"] = rewritten_screen
    sb = _recalculate_timeline(sb, respect_locked=True)
    new_payload["storyboard"] = sb
    new_payload["audit_report"] = audit_storyboard(
        sb,
        sb[0]["spoken_text"],
        forbidden_zones=new_payload.get("forbidden_zones", ""),
        has_artifact=bool(new_payload.get("has_artifact", False)),
    )

    summary = (
        f"第 {idx + 1} 镜 AI 去说教/删套话（{res['mode']}）"
        if action == "de_preach"
        else f"第 {idx + 1} 镜 AI 替换具体例子（{res['mode']}）"
    )
    next_ver_num = draft.current_version_num + 1
    draft.current_version_num = next_ver_num
    draft.updated_at = utcnow()
    ver = DraftVersion(
        draft_id=draft.id,
        project_id=project_id,
        version_num=next_ver_num,
        change_summary=summary,
        generation_mode=f"llm:{res['mode']}",
        payload_json=json.dumps(new_payload, ensure_ascii=False),
    )
    db.add(ver)
    db.commit()
    db.refresh(ver)
    return {
        "conflict": False,
        "draft_id": draft.id,
        "version_num": next_ver_num,
        "change_summary": summary,
        "diffs": [
            {
                "segment_index": idx,
                "before_text": old_payload["storyboard"][idx].get("spoken_text", ""),
                "after_text": sb[idx]["spoken_text"],
                "before_locked": was_locked,
                "after_locked": bool(sb[idx].get("locked", False)),
            }
        ],
        "payload": new_payload,
    }


def export_draft_markdown(draft: ProductionDraft, ver: DraftVersion) -> str:
    payload = json.loads(ver.payload_json)
    lines = [
        f"# {draft.title}（v{ver.version_num} · {draft.platform}）",
        "",
        f"- 封面字：{payload.get('cover_text', '')}",
        f"- 首帧画面：{payload.get('first_frame_sketch', '')}",
        f"- 预计制作耗时：{payload.get('estimated_minutes', '-')} 分钟",
        f"- 预计成片时长：{payload.get('audit_report', {}).get('total_duration_sec', '-')} 秒",
        "",
        "## 逐镜分镜脚本",
        "| 镜号 | 起止秒 | 锁定 | 机位与动作 | 逐字稿 | 屏幕字 | 素材编号 | 兑现 |",
        "|---|---|---|---|---|---|---|---|",
    ]
    for seg in payload.get("storyboard", []):
        lines.append(
            f"| {seg['index']} | {seg['start_sec']}-{seg['end_sec']}s | {'是' if seg.get('locked') else '否'} "
            f"| {seg['camera_action']} | {seg['spoken_text']} | {seg.get('screen_text','')} "
            f"| {seg.get('asset_ref','')} | {'★' if seg.get('payoff_flag') else ''} |"
        )
    lines.extend(
        [
            "",
            "## 置顶评论",
            payload.get("pinned_comment", ""),
            "",
            "## 下期承诺",
            payload.get("next_episode_promise", ""),
        ]
    )
    return "\n".join(lines)


def export_draft_csv(draft: ProductionDraft, ver: DraftVersion) -> str:
    """Export storyboard CSV with formula injection neutralization."""
    payload = json.loads(ver.payload_json)
    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["镜号", "开始秒", "结束秒", "锁定", "机位与动作", "逐字稿", "屏幕文字", "素材编号", "声音与情绪", "观众问题", "兑现镜头"])
    for seg in payload.get("storyboard", []):
        writer.writerow(
            [
                sanitize_csv_cell(seg["index"]),
                sanitize_csv_cell(seg["start_sec"]),
                sanitize_csv_cell(seg["end_sec"]),
                sanitize_csv_cell("是" if seg.get("locked") else "否"),
                sanitize_csv_cell(seg.get("camera_action", "")),
                sanitize_csv_cell(seg.get("spoken_text", "")),
                sanitize_csv_cell(seg.get("screen_text", "")),
                sanitize_csv_cell(seg.get("asset_ref", "")),
                sanitize_csv_cell(seg.get("emotion_sound", "")),
                sanitize_csv_cell(seg.get("viewer_question", "")),
                sanitize_csv_cell("是" if seg.get("payoff_flag") else "否"),
            ]
        )
    return buf.getvalue()

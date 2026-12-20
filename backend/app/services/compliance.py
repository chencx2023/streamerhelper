from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any


@dataclass(frozen=True)
class ComplianceRule:
    term: str
    category: str
    severity: str  # high / medium / low
    reason: str
    replacements: tuple[str, ...]
    platforms: tuple[str, ...] = ("douyin", "xiaohongshu", "bilibili")


# 广告法极限词 + 抖音/小红书/B站常见限流违禁词库 + AI 味套话预警
COMPLIANCE_RULES: tuple[ComplianceRule, ...] = (
    # --- 广告法绝对化 / 极限词 (high) ---
    ComplianceRule("最便宜", "广告法极限词", "high", "绝对化价格表述易触发广告法审核或限流", ("性价比很高", "同价位里很能打")),
    ComplianceRule("最好用", "广告法极限词", "high", "绝对化效果表述易被判定夸大宣传", ("我目前最顺手的", "实测体验很稳的")),
    ComplianceRule("最好", "广告法极限词", "medium", "绝对化用语在带货/评测场景易被限流", ("更适合新手的", "我实测最顺手的")),
    ComplianceRule("第一名", "广告法极限词", "high", "无权威榜单出处的排名表述易触碰广告法红线", ("口碑很靠前", "实测表现很突出")),
    ComplianceRule("全网第一", "广告法极限词", "high", "绝对化排名用语极易直接限流或下架", ("全网讨论度很高", "很多博主都在聊")),
    ComplianceRule("全网最低", "广告法极限词", "high", "绝对化低价承诺易被判定违规", ("我刷到过的低价档", "预算友好价位")),
    ComplianceRule("顶级", "广告法极限词", "medium", "极限修饰词在商单/好物分享中风险较高", ("高配级", "一线水准")),
    ComplianceRule("国家级", "广告法极限词", "high", "禁止借用国家机关/国家级背书做商业宣传", ("行业高标准", "专业级")),
    ComplianceRule("世界级", "广告法极限词", "high", "无依据的绝对化级别词易触发审核拦截", ("国际主流水准", "高规格")),
    ComplianceRule("绝对", "广告法极限词", "medium", "绝对化承诺词易引发限流审核", ("大概率", "基本能保证")),
    ComplianceRule("100%", "广告法极限词", "high", "百分百承诺属于典型夸大宣传高危词", ("绝大多数情况", "我实测下来都很稳")),
    ComplianceRule("百分之百", "广告法极限词", "high", "百分百承诺属于典型夸大宣传高危词", ("大概率", "基本都能")),
    ComplianceRule("永久", "广告法极限词", "medium", "无期限承诺易触发虚假宣传判定", ("长期", "持续很长时间")),
    ComplianceRule("万能", "广告法极限词", "high", "夸大功能覆盖面，易被平台限流", ("多场景适用", "非常通用")),
    ComplianceRule("唯一", "广告法极限词", "high", "排他性极限词易触碰广告法红线", ("少见的", "目前我用下来最省心的")),
    ComplianceRule("史上最", "广告法极限词", "high", "夸张极限词易被降权限流", ("我今年遇到最", "近期非常少见的")),
    ComplianceRule("天花板", "广告法极限词", "low", "部分商单/种草审核会提示过度夸张", ("标杆级", "很难挑毛病的代表")),
    ComplianceRule("绝无仅有", "广告法极限词", "high", "排他性绝对化表达", ("非常少见", "同类里很有辨识度")),
    # --- 平台站外引流 / 营销限流词 (high) ---
    ComplianceRule("加微信", "站外导流限流词", "high", "抖音/小红书严禁直接站外导流，极易 0 播放或封禁", ("评论区聊聊", "看我置顶说明"), ("douyin", "xiaohongshu")),
    ComplianceRule("加V", "站外导流限流词", "high", "谐音导流同样会被机审识别限流", ("评论区扣关键字", "看置顶整理"), ("douyin", "xiaohongshu")),
    ComplianceRule("加我微", "站外导流限流词", "high", "站外导流触发平台强风控", ("评论区留言", "主页看置顶"), ("douyin", "xiaohongshu")),
    ComplianceRule("私信领", "诱导互动限流词", "medium", "高频诱导私信易被判定营销号降权", ("评论区留个需求，我整理成下期", "收藏起来方便回看"), ("douyin", "xiaohongshu")),
    ComplianceRule("微信", "站外导流限流词", "medium", "口播或字幕出现第三方社交平台名易降权", ("聊天软件", "常用沟通工具"), ("douyin", "xiaohongshu")),
    ComplianceRule("淘宝", "站外导流限流词", "medium", "跨平台电商词在抖音/小红书易被限流", ("某橙色软件", "线上购物平台"), ("douyin", "xiaohongshu")),
    ComplianceRule("拼多多", "站外导流限流词", "medium", "跨平台电商词在抖音/小红书易被限流", ("比价平台", "电商渠道"), ("douyin", "xiaohongshu")),
    ComplianceRule("点击左下角", "营销特征词", "low", "非挂车视频出现营销引导易误判低质广告", ("看屏幕下方标注", "具体步骤我都写在字幕里"), ("douyin",)),
    ComplianceRule("转发抽奖", "诱导互动限流词", "medium", "非官方工具抽奖易触发诱导互动限流", ("评论区聊聊你的经历", "下期挑最高赞问题拆解")),
    # --- 医疗 / 金融 / 收益夸大红线 (high) ---
    ComplianceRule("包治百病", "医疗夸大红线", "high", "涉及违法医疗宣传，极高概率下架封号", ("日常辅助改善", "结合自身情况参考")),
    ComplianceRule("根治", "医疗夸大红线", "high", "医疗疗效承诺属于强监管违禁词", ("缓解", "日常调理思路")),
    ComplianceRule("稳赚不赔", "金融收益红线", "high", "承诺保本收益直接触碰金融合规红线", ("降低试错成本", "更稳妥的思路")),
    ComplianceRule("日入过万", "金融收益红线", "high", "夸大创收承诺极易被判定黑灰产/割韭菜限流", ("多一条副业增收思路", "先把第一笔小正反馈跑通")),
    ComplianceRule("躺赚", "金融收益红线", "high", "夸张收益诱导词在三平台均属高风险限流词", ("跑通后可复用的轻资产流程", "减少重复劳动")),
    ComplianceRule("暴富", "金融收益红线", "high", "极端财富煽动词易被平台风控打标", ("攒下第一桶金", "把收入底盘垫厚")),
    ComplianceRule("保过", "教育培训红线", "high", "考试/提分保过承诺违反广告法", ("少走弯路", "把高频易错点提前堵住")),
    # --- 低质诱导 / 标题党与 AI 套话预警 (low) ---
    ComplianceRule("家人们谁懂啊", "低质套话预警", "low", "高频模板化开场易导致前 3 秒划走", ("说个昨天刚踩的坑", "直接上对比结果")),
    ComplianceRule("在这个快节奏的时代", "AI味套话预警", "low", "典型 AI 废话开头，严重伤害 3 秒留存", ("直接说结论", "先把最值钱的那一步放前面")),
    ComplianceRule("赋能", "黑话预警", "low", "官僚/互联网黑话拉远观众距离", ("帮上忙", "省下时间")),
    ComplianceRule("抓手", "黑话预警", "low", "官僚/互联网黑话拉远观众距离", ("切入点", "具体做法")),
    ComplianceRule("底层逻辑闭环", "黑话预警", "low", "空洞黑话，降低普通观众完播率", ("核心原因", "真正管用的那一步")),
    ComplianceRule("不看后悔", "标题党诱导词", "medium", "强情绪恐吓/诱导词易被降权", ("这 3 个坑提前避开", "省下大半天试错时间")),
    ComplianceRule("赶紧收藏不然删了", "诱导互动限流词", "medium", "焦虑式诱导收藏易被识别为低质营销", ("建议先收藏，回头照着抄", "后面用到能直接翻出来")),
)

# 按长度降序排列，优先匹配长词（例如先匹配“全网第一”再避免重复报“第一”）
_SORTED_RULES: tuple[ComplianceRule, ...] = tuple(
    sorted(COMPLIANCE_RULES, key=lambda r: len(r.term), reverse=True)
)


def normalize_platform(platform: str | None) -> str:
    p = (platform or "douyin").strip().lower()
    mapping = {
        "抖音": "douyin",
        "douyin": "douyin",
        "小红书": "xiaohongshu",
        "xhs": "xiaohongshu",
        "xiaohongshu": "xiaohongshu",
        "b站": "bilibili",
        "bilibili": "bilibili",
        "哔哩哔哩": "bilibili",
    }
    return mapping.get(p, "douyin")


def scan_text_compliance(
    text: str,
    platform: str = "douyin",
    field_name: str = "text",
) -> list[dict[str, Any]]:
    """Scan a single text string for advertising law / platform risk terms."""
    if not text or not text.strip():
        return []
    norm_platform = normalize_platform(platform)
    findings: list[dict[str, Any]] = []
    occupied_spans: list[tuple[int, int]] = []

    for rule in _SORTED_RULES:
        if norm_platform not in rule.platforms:
            continue
        pattern = re.compile(re.escape(rule.term), re.IGNORECASE)
        for m in pattern.finditer(text):
            start, end = m.start(), m.end()
            # Skip overlapping sub-matches already covered by a longer rule
            if any(not (end <= s or start >= e) for s, e in occupied_spans):
                continue
            occupied_spans.append((start, end))
            ctx_start = max(0, start - 10)
            ctx_end = min(len(text), end + 10)
            findings.append(
                {
                    "field": field_name,
                    "term": m.group(0),
                    "rule_term": rule.term,
                    "category": rule.category,
                    "severity": rule.severity,
                    "reason": rule.reason,
                    "replacements": list(rule.replacements),
                    "start": start,
                    "end": end,
                    "snippet": text[ctx_start:ctx_end],
                }
            )
    findings.sort(key=lambda item: (item["start"], item["end"]))
    return findings


def scan_canvas_compliance(
    nodes: list[dict[str, Any]],
    platform: str = "douyin",
) -> dict[str, Any]:
    """Scan all text fields across a canvas graph and produce a structured compliance report."""
    norm_platform = normalize_platform(platform)
    node_reports: list[dict[str, Any]] = []
    total_high = 0
    total_medium = 0
    total_low = 0

    for node in nodes:
        if not isinstance(node, dict):
            continue
        node_id = str(node.get("id") or "")
        node_type = str(node.get("type") or "")
        data = node.get("data") if isinstance(node.get("data"), dict) else {}

        fields_to_check: list[tuple[str, str]] = []
        if node_type == "shot":
            fields_to_check = [
                ("spoken", str(data.get("spoken") or "")),
                ("screenText", str(data.get("screenText") or "")),
                ("camera", str(data.get("camera") or "")),
                ("tips", str(data.get("tips") or "")),
            ]
        elif node_type == "strategy":
            fields_to_check = [
                ("coreMessage", str(data.get("coreMessage") or "")),
                ("targetAudience", str(data.get("targetAudience") or "")),
                ("formatName", str(data.get("formatName") or "")),
            ]
        elif node_type == "note":
            fields_to_check = [
                ("title", str(data.get("title") or "")),
                ("content", str(data.get("content") or "")),
            ]
        elif node_type == "source":
            fields_to_check = [
                ("title", str(data.get("title") or "")),
                ("summary", str(data.get("summary") or "")),
            ]

        node_findings: list[dict[str, Any]] = []
        for fname, fval in fields_to_check:
            node_findings.extend(scan_text_compliance(fval, platform=norm_platform, field_name=fname))

        if node_findings:
            for f in node_findings:
                if f["severity"] == "high":
                    total_high += 1
                elif f["severity"] == "medium":
                    total_medium += 1
                else:
                    total_low += 1
            label = (
                f"第{data.get('shotIndex', '?')}镜"
                if node_type == "shot"
                else str(data.get("title") or data.get("formatName") or node_type)
            )
            node_reports.append(
                {
                    "node_id": node_id,
                    "node_type": node_type,
                    "node_label": label,
                    "findings": node_findings,
                }
            )

    total_issues = total_high + total_medium + total_low
    if total_high > 0:
        risk_level = "high"
        summary = f"发现 {total_high} 处高危违禁/极限词、{total_medium} 处中风险词、{total_low} 处表达优化建议，建议发布前先替换。"
    elif total_medium > 0:
        risk_level = "medium"
        summary = f"未发现高危红线词，有 {total_medium} 处中风险词和 {total_low} 处表达优化建议，顺手微调更稳妥。"
    elif total_low > 0:
        risk_level = "low"
        summary = f"合规通过！有 {total_low} 处 AI 套话/网感小建议可按需优化。"
    else:
        risk_level = "clean"
        summary = "全画布未检出广告法极限词或平台常见限流违禁词，可以安心开拍。"

    return {
        "platform": norm_platform,
        "risk_level": risk_level,
        "passed": total_high == 0,
        "counts": {
            "total": total_issues,
            "high": total_high,
            "medium": total_medium,
            "low": total_low,
        },
        "summary": summary,
        "nodes": node_reports,
    }

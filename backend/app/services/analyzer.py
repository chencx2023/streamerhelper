from __future__ import annotations

import hashlib
import json
import re
from datetime import timedelta, timezone
from statistics import median
from typing import Any

from sqlalchemy.orm import Session

from app.models import (
    AudienceQuestion,
    BenchmarkSample,
    SupplyGapAudit,
    WatchSubscription,
    utcnow,
)
from app.services.search import tfidf_cosine_similarity, upsert_search_doc


# 降权词（名人/赛事/纯政务公告，允许手动恢复）
CELEBRITY_OR_EVENT_KEYWORDS = (
    "明星", "官宣", "恋情", "离婚", "演唱会", "世界杯", "奥运会", "全运会", "国足", "红毯", "剧宣", "颁奖礼"
)
PRACTICAL_TUTORIAL_KEYWORDS = (
    "怎么", "如何", "步骤", "公式", "表格", "excel", "去重", "批量", "算", "模板", "工具", "教程", "整理", "排查"
)
AMATEUR_SCENE_KEYWORDS = (
    "通勤", "租房", "offer", "加班", "涨薪", "跳槽", "面试", "表格", "报销", "存钱", "副业", "做饭", "带娃", "失眠", "拖延", "独居"
)


def extract_entities(text: str) -> list[str]:
    found: list[str] = []
    for kw in AMATEUR_SCENE_KEYWORDS + PRACTICAL_TUTORIAL_KEYWORDS:
        if kw.lower() in text.lower() and kw not in found:
            found.append(kw)
    for token in re.findall(r"[A-Za-z][A-Za-z0-9_]{1,15}", text):
        if token not in found:
            found.append(token)
    return found[:8]


def build_three_layer_analysis(
    title: str,
    excerpt: str = "",
    platform: str = "手动投喂",
    source_board: str = "manual_paste",
    has_comments: bool = False,
    is_example: bool = False,
) -> dict[str, Any]:
    """
    三层剥洋葱拆解（带出处、反例与未知项）：
    - L1 表层事件：区分事实与仅来自标题的推断；无历史快照绝不填「还剩几天」
    - L2 具体矛盾：支持实用操作卡点（如「想批量改表又怕覆盖原文件」），不强行制造观念对立
    - L3 长期需求：情绪母题 / 实用任务 / 娱乐体验，附反例与三场景
    """
    combined = f"{title} {excerpt}".strip()
    lower = combined.lower()
    entities = extract_entities(combined)

    is_tutorial = any(k in lower for k in PRACTICAL_TUTORIAL_KEYWORDS)
    is_celeb = any(k in combined for k in CELEBRITY_OR_EVENT_KEYWORDS)
    is_amateur = any(k in lower for k in AMATEUR_SCENE_KEYWORDS) or is_tutorial

    fact_items = [f"已观测标题/原文：{title}（来源：{platform}/{source_board}）"]
    if excerpt:
        fact_items.append(f"附带摘录：{excerpt[:140]}")
    title_only_inferences = []
    if not excerpt:
        title_only_inferences.append("当前仅有标题，未获取正文与上下文细节，以下需求判断属于待核验假设")
    if not has_comments:
        title_only_inferences.append("未采集评论区原话，不声称已分析评论区情绪")

    l1 = {
        "event_summary": f"在「{platform}」出现与「{title[:60]}」相关的关注线索。",
        "verified_facts": fact_items,
        "title_only_inferences": title_only_inferences,
        "lifecycle": "evergreen" if is_tutorial else "unknown",
        "remaining_window_note": "缺乏多轮历史快照，无法估算剩余时效天数" if not is_tutorial else "常青实用问题，无强时效窗口",
        "is_example": is_example,
    }

    if is_tutorial:
        l2 = {
            "conflict_type": "实用操作卡点（无需强行上升价值观冲突）",
            "audience_wants": f"在当前工作/生活场景中快速完成「{title[:40]}」并拿到可检查的正确结果",
            "blocked_by": "步骤含糊、边界情况（如重复/空值/同时间戳）容易出错，或担心误操作覆盖原始数据",
            "cost_if_wrong": "返工耗时、数据错漏或结果不可复核",
        }
        l3 = {
            "demand_type": "实用任务",
            "kernel_name": "高频重复任务的安全防错法",
            "life_insight": "大家收藏教程不是想学高深原理，而是怕自己按教程做到第三步把原表搞坏。",
            "psych_mechanism": "降低操作失误恐惧与认知负荷，用三行脱敏样例即时验证可行性。",
            "three_scenarios": [
                "运营/财务整理多批次客户填表记录，怕删错最新一条",
                "打工人批量改合同/报价单，怕覆盖原文件无法撤回",
                "个人记账/日程汇总去重，怕漏掉同一天两笔记录",
            ],
        }
        counterexamples = [
            "反例：若受众只需偶尔手动处理 3 条记录，写复杂公式/脚本反而比肉眼核对更慢。",
            "反例：如果强行升华到「职场规训/内卷焦虑」，会让只想抄步骤的观众直接划走。",
        ]
    elif "通勤" in combined or "offer" in lower:
        l2 = {
            "conflict_type": "收益与隐性时间成本的量化抉择",
            "audience_wants": "手里有多个工作选项，希望在明早回复前算出到底选哪个更划算",
            "blocked_by": "只看月薪差额容易忽略每天往返通勤吞掉的隐性工时与精力损耗",
            "cost_if_wrong": "多拿一点月薪却每天多耗两三小时在路上，半年后陷入低效消耗",
        }
        l3 = {
            "demand_type": "实用任务",
            "kernel_name": "把模糊选择折算成可比账本",
            "life_insight": "让人焦虑的不是选项本身，而是把月薪、通勤、加班混在一起算不清一笔账。",
            "psych_mechanism": "将抽象的「值不值」具象为真实时薪与增量时薪，建立即时决策确定感。",
            "three_scenarios": [
                "手里有两个 offer，明天中午前必须答复 HR",
                "租房纠结便宜但远 40 分钟还是贵 800 元住公司旁",
                "评估周末接私单/副业到底值不值得牺牲休息时间",
            ],
        }
        counterexamples = [
            "反例：若其中一个 offer 具备显著行业跃迁或背书价值，单纯比较当前时薪会失真。",
            "反例：教学算例仅用于演示口径，绝不能包装成博主本人亲历或全行业普遍结论。",
        ]
    else:
        l2 = {
            "conflict_type": "具体处境中的取舍卡点",
            "audience_wants": f"弄清「{title[:35]}」对自己当下选择有什么直接影响",
            "blocked_by": "外部讨论多为情绪宣泄，缺少可照着做的判断口径与具体步骤",
            "cost_if_wrong": "盲目跟风决策或白白消耗注意力",
        }
        l3 = {
            "demand_type": "情绪母题" if not is_amateur else "实用任务",
            "kernel_name": "复杂信息下的低成本确定感",
            "life_insight": "观众点开一条内容，是为了把「我也有点慌」变成「我知道今晚先做哪一步」。",
            "psych_mechanism": "通过具体生活切片建立代入感，再用可验证的最小动作消解失控感。",
            "three_scenarios": [
                "面对变化或突发消息时判断是否与自身处境有关",
                "在有限预算与时间内决定先投入哪件事",
                "需要向家人/同事解释一个看似反直觉的选择",
            ],
        }
        counterexamples = [
            "反例：若该话题纯属围观式吃瓜，强行讲实用方法反而会显得说教。",
        ]

    unknowns = [
        "尚缺同赛道近期作品的供给抽样，竞争拥挤度暂记为未知",
        "尚缺该账号历史可比样本基线，需以首期小成本测试校准",
    ]
    if not has_comments:
        unknowns.append("尚未导入真实受众提问或评论原话，需求强度有待补证")

    return {
        "entities": entities,
        "amateur_friendly": is_amateur and not is_celeb,
        "celebrity_downweighted": is_celeb,
        "lifecycle": l1["lifecycle"],
        "l1": l1,
        "l2": l2,
        "l3": l3,
        "counterexamples": counterexamples,
        "unknowns": unknowns,
        "generation_mode": "local_rules",
    }


async def build_three_layer_analysis_smart(
    db: Session,
    project_id: str,
    title: str,
    excerpt: str = "",
    platform: str = "手动投喂",
    source_board: str = "manual_paste",
    has_comments: bool = False,
    is_example: bool = False,
    force_llm: bool = False,
) -> dict[str, Any]:
    """
    三层剥洋葱拆解（真 LLM 优先，无 Key 或异常时自动回退本地规则模板）：
    - 传入标题、正文摘要与高赞热评（如有），调用 `three_layer_kernel_extract` 提炼表层梗/半衰期、旧规训vs新共识冲突与底层常青情绪母题。
    - 自动批量导入/初始化时跳过 is_example；用户手动触发「AI 深度拆解」时传 force_llm=True 始终调用真大模型。
    """
    from app.services.llm import ThreeLayerKernelSchema, is_live_llm_configured, run_structured_step

    fallback = lambda: build_three_layer_analysis(  # noqa: E731
        title=title,
        excerpt=excerpt,
        platform=platform,
        source_board=source_board,
        has_comments=has_comments,
        is_example=is_example,
    )
    if (is_example and not force_llm) or not is_live_llm_configured(db):
        return fallback()

    user_prompt = json.dumps(
        {
            "title": title,
            "platform": platform,
            "source_board": source_board,
            "has_comments": has_comments,
            "excerpt_and_hot_comments": excerpt[:1400] if excerpt else "（当前仅观测到标题，无正文或评论）",
            "rules": {
                "if_has_comments_false": "严禁声称已分析评论区原话",
                "if_no_multi_snapshots": "remaining_window_note 严禁编造具体还剩几天",
                "if_practical_tutorial": "属于实用操作教程时，L2 写实用操作卡点，不强行编造价值观对立",
            },
        },
        ensure_ascii=False,
    )
    res = await run_structured_step(
        db=db,
        project_id=project_id,
        step_name="three_layer_kernel_extract",
        user_prompt=user_prompt,
        schema_cls=ThreeLayerKernelSchema,
        local_fallback_fn=fallback,
    )
    data = dict(res["data"])
    l1 = dict(data.get("l1") or {})
    l1["is_example"] = is_example
    if not has_comments:
        infs = list(l1.get("title_only_inferences") or [])
        if not any("评论区" in x for x in infs):
            infs.append("未采集评论区原话，不声称已分析评论区情绪")
        l1["title_only_inferences"] = infs
    data["l1"] = l1
    data["generation_mode"] = res.get("mode", "local_rules")
    data["fallback_scope"] = res.get("fallback_scope", "")
    return data


async def reanalyze_cluster_with_llm(db: Session, project_id: str, cluster: Any) -> dict[str, Any]:
    """Re-run three-layer kernel extraction on an existing EventCluster using live LLM (or local fallback)."""
    from app.models import RawSignalRecord

    sigs = (
        db.query(RawSignalRecord)
        .filter(RawSignalRecord.cluster_id == cluster.id, RawSignalRecord.project_id == project_id)
        .order_by(RawSignalRecord.observed_at.desc())
        .all()
    )
    excerpts = [s.raw_excerpt.strip() for s in sigs if (s.raw_excerpt or "").strip()]
    combined_excerpt = "\n---\n".join(excerpts[:3])[:1500]
    has_comments = any("[高赞热评]" in ex or "热评" in ex for ex in excerpts)
    platform = sigs[0].platform if sigs else "综合"
    source_board = sigs[0].source_board if sigs else "cluster"

    analysis = await build_three_layer_analysis_smart(
        db=db,
        project_id=project_id,
        title=cluster.title,
        excerpt=combined_excerpt,
        platform=platform,
        source_board=source_board,
        has_comments=has_comments,
        is_example=bool(cluster.is_example),
        force_llm=True,
    )
    cluster.entities_json = json.dumps(analysis.get("entities", []), ensure_ascii=False)
    cluster.amateur_friendly = bool(analysis.get("amateur_friendly", True))
    cluster.celebrity_downweighted = bool(analysis.get("celebrity_downweighted", False))
    if analysis.get("lifecycle") and cluster.lifecycle in ("unknown", "new"):
        cluster.lifecycle = analysis["lifecycle"]
    cluster.l1_json = json.dumps(analysis["l1"], ensure_ascii=False)
    cluster.l2_json = json.dumps(analysis["l2"], ensure_ascii=False)
    cluster.l3_json = json.dumps(analysis["l3"], ensure_ascii=False)
    cluster.counterexamples_json = json.dumps(analysis.get("counterexamples", []), ensure_ascii=False)
    cluster.unknowns_json = json.dumps(analysis.get("unknowns", []), ensure_ascii=False)
    cluster.updated_at = utcnow()
    db.commit()
    return {
        "cluster_id": cluster.id,
        "generation_mode": analysis.get("generation_mode", "local_rules"),
        "fallback_scope": analysis.get("fallback_scope", ""),
        "l1": analysis["l1"],
        "l2": analysis["l2"],
        "l3": analysis["l3"],
        "counterexamples": analysis.get("counterexamples", []),
        "unknowns": analysis.get("unknowns", []),
    }


def ingest_audience_questions(
    db: Session,
    project_id: str,
    questions: list[dict[str, Any]],
) -> dict[str, Any]:
    """
    Deduplicate & cluster concrete audience questions.
    Reports dedup method, hit count, total sample size, source scope.
    Never claims comment analysis if source_type == 'title_only'.
    """
    existing = db.query(AudienceQuestion).filter(AudienceQuestion.project_id == project_id).all()
    total_incoming = len(questions)
    merged_count = 0
    created_ids: list[str] = []

    for q in questions:
        text_q = (q.get("question_text") or "").strip()
        if not text_q:
            continue
        norm = re.sub(r"[\s？?！!。.,，、]+", "", text_q.lower())
        matched: AudienceQuestion | None = None
        for ex in existing:
            if ex.normalized_key == norm or tfidf_cosine_similarity(text_q, ex.question_text) >= 0.62:
                matched = ex
                break
        if matched is not None:
            matched.hit_count += 1
            matched.total_sample_size += 1
            merged_count += 1
        else:
            aq = AudienceQuestion(
                project_id=project_id,
                question_text=text_q,
                normalized_key=norm[:180],
                source_type=q.get("source_type", "comment"),
                source_scope=q.get("source_scope", "用户导入"),
                author_ref=q.get("author_ref", ""),
                platform=q.get("platform", "通用"),
                cluster_topic=q.get("cluster_topic", ""),
                hit_count=1,
                total_sample_size=max(total_incoming, 1),
                dedup_method="标准化文本去标点 + 中文字符 n-gram 余弦相似度(>=0.62)",
            )
            db.add(aq)
            db.flush()
            existing.append(aq)
            created_ids.append(aq.id)
            upsert_search_doc(db, project_id, "question", aq.id, aq.question_text[:80], aq.question_text)

    db.commit()
    return {
        "total_incoming": total_incoming,
        "created_clusters": len(created_ids),
        "merged_duplicates": merged_count,
        "dedup_method": "标准化文本去标点 + 中文字符 n-gram 余弦相似度(>=0.62)",
    }


def analyze_benchmarks(db: Session, project_id: str, author_handle: str | None = None) -> list[dict[str, Any]]:
    """
    Compare benchmark works against same author + platform + format + comparable post-publish window median.
    Flags missing baseline, zero denominator, incomplete window, paid promotion.
    Never makes anomaly claims from a single viral-only list or follower count alone.
    """
    q = db.query(BenchmarkSample).filter(BenchmarkSample.project_id == project_id)
    if author_handle:
        q = q.filter(BenchmarkSample.author_handle == author_handle)
    rows = q.order_by(BenchmarkSample.created_at.desc()).all()

    # Group by (author_handle, platform, format_type)
    groups: dict[tuple[str, str, str], list[BenchmarkSample]] = {}
    for r in rows:
        groups.setdefault((r.author_handle, r.platform, r.format_type), []).append(r)

    results: list[dict[str, Any]] = []
    for r in rows:
        peers = [
            p
            for p in groups[(r.author_handle, r.platform, r.format_type)]
            if not p.is_paid_promo and p.views is not None and abs(p.hours_since_publish - r.hours_since_publish) <= 48
        ]
        flags: list[str] = []
        if r.is_paid_promo:
            flags.append("含付费推广，单列不混入自然基线")
        if r.hours_since_publish < 24:
            flags.append("发布窗口未满24h，暂不作异常判断")

        comparable_count = len(peers)
        median_views: float | None = None
        multiplier: float | None = None

        if comparable_count < 3:
            flags.append(f"同作者可比样本不足({comparable_count}<3)，缺失可靠基线，不作异常判断")
        else:
            vals = [p.views for p in peers if p.views is not None]
            median_views = float(median(vals)) if vals else None
            if median_views is None or median_views == 0:
                flags.append("基线分母为零，无法计算倍数")
            elif r.views is not None:
                multiplier = round(r.views / median_views, 2)

        results.append(
            {
                "id": r.id,
                "author_handle": r.author_handle,
                "platform": r.platform,
                "format_type": r.format_type,
                "title": r.title,
                "views": r.views,
                "saves": r.saves,
                "hours_since_publish": r.hours_since_publish,
                "is_paid_promo": r.is_paid_promo,
                "gives_verifiable_answer": r.gives_verifiable_answer,
                "topic_tag": r.topic_tag,
                "comparable_count": comparable_count,
                "baseline_median_views": median_views,
                "baseline_multiplier": multiplier,
                "flags": flags,
            }
        )
    return results


def audit_supply_gap(
    db: Session,
    project_id: str,
    keyword: str,
    platform: str = "全平台",
    window_days: int = 30,
) -> SupplyGapAudit:
    """
    Audit sampled benchmark works for a keyword: count verifiable answers vs vague/anxiety vs unjudgeable.
    If total_sampled == 0, competition_level is explicitly 'unknown'.
    """
    q = db.query(BenchmarkSample).filter(BenchmarkSample.project_id == project_id)
    if platform and platform != "全平台":
        q = q.filter(BenchmarkSample.platform == platform)
    samples = [
        s
        for s in q.all()
        if keyword.lower() in f"{s.title} {s.topic_tag} {s.notes}".lower()
    ]
    total = len(samples)
    verifiable = sum(1 for s in samples if s.gives_verifiable_answer == "yes")
    vague = sum(1 for s in samples if s.gives_verifiable_answer == "no")
    unjudgeable = sum(1 for s in samples if s.gives_verifiable_answer == "unknown")

    if total == 0:
        comp = "unknown"
        summary = f"关键词「{keyword}」暂无供给抽样，竞争程度记为未知；建议先录入 5~12 条同类作品样本。"
    else:
        ratio = verifiable / total
        if ratio <= 0.3:
            comp = "low_verifiable"
        elif ratio <= 0.65:
            comp = "medium"
        else:
            comp = "high"
        summary = (
            f"在抽样的 {total} 条「{keyword}」相关作品中，{vague} 条偏向泛泛情绪/焦虑，"
            f"{verifiable} 条给出了可验证的具体方法或算例，{unjudgeable} 条无法判断。"
            f"（仅描述当前样本内缺口，不代表全站总体供给）"
        )

    audit = SupplyGapAudit(
        project_id=project_id,
        keyword=keyword,
        platform=platform,
        window_days=window_days,
        total_sampled=total,
        verifiable_answer_count=verifiable,
        anxiety_or_vague_count=vague,
        unjudgeable_count=unjudgeable,
        competition_level=comp,
        sampling_bias_note=f"基于 {platform} 近 {window_days} 天内手动/批量抽样的 {total} 条作品，存在抽样偏差，不外推全网。",
        summary=summary,
    )
    db.add(audit)
    db.commit()
    db.refresh(audit)
    return audit


def evaluate_watch_subscriptions(db: Session, project_id: str) -> list[dict[str, Any]]:
    """
    Evaluate 'audience_problem x platform x format' subscriptions:
    Trigger when problem repeats across >= min_independent_authors AND >=1 benchmark outperforms baseline,
    reporting prepped reusable assets vs pending evidence slots and scratch vs reuse minutes.
    """
    subs = (
        db.query(WatchSubscription)
        .filter(WatchSubscription.project_id == project_id, WatchSubscription.active.is_(True))
        .all()
    )
    benchmarks = analyze_benchmarks(db, project_id)
    questions = db.query(AudienceQuestion).filter(AudienceQuestion.project_id == project_id).all()

    reports: list[dict[str, Any]] = []
    now = utcnow()
    dirty = False
    for sub in subs:
        kw = sub.problem_keyword.lower()
        matched_q = [q for q in questions if kw in f"{q.question_text} {q.cluster_topic}".lower()]
        independent_authors = len({q.author_ref or q.id for q in matched_q})
        matched_b = [
            b
            for b in benchmarks
            if kw in f"{b['title']} {b['topic_tag']}".lower()
            and (sub.platform == "全平台" or b["platform"] == sub.platform)
        ]
        outperformers = [
            b
            for b in matched_b
            if b["baseline_multiplier"] is not None and b["baseline_multiplier"] >= sub.min_baseline_multiplier
        ]
        condition_met = independent_authors >= sub.min_independent_authors and len(outperformers) >= 1
        state_sig = hashlib.sha256(
            f"{condition_met}|{independent_authors}|{len(outperformers)}|{sorted(b['id'] for b in outperformers)}".encode()
        ).hexdigest()[:16]
        state_changed = state_sig != (sub.last_state_hash or "")
        in_cooldown = False
        if sub.last_triggered_at is not None and (sub.cooldown_hours or 0) > 0:
            last_t = sub.last_triggered_at
            if last_t.tzinfo is None:
                last_t = last_t.replace(tzinfo=timezone.utc)
            in_cooldown = (now - last_t) < timedelta(hours=sub.cooldown_hours)

        should_alert = condition_met and (state_changed or not in_cooldown)
        if should_alert:
            sub.last_triggered_at = now
            sub.last_state_hash = state_sig
            dirty = True
        elif not condition_met and state_changed:
            sub.last_state_hash = state_sig
            dirty = True

        prepped_ids = json.loads(sub.prepped_asset_ids_json or "[]")
        pending_slots = json.loads(sub.pending_evidence_slots_json or "[]")
        reports.append(
            {
                "subscription_id": sub.id,
                "name": sub.name,
                "problem_keyword": sub.problem_keyword,
                "platform": sub.platform,
                "triggered": condition_met,
                "should_alert": should_alert,
                "in_cooldown": in_cooldown and not state_changed,
                "state_changed": state_changed,
                "cooldown_hours": sub.cooldown_hours,
                "independent_authors_found": independent_authors,
                "outperforming_benchmarks": len(outperformers),
                "prepped_asset_ids": prepped_ids,
                "pending_evidence_slots": pending_slots,
                "scratch_minutes": sub.scratch_minutes,
                "reuse_minutes": sub.reuse_minutes,
                "recommendation": (
                    (
                        f"已触发待核验（冷却期内状态未变，暂不重复提醒）。复用已备素材需 {sub.reuse_minutes} 分钟。"
                        if (in_cooldown and not state_changed)
                        else f"已触发待核验！复用已备素材仅需 {sub.reuse_minutes} 分钟（从头做需 {sub.scratch_minutes} 分钟），"
                        f"待补证槽位：{', '.join(pending_slots) or '开头数据与最新口径核对'}"
                    )
                    if condition_met
                    else f"当前证据不足（独立提问方 {independent_authors}/{sub.min_independent_authors}，突出基线作品 {len(outperformers)}/1），建议补充一条同题受众原话或对标作品样本。"
                ),
            }
        )
    if dirty:
        db.commit()
    return reports

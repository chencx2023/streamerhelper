from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship

from app.db import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def gen_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:12]}"


# ============================================================================
# 1. 客户项目、账号、档案、个人素材、本期任务、栏目排期
# ============================================================================


class Project(Base):
    __tablename__ = "projects"

    id = Column(String(40), primary_key=True, default=lambda: gen_id("proj"))
    name = Column(String(120), nullable=False)
    description = Column(Text, default="")
    client_label = Column(String(120), default="")
    is_demo = Column(Boolean, default=False, nullable=False, index=True)
    archived = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    accounts = relationship("Account", back_populates="project", cascade="all, delete-orphan")


class Account(Base):
    __tablename__ = "accounts"

    id = Column(String(40), primary_key=True, default=lambda: gen_id("acc"))
    project_id = Column(String(40), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(120), nullable=False)
    platform = Column(String(40), default="抖音", nullable=False)
    handle = Column(String(120), default="")
    followers_count = Column(Integer, nullable=True)
    # 首次进入 5 问 & 长期档案
    target_audience = Column(Text, default="")
    value_promise = Column(Text, default="")
    available_resources = Column(Text, default="")
    today_time_minutes = Column(Integer, default=60)
    primary_goal = Column(String(40), default="followers")
    help_requests_json = Column(Text, default="[]")  # 最近三次别人找你帮什么忙
    pending_assumptions_json = Column(Text, default="[]")

    background = Column(Text, default="")
    audience_situation = Column(Text, default="")
    expertise_boundary = Column(Text, default="")
    monetization_path = Column(Text, default="")
    attract_who = Column(Text, default="")
    avoid_who = Column(Text, default="")
    platforms_json = Column(Text, default='["抖音", "小红书", "B站"]')
    weekly_capacity = Column(Integer, default=3)
    camera_privacy_limits = Column(String(120), default="可出镜")  # 可出镜 / 仅手部与录屏 / 纯图文不出镜
    equipment_budget = Column(Text, default="手机+台灯，零外包预算")
    creator_archetype = Column(String(60), default="general")  # general / tool_builder / career_talk / tutorial

    liked_drafts_json = Column(Text, default="[]")
    disliked_drafts_json = Column(Text, default="[]")
    extracted_style_json = Column(Text, default="{}")  # 句长、常用动作、口头语、反例、confirmed

    # 五维风格滑块 (0-100)
    style_empathy = Column(Integer, default=60)
    style_sharpness = Column(Integer, default=55)
    style_absurdity = Column(Integer, default=20)
    style_reflection = Column(Integer, default=50)
    style_practicality = Column(Integer, default=75)

    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    project = relationship("Project", back_populates="accounts")


class Asset(Base):
    """个人素材库：严格三级权限控制与撤回追踪"""

    __tablename__ = "assets"

    id = Column(String(40), primary_key=True, default=lambda: gen_id("ast"))
    project_id = Column(String(40), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    account_id = Column(String(40), ForeignKey("accounts.id", ondelete="SET NULL"), nullable=True, index=True)
    asset_type = Column(String(40), default="story", nullable=False)
    # story / opinion / failure / screenshot / table / artifact / skill / audience_quote / location / prepped_recording
    title = Column(String(200), nullable=False)
    content = Column(Text, nullable=False)
    source_ref = Column(String(255), default="创作者自述")
    visibility = Column(String(30), default="public_quotable", nullable=False)
    # private_only (仅本人) / reasoning_only (可用于推理) / public_quotable (可公开引用)
    usage_conditions = Column(Text, default="")
    revoked = Column(Boolean, default=False, nullable=False, index=True)
    revoked_at = Column(DateTime(timezone=True), nullable=True)
    tags_json = Column(Text, default="[]")
    reusable_prep = Column(Boolean, default=False, nullable=False)  # 是否为提前准备的可复用实测/道具/录屏
    reuse_minutes_saved = Column(Integer, default=0, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class Brief(Base):
    """本期任务"""

    __tablename__ = "briefs"

    id = Column(String(40), primary_key=True, default=lambda: gen_id("brf"))
    project_id = Column(String(40), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    account_id = Column(String(40), ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False, index=True)
    version = Column(Integer, default=1, nullable=False)
    raw_input = Column(Text, default="")
    summary_json = Column(Text, default="{}")
    primary_goal = Column(String(40), default="followers", nullable=False)
    # reach / followers / saves / discussion / tool_use / conversion
    guardrail_metric = Column(String(60), default="unfollow_rate")
    core_judgment = Column(Text, default="")
    required_scene = Column(Text, default="")
    forbidden_zones = Column(Text, default="")
    platform = Column(String(40), default="抖音")
    budget_minutes = Column(Integer, default=60, nullable=False)
    deadline_minutes = Column(Integer, nullable=True)  # 距本期截止剩余分钟数（空表示无硬性截止）
    deadline_at = Column(DateTime(timezone=True), nullable=True)
    production_mode = Column(String(40), default="真人口播")
    locked_items_json = Column(Text, default="[]")  # [{kind: sentence|evidence|shot, text: ...}]
    conflicts_json = Column(Text, default="[]")
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class SeriesColumn(Base):
    """起号实验：可持续栏目假设与 6 条首轮排期"""

    __tablename__ = "series_columns"

    id = Column(String(40), primary_key=True, default=lambda: gen_id("col"))
    project_id = Column(String(40), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    account_id = Column(String(40), ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(120), nullable=False)
    audience_desc = Column(Text, default="")
    episode_promise = Column(Text, default="")
    unique_evidence = Column(Text, default="")
    repeat_cost_minutes = Column(Integer, default=45)
    follow_up_topics_json = Column(Text, default="[]")
    schedule_json = Column(Text, default="[]")  # 6 条排期（成对可比选题 + 复验）
    decision_rules_json = Column(Text, default="{}")  # 保留/补样/换角度条件
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class ClientBriefExport(Base):
    """客户一页选题简报导出与版本确认记录"""

    __tablename__ = "client_brief_exports"

    id = Column(String(40), primary_key=True, default=lambda: gen_id("cbe"))
    project_id = Column(String(40), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    account_id = Column(String(40), ForeignKey("accounts.id", ondelete="SET NULL"), nullable=True)
    title = Column(String(200), nullable=False)
    redacted = Column(Boolean, default=True, nullable=False)
    content_markdown = Column(Text, nullable=False)
    selected_version = Column(String(80), default="")
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


# ============================================================================
# 2. 数据源、采集快照、事件簇、垂类样本、观众提问、供给抽样、订阅
# ============================================================================


class SourceConfig(Base):
    __tablename__ = "source_configs"

    id = Column(String(60), primary_key=True)  # e.g. bilibili_hot, weibo_hot, douban_discussion
    display_name = Column(String(120), nullable=False)
    platform = Column(String(40), nullable=False)
    board_type = Column(String(60), nullable=False)
    adapter_type = Column(String(40), nullable=False)
    capabilities_json = Column(Text, default="[]")
    license_note = Column(Text, default="")
    auth_conditions = Column(Text, default="公开读取")
    enabled = Column(Boolean, default=True, nullable=False)
    rate_limit_seconds = Column(Float, default=2.0, nullable=False)
    timeout_seconds = Column(Float, default=10.0, nullable=False)
    last_success_at = Column(DateTime(timezone=True), nullable=True)
    upstream_updated_at = Column(DateTime(timezone=True), nullable=True)
    last_attempt_at = Column(DateTime(timezone=True), nullable=True)
    failure_count = Column(Integer, default=0, nullable=False)
    circuit_open_until = Column(DateTime(timezone=True), nullable=True)
    last_failure_reason = Column(Text, default="")
    available_fields_json = Column(Text, default="[]")


class FetchLog(Base):
    __tablename__ = "fetch_logs"

    id = Column(String(40), primary_key=True, default=lambda: gen_id("flog"))
    source_id = Column(String(60), ForeignKey("source_configs.id", ondelete="CASCADE"), nullable=False, index=True)
    project_id = Column(String(40), ForeignKey("projects.id", ondelete="CASCADE"), nullable=True, index=True)
    aggregator_channel = Column(String(60), default="direct")
    status = Column(String(30), nullable=False)  # ok / cached_duplicate / failed / circuit_open / offline
    raw_count = Column(Integer, default=0)
    dedup_count = Column(Integer, default=0)
    usable_count = Column(Integer, default=0)
    upstream_updated_at = Column(DateTime(timezone=True), nullable=True)
    error_message = Column(Text, default="")
    duration_ms = Column(Integer, default=0)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class RawSignalRecord(Base):
    """原始线索记录（严格项目隔离；跨聚合器去重）"""

    __tablename__ = "raw_signal_records"

    id = Column(String(40), primary_key=True, default=lambda: gen_id("sig"))
    project_id = Column(String(40), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    platform = Column(String(40), nullable=False, index=True)
    source_board = Column(String(60), nullable=False, index=True)
    aggregator_channel = Column(String(60), default="direct", nullable=False)
    raw_id = Column(String(160), nullable=False)
    canonical_url = Column(String(500), default="")
    author_id = Column(String(120), default="")
    published_at = Column(DateTime(timezone=True), nullable=True)
    upstream_updated_at = Column(DateTime(timezone=True), nullable=True)
    observed_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    board_length = Column(Integer, nullable=True)
    rank = Column(Integer, nullable=True)
    relative_position = Column(Float, nullable=True)  # (board_length - rank)/(board_length - 1) if >= 2 else None
    metric_name = Column(String(60), default="")
    metric_unit = Column(String(40), default="")
    metric_value = Column(Float, nullable=True)
    metric_raw_text = Column(String(80), default="")
    sample_source = Column(String(60), default="public_board")
    license_scope = Column(String(60), default="public_reference")
    raw_title = Column(Text, nullable=False)
    raw_excerpt = Column(Text, default="")
    cover_url = Column(String(600), default="", nullable=False)
    hot_comments_json = Column(Text, default="[]", nullable=False)
    summary_one_liner = Column(Text, default="", nullable=False)
    low_follower_hit = Column(Boolean, default=False, nullable=False, index=True)
    engagement_ratio = Column(Float, nullable=True)
    category_tag = Column(String(80), default="", nullable=False)
    angles_json = Column(Text, default="[]", nullable=False)
    content_hash = Column(String(64), default="", index=True)
    is_example = Column(Boolean, default=False, nullable=False)  # 教学算例标记，不混入实时榜单
    cluster_id = Column(String(40), ForeignKey("event_clusters.id", ondelete="SET NULL"), nullable=True, index=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    __table_args__ = (
        Index("ix_raw_signal_dedup", "project_id", "platform", "source_board", "raw_id"),
    )


class ObservationSnapshot(Base):
    """同一原始条目在不同观测时刻的快照序列（防重复缓存虚增）"""

    __tablename__ = "observation_snapshots"

    id = Column(String(40), primary_key=True, default=lambda: gen_id("obs"))
    project_id = Column(String(40), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    signal_id = Column(String(40), ForeignKey("raw_signal_records.id", ondelete="CASCADE"), nullable=False, index=True)
    platform = Column(String(40), nullable=False)
    source_board = Column(String(60), nullable=False)
    aggregator_channel = Column(String(60), default="direct")
    upstream_updated_at = Column(DateTime(timezone=True), nullable=True)
    observed_at = Column(DateTime(timezone=True), default=utcnow, nullable=False, index=True)
    board_length = Column(Integer, nullable=True)
    rank = Column(Integer, nullable=True)
    relative_position = Column(Float, nullable=True)
    metric_name = Column(String(60), default="")
    metric_value = Column(Float, nullable=True)
    state = Column(String(30), default="on_board")  # on_board / off_board / fetch_failed
    cache_fingerprint = Column(String(120), default="", index=True)


class EventCluster(Base):
    """事件簇 + 三层剥洋葱拆解"""

    __tablename__ = "event_clusters"

    id = Column(String(40), primary_key=True, default=lambda: gen_id("evt"))
    project_id = Column(String(40), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    title = Column(String(240), nullable=False)
    entities_json = Column(Text, default="[]")
    platforms_json = Column(Text, default="[]")
    propagation_trail_json = Column(Text, default="[]")  # 跨站传播轨迹
    lifecycle = Column(String(30), default="unknown", nullable=False)
    # new / rising / flat / falling / evergreen / unknown
    trend_status = Column(String(30), default="unknown", nullable=False)
    # unknown / steady / rising / accelerating / cooling / fetch_failed
    evidence_count = Column(Integer, default=1, nullable=False)
    snapshot_count = Column(Integer, default=1, nullable=False)
    amateur_friendly = Column(Boolean, default=True, nullable=False)
    celebrity_downweighted = Column(Boolean, default=False, nullable=False)
    manual_locked = Column(Boolean, default=False, nullable=False)  # 人工合并/拆分锁定，重跑不覆盖
    is_example = Column(Boolean, default=False, nullable=False)

    # 三层剥洋葱 L1/L2/L3 JSON
    l1_json = Column(Text, default="{}")
    l2_json = Column(Text, default="{}")
    l3_json = Column(Text, default="{}")
    counterexamples_json = Column(Text, default="[]")
    unknowns_json = Column(Text, default="[]")
    change_since_last = Column(Text, default="")
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class BenchmarkSample(Base):
    """垂类作品样本（保留普通与失败样本）"""

    __tablename__ = "benchmark_samples"

    id = Column(String(40), primary_key=True, default=lambda: gen_id("bmk"))
    project_id = Column(String(40), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    author_handle = Column(String(120), nullable=False)
    platform = Column(String(40), nullable=False)
    format_type = Column(String(60), default="口播")
    title = Column(String(240), nullable=False)
    url = Column(String(500), default="")
    published_at = Column(DateTime(timezone=True), nullable=True)
    hours_since_publish = Column(Integer, default=72)
    views = Column(Integer, nullable=True)
    likes = Column(Integer, nullable=True)
    saves = Column(Integer, nullable=True)
    comments = Column(Integer, nullable=True)
    is_paid_promo = Column(Boolean, default=False, nullable=False)
    gives_verifiable_answer = Column(String(20), default="unknown")  # yes / no / unknown
    topic_tag = Column(String(80), default="")
    sample_source = Column(String(60), default="manual_import")
    notes = Column(Text, default="")
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class AudienceQuestion(Base):
    """观众真实问题（搜索词/提问/评论/私信/客服/后台导出）"""

    __tablename__ = "audience_questions"

    id = Column(String(40), primary_key=True, default=lambda: gen_id("aq"))
    project_id = Column(String(40), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    question_text = Column(Text, nullable=False)
    normalized_key = Column(String(200), default="", index=True)
    source_type = Column(String(40), default="comment")  # search / qa / comment / dm / support / backend_export / title_only
    source_scope = Column(String(120), default="用户导入")
    author_ref = Column(String(120), default="")
    platform = Column(String(40), default="通用")
    cluster_topic = Column(String(120), default="")
    hit_count = Column(Integer, default=1, nullable=False)
    total_sample_size = Column(Integer, default=1, nullable=False)
    dedup_method = Column(String(80), default="标准化文本+n-gram聚类")
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class SupplyGapAudit(Base):
    """供给抽样与缺口记录"""

    __tablename__ = "supply_gap_audits"

    id = Column(String(40), primary_key=True, default=lambda: gen_id("gap"))
    project_id = Column(String(40), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    keyword = Column(String(120), nullable=False)
    platform = Column(String(40), default="全平台")
    window_days = Column(Integer, default=30)
    total_sampled = Column(Integer, default=0, nullable=False)
    verifiable_answer_count = Column(Integer, default=0, nullable=False)
    anxiety_or_vague_count = Column(Integer, default=0, nullable=False)
    unjudgeable_count = Column(Integer, default=0, nullable=False)
    competition_level = Column(String(30), default="unknown", nullable=False)  # unknown / low_verifiable / medium / high
    sampling_bias_note = Column(Text, default="仅基于当前抽样关键词与时间窗，不代表全站总体分布")
    summary = Column(Text, default="")
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class WatchSubscription(Base):
    """订阅「受众问题 x 平台 x 形式」与提前准备"""

    __tablename__ = "watch_subscriptions"

    id = Column(String(40), primary_key=True, default=lambda: gen_id("sub"))
    project_id = Column(String(40), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(160), nullable=False)
    problem_keyword = Column(String(120), nullable=False)
    platform = Column(String(40), default="全平台")
    format_id = Column(String(40), nullable=True)
    min_independent_authors = Column(Integer, default=2)
    min_baseline_multiplier = Column(Float, default=1.5)
    cooldown_hours = Column(Integer, default=24)
    prepped_asset_ids_json = Column(Text, default="[]")
    pending_evidence_slots_json = Column(Text, default="[]")  # 必须等新证据才能写的开头/数据/结论
    scratch_minutes = Column(Integer, default=120)
    reuse_minutes = Column(Integer, default=25)
    last_triggered_at = Column(DateTime(timezone=True), nullable=True)
    last_state_hash = Column(String(64), default="")
    active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


# ============================================================================
# 3. 母题库、表达形式库、结构化推荐决策与偏好反馈
# ============================================================================


class Kernel(Base):
    """L3 长期母题库（情绪母题 / 实用任务 / 娱乐体验）"""

    __tablename__ = "kernels"

    id = Column(String(40), primary_key=True, default=lambda: gen_id("krn"))
    project_id = Column(String(40), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(120), nullable=False)
    category = Column(String(40), default="实用任务", nullable=False)  # 情绪母题 / 实用任务 / 娱乐体验 / 暂不归类
    parent_category = Column(String(60), default="核心需求")
    life_insight = Column(Text, nullable=False)
    psych_mechanism = Column(Text, default="")
    counterexample = Column(Text, default="")
    scenarios_json = Column(Text, default="[]")  # 至少三个不同生活场景
    angles_json = Column(Text, default="[]")
    timeline_json = Column(Text, default="[]")
    tags_json = Column(Text, default="[]")
    annotations = Column(Text, default="")
    usage_count = Column(Integer, default=0, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class FormatTemplate(Base):
    """表达形式库（含内置栏目模板与自定义栏目）"""

    __tablename__ = "format_templates"

    id = Column(String(40), primary_key=True, default=lambda: gen_id("fmt"))
    project_id = Column(String(40), ForeignKey("projects.id", ondelete="CASCADE"), nullable=True, index=True)
    # project_id=None 表示全局内置模板
    name = Column(String(120), nullable=False)
    is_builtin = Column(Boolean, default=False, nullable=False)
    suitable_topics = Column(Text, default="")
    fixed_opening = Column(Text, default="")
    visual_rules = Column(Text, default="")
    narrative_beats_json = Column(Text, default="[]")
    interactive_ending = Column(Text, default="")
    title_first_frame_promise = Column(Text, default="")
    retention_reason = Column(Text, default="")
    suspense_progression = Column(Text, default="")
    payoff_timing = Column(String(60), default="第25-35秒")
    share_save_trigger = Column(Text, default="")
    follow_reason = Column(Text, default="")
    observed_vs_hypothesized = Column(Text, default="模板结构为假设规则，需结合账号实测复盘校准")
    default_cost_minutes = Column(Integer, default=45, nullable=False)
    minimal_shoot_method = Column(Text, default="")
    requires_camera = Column(Boolean, default=False, nullable=False)
    requires_interactive_artifact = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class Recommendation(Base):
    """结构化创作决策方案（严格对齐规格书必填字段）"""

    __tablename__ = "recommendations"

    id = Column(String(40), primary_key=True, default=lambda: gen_id("rec"))
    project_id = Column(String(40), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    account_id = Column(String(40), ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False, index=True)
    brief_id = Column(String(40), ForeignKey("briefs.id", ondelete="SET NULL"), nullable=True)
    brief_version = Column(Integer, default=1, nullable=False)
    rule_version = Column(String(30), default="rules_v2.0", nullable=False)

    audience_job = Column(Text, nullable=False)
    kernel_ids_json = Column(Text, default="[]")
    source_ids_json = Column(Text, default="[]")
    asset_ids_json = Column(Text, default="[]")
    format_id = Column(String(40), nullable=True)
    first_frame = Column(Text, default="")
    payoff = Column(Text, default="")
    cost_minutes = Column(Integer, default=45, nullable=False)
    expires_at = Column(DateTime(timezone=True), nullable=True)
    decision = Column(String(20), nullable=False, index=True)  # primary / backup / experiment / defer

    reasons_json = Column(Text, default="[]")
    counterevidence_json = Column(Text, default="[]")
    primary_metric = Column(String(80), nullable=False)
    guardrail = Column(String(80), nullable=False)
    window = Column(String(40), default="72h", nullable=False)
    next_test = Column(Text, default="")

    # 完整五段式决策卡片、分项评分、反向检查、证据快照
    card_payload_json = Column(Text, default="{}")
    score_breakdown_json = Column(Text, default="{}")
    feasibility_json = Column(Text, default="{}")
    reverse_check_json = Column(Text, default="{}")
    evidence_snapshot_json = Column(Text, default="{}")
    is_example = Column(Boolean, default=False, nullable=False)

    status = Column(String(30), default="active", nullable=False)  # active / adopted / deferred / rejected
    opened_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    adopted_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class RecommendationFeedback(Base):
    """偏好反馈（与发布表现严格分表存储）"""

    __tablename__ = "recommendation_feedbacks"

    id = Column(String(40), primary_key=True, default=lambda: gen_id("fb"))
    project_id = Column(String(40), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    recommendation_id = Column(String(40), ForeignKey("recommendations.id", ondelete="CASCADE"), nullable=False, index=True)
    action = Column(String(30), nullable=False)  # adopt / swap_format / adjust_goal / defer / reject / score_override
    reject_reason = Column(String(40), default="")
    # no_time / no_asset / not_me / already_done / wrong_audience / distrust_evidence
    note = Column(Text, default="")
    diff_json = Column(Text, default="{}")
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


# ============================================================================
# 4. 创作台草稿与版本
# ============================================================================


class ProductionDraft(Base):
    __tablename__ = "production_drafts"

    id = Column(String(40), primary_key=True, default=lambda: gen_id("drf"))
    project_id = Column(String(40), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    account_id = Column(String(40), ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False, index=True)
    recommendation_id = Column(String(40), ForeignKey("recommendations.id", ondelete="SET NULL"), nullable=True)
    brief_id = Column(String(40), ForeignKey("briefs.id", ondelete="SET NULL"), nullable=True)
    title = Column(String(240), nullable=False)
    platform = Column(String(40), default="抖音")
    format_id = Column(String(40), nullable=True)
    kernel_ids_json = Column(Text, default="[]")
    asset_ids_json = Column(Text, default="[]")
    current_version_num = Column(Integer, default=1, nullable=False)
    needs_review = Column(Boolean, default=False, nullable=False)  # 素材撤回后标红提示复核
    review_reason = Column(Text, default="")
    published = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class DraftVersion(Base):
    __tablename__ = "draft_versions"

    id = Column(String(40), primary_key=True, default=lambda: gen_id("ver"))
    draft_id = Column(String(40), ForeignKey("production_drafts.id", ondelete="CASCADE"), nullable=False, index=True)
    project_id = Column(String(40), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    version_num = Column(Integer, nullable=False)
    change_summary = Column(String(240), default="初始生成")
    generation_mode = Column(String(40), default="local_rules")  # local_rules / llm_verified / manual_edit
    model_name = Column(String(80), default="")
    payload_json = Column(Text, nullable=False)
    # payload_json 含: angles, selected_angle, promise_check, titles, cover_text, first_frame_sketch,
    # hooks(3), recommended_hook_index, platform_pack, storyboard[], prep_checklist[], shoot_order[],
    # estimated_minutes, pinned_comment, next_episode_promise, interactive_tool, audit_report
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    __table_args__ = (UniqueConstraint("draft_id", "version_num", name="uq_draft_version_num"),)


# ============================================================================
# 5. 看板、发布记录（冻结档案快照）、指标快照、复盘
# ============================================================================


class KanbanItem(Base):
    __tablename__ = "kanban_items"

    id = Column(String(40), primary_key=True, default=lambda: gen_id("kbn"))
    project_id = Column(String(40), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    account_id = Column(String(40), ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False, index=True)
    recommendation_id = Column(String(40), ForeignKey("recommendations.id", ondelete="SET NULL"), nullable=True)
    draft_id = Column(String(40), ForeignKey("production_drafts.id", ondelete="SET NULL"), nullable=True)
    canvas_graph_id = Column(String(40), ForeignKey("canvas_graphs.id", ondelete="SET NULL"), nullable=True, index=True)
    parent_kanban_id = Column(String(40), ForeignKey("kanban_items.id", ondelete="SET NULL"), nullable=True)
    title = Column(String(240), nullable=False)
    column_status = Column(String(30), default="idea", nullable=False, index=True)
    # idea (灵感储备) / to_shoot (待拍摄) / in_production (制作中) / published_review (已发布复盘)
    position = Column(Integer, default=0, nullable=False)
    platform = Column(String(40), default="抖音")
    cover_color = Column(String(40), default="", nullable=False)
    primary_goal = Column(String(40), default="followers")
    hypothesis = Column(Text, default="")
    control_reference = Column(Text, default="")  # 对照说明
    changed_variable = Column(Text, default="")  # 本轮唯一改动变量
    scheduled_date = Column(String(30), default="")
    notes = Column(Text, default="")
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class PublishRecord(Base):
    """每次发布绑定平台、账号与发布瞬间的不可变档案快照"""

    __tablename__ = "publish_records"

    id = Column(String(40), primary_key=True, default=lambda: gen_id("pub"))
    project_id = Column(String(40), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    account_id = Column(String(40), ForeignKey("accounts.id", ondelete="CASCADE"), nullable=False, index=True)
    kanban_item_id = Column(String(40), ForeignKey("kanban_items.id", ondelete="SET NULL"), nullable=True, index=True)
    recommendation_id = Column(String(40), ForeignKey("recommendations.id", ondelete="SET NULL"), nullable=True)
    draft_version_id = Column(String(40), ForeignKey("draft_versions.id", ondelete="SET NULL"), nullable=True)
    publish_date = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    platform = Column(String(40), nullable=False)
    format_type = Column(String(60), default="真人口播")
    actual_title = Column(String(240), nullable=False)
    actual_cover = Column(String(240), default="")
    actual_hook = Column(Text, default="")
    actual_duration_sec = Column(Integer, nullable=True)
    actual_cost_minutes = Column(Integer, nullable=True)
    promotion_type = Column(String(30), default="organic", nullable=False)  # organic / paid / external_interference
    hypothesis = Column(Text, default="")
    primary_goal = Column(String(40), default="followers", nullable=False)
    primary_metric_key = Column(String(60), default="followers_per_1k_views", nullable=False)
    guardrail_key = Column(String(60), default="unfollow_rate")
    attribution_scope = Column(String(30), default="per_video", nullable=False)  # per_video / account_level / unknown
    # 冻结发布当时的档案快照，后续修改档案不得篡改此快照
    persona_snapshot_json = Column(Text, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class MetricSnapshot(Base):
    """24h / 72h / 7d / 30d 指标快照，严格区分 None 与 0"""

    __tablename__ = "metric_snapshots"

    id = Column(String(40), primary_key=True, default=lambda: gen_id("ms"))
    project_id = Column(String(40), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    publish_record_id = Column(String(40), ForeignKey("publish_records.id", ondelete="CASCADE"), nullable=False, index=True)
    window_label = Column(String(20), nullable=False)  # 24h / 72h / 7d / 30d
    recorded_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    is_window_complete = Column(Boolean, default=True, nullable=False)
    # None 表示未知/未填，0 表示真实为零
    impressions = Column(Integer, nullable=True)
    views = Column(Integer, nullable=True)
    likes = Column(Integer, nullable=True)
    comments = Column(Integer, nullable=True)
    completion_rate = Column(Float, nullable=True)  # 完播率百分比 (0~100)
    retention_3s_rate = Column(Float, nullable=True)  # 前3秒留存率百分比 (0~100)
    new_followers = Column(Integer, nullable=True)
    account_daily_new_followers = Column(Integer, nullable=True)
    saves = Column(Integer, nullable=True)
    valid_discussions = Column(Integer, nullable=True)
    discussion_sample_denominator = Column(Integer, nullable=True)
    tool_unique_opens = Column(Integer, nullable=True)
    tool_first_completions = Column(Integer, nullable=True)
    conversions = Column(Integer, nullable=True)
    unfollows = Column(Integer, nullable=True)
    negative_feedback = Column(Integer, nullable=True)
    metric_definitions_json = Column(Text, default="{}")
    source_note = Column(String(120), default="手动录入")
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    __table_args__ = (UniqueConstraint("publish_record_id", "window_label", name="uq_publish_window"),)


class ReviewNote(Base):
    """复盘结论与待确认偏好变更"""

    __tablename__ = "review_notes"

    id = Column(String(40), primary_key=True, default=lambda: gen_id("rev"))
    project_id = Column(String(40), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    publish_record_id = Column(String(40), ForeignKey("publish_records.id", ondelete="CASCADE"), nullable=False, index=True)
    known_phenomena = Column(Text, default="")
    alternative_explanations = Column(Text, default="")
    next_single_change = Column(Text, default="")
    suggested_preference_update_json = Column(Text, default="{}")
    preference_confirmed = Column(Boolean, default=False, nullable=False)
    next_kanban_item_id = Column(String(40), nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


# ============================================================================
# 6. 持久任务、SSE 事件流、模型配置（密钥不回显）与用量日志
# ============================================================================


class JobTask(Base):
    __tablename__ = "job_tasks"

    id = Column(String(40), primary_key=True, default=lambda: gen_id("job"))
    project_id = Column(String(40), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    idempotency_key = Column(String(120), unique=True, nullable=False, index=True)
    task_type = Column(String(40), nullable=False)  # scan / generate_draft / rewrite / analyze
    status = Column(String(30), default="pending", nullable=False)
    # pending / running / completed / failed / cancelled
    lease_owner = Column(String(80), default="")
    heartbeat_at = Column(DateTime(timezone=True), nullable=True)
    retry_count = Column(Integer, default=0, nullable=False)
    max_retries = Column(Integer, default=2, nullable=False)
    result_json = Column(Text, default="{}")
    error_message = Column(Text, default="")
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class JobEvent(Base):
    __tablename__ = "job_events"

    id = Column(Integer, primary_key=True, autoincrement=True)
    job_id = Column(String(40), ForeignKey("job_tasks.id", ondelete="CASCADE"), nullable=False, index=True)
    project_id = Column(String(40), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    seq = Column(Integer, nullable=False)
    event_type = Column(String(40), nullable=False)  # stage / chunk / source_status / done / error / cancelled
    payload_json = Column(Text, default="{}")
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class LlmConfig(Base):
    """服务端模型配置（密钥不明文返回；切换域名自动解绑原密钥）"""

    __tablename__ = "llm_configs"

    id = Column(String(40), primary_key=True, default="default")
    provider = Column(String(40), default="local", nullable=False)
    # local / openai / deepseek / gemini / anthropic / openai_compatible
    base_url = Column(String(300), default="")
    model_name = Column(String(120), default="")
    api_key_masked = Column(String(80), default="")
    has_key = Column(Boolean, default=False, nullable=False)
    daily_budget_usd = Column(Float, default=2.0, nullable=False)
    per_task_budget_usd = Column(Float, default=0.3, nullable=False)
    timeout_seconds = Column(Float, default=60.0, nullable=False)
    capabilities_json = Column(Text, default='{"text": false, "structured": false, "streaming": false}')
    last_tested_at = Column(DateTime(timezone=True), nullable=True)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class LlmUsageLog(Base):
    __tablename__ = "llm_usage_logs"

    id = Column(String(40), primary_key=True, default=lambda: gen_id("llm"))
    project_id = Column(String(40), ForeignKey("projects.id", ondelete="CASCADE"), nullable=True, index=True)
    step_name = Column(String(60), nullable=False)
    provider = Column(String(40), nullable=False)
    model_name = Column(String(120), default="")
    template_version = Column(String(40), default="prompt_v2.0")
    rule_version = Column(String(40), default="rules_v2.0")
    status = Column(String(30), nullable=False)  # ok / fallback_local / budget_exceeded / validation_failed / error
    fallback_scope = Column(String(120), default="")
    latency_ms = Column(Integer, default=0)
    estimated_cost_usd = Column(Float, default=0.0)
    repair_attempts = Column(Integer, default=0)
    error_stage = Column(String(60), default="")
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class SystemSetting(Base):
    """持久化系统级键值配置（如独立调度进程共享的巡检间隔）"""

    __tablename__ = "system_settings"

    key = Column(String(80), primary_key=True)
    value = Column(Text, default="", nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


# ============================================================================
# 7. V3 自由缩放节点画布（@xyflow/react + DSH 实时协作）
# ============================================================================


class CanvasGraph(Base):
    """自由缩放分镜画布，绑定专属 DSH 会话与版本同步"""

    __tablename__ = "canvas_graphs"

    id = Column(String(40), primary_key=True, default=lambda: gen_id("cvg"))
    project_id = Column(String(40), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    account_id = Column(String(40), ForeignKey("accounts.id", ondelete="SET NULL"), nullable=True, index=True)
    title = Column(String(240), default="未命名创作画布", nullable=False)
    platform = Column(String(40), default="douyin", nullable=False)  # douyin / xiaohongshu / bilibili
    dsh_session_id = Column(String(120), default="", nullable=False, index=True)
    nodes_json = Column(Text, default="[]", nullable=False)
    edges_json = Column(Text, default="[]", nullable=False)
    viewport_json = Column(Text, default='{"x": 0, "y": 0, "zoom": 1}', nullable=False)
    version = Column(Integer, default=1, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class VideoReference(Base):
    """V3 爆款复刻 / 提文案 & 看片拆解对标学习库"""

    __tablename__ = "video_references"

    id = Column(String(40), primary_key=True, default=lambda: gen_id("vref"))
    project_id = Column(String(40), ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True)
    platform = Column(String(40), default="B站", nullable=False, index=True)
    url = Column(String(600), default="", nullable=False)
    author_name = Column(String(120), default="", nullable=False)
    title = Column(String(240), default="", nullable=False)
    cover_url = Column(String(600), default="", nullable=False)
    duration_sec = Column(Integer, nullable=True)
    transcript_json = Column(Text, default="{}", nullable=False)
    keyframe_grid_path = Column(String(500), default="", nullable=False)
    style_analysis_json = Column(Text, default="{}", nullable=False)
    is_saved = Column(Boolean, default=True, nullable=False, index=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

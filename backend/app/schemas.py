from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field, field_validator


# ============================================================================
# 项目、账号、档案、素材、本期任务
# ============================================================================


class ProjectCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    description: str = ""
    client_label: str = ""


class ProjectOut(BaseModel):
    id: str
    name: str
    description: str
    client_label: str
    is_demo: bool
    archived: bool
    created_at: datetime
    updated_at: datetime


class AccountCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    platform: str = "抖音"
    handle: str = ""
    followers_count: int | None = None
    target_audience: str = ""
    value_promise: str = ""
    available_resources: str = ""
    today_time_minutes: int = Field(default=60, ge=5, le=1440)
    primary_goal: Literal["reach", "followers", "saves", "discussion", "tool_use", "conversion"] = "followers"
    help_requests: list[str] = Field(default_factory=list)
    background: str = ""
    audience_situation: str = ""
    expertise_boundary: str = ""
    monetization_path: str = ""
    attract_who: str = ""
    avoid_who: str = ""
    platforms: list[str] = Field(default_factory=lambda: ["抖音", "小红书", "B站"])
    weekly_capacity: int = Field(default=3, ge=1, le=21)
    camera_privacy_limits: str = "可出镜"
    equipment_budget: str = "手机+台灯，零外包预算"
    creator_archetype: str = "general"
    style_empathy: int = Field(default=60, ge=0, le=100)
    style_sharpness: int = Field(default=55, ge=0, le=100)
    style_absurdity: int = Field(default=20, ge=0, le=100)
    style_reflection: int = Field(default=50, ge=0, le=100)
    style_practicality: int = Field(default=75, ge=0, le=100)


class AccountUpdate(BaseModel):
    name: str | None = None
    platform: str | None = None
    handle: str | None = None
    followers_count: int | None = None
    target_audience: str | None = None
    value_promise: str | None = None
    available_resources: str | None = None
    today_time_minutes: int | None = Field(default=None, ge=5, le=1440)
    primary_goal: Literal["reach", "followers", "saves", "discussion", "tool_use", "conversion"] | None = None
    help_requests: list[str] | None = None
    pending_assumptions: list[str] | None = None
    background: str | None = None
    audience_situation: str | None = None
    expertise_boundary: str | None = None
    monetization_path: str | None = None
    attract_who: str | None = None
    avoid_who: str | None = None
    platforms: list[str] | None = None
    weekly_capacity: int | None = Field(default=None, ge=1, le=21)
    camera_privacy_limits: str | None = None
    equipment_budget: str | None = None
    creator_archetype: str | None = None
    liked_drafts: list[str] | None = None
    disliked_drafts: list[str] | None = None
    extracted_style: dict[str, Any] | None = None
    style_empathy: int | None = Field(default=None, ge=0, le=100)
    style_sharpness: int | None = Field(default=None, ge=0, le=100)
    style_absurdity: int | None = Field(default=None, ge=0, le=100)
    style_reflection: int | None = Field(default=None, ge=0, le=100)
    style_practicality: int | None = Field(default=None, ge=0, le=100)


class StylePreviewRequest(BaseModel):
    sample_sentence: str = "很多人都在纠结两个工作怎么选，其实把通勤时间算进去就清楚了。"
    style_empathy: int = Field(default=60, ge=0, le=100)
    style_sharpness: int = Field(default=55, ge=0, le=100)
    style_absurdity: int = Field(default=20, ge=0, le=100)
    style_reflection: int = Field(default=50, ge=0, le=100)
    style_practicality: int = Field(default=75, ge=0, le=100)


class AssetCreate(BaseModel):
    account_id: str | None = None
    asset_type: Literal[
        "story",
        "opinion",
        "failure",
        "screenshot",
        "table",
        "artifact",
        "skill",
        "audience_quote",
        "location",
        "prepped_recording",
        "canvas_reference",
    ] = "story"
    title: str = Field(..., min_length=1, max_length=200)
    content: str = Field(..., min_length=1)
    source_ref: str = "创作者自述"
    visibility: Literal["private_only", "reasoning_only", "public_quotable"] = "public_quotable"
    usage_conditions: str = ""
    tags: list[str] = Field(default_factory=list)
    reusable_prep: bool = False
    reuse_minutes_saved: int = Field(default=0, ge=0, le=600)


class AssetUpdate(BaseModel):
    title: str | None = None
    content: str | None = None
    source_ref: str | None = None
    visibility: Literal["private_only", "reasoning_only", "public_quotable"] | None = None
    usage_conditions: str | None = None
    revoked: bool | None = None
    tags: list[str] | None = None
    reusable_prep: bool | None = None
    reuse_minutes_saved: int | None = Field(default=None, ge=0, le=600)


class BriefCreate(BaseModel):
    account_id: str
    raw_input: str = ""
    primary_goal: Literal["reach", "followers", "saves", "discussion", "tool_use", "conversion"] = "followers"
    guardrail_metric: str = "unfollow_rate"
    core_judgment: str = ""
    required_scene: str = ""
    forbidden_zones: str = ""
    platform: str = "抖音"
    budget_minutes: int = Field(default=60, ge=5, le=1440)
    deadline_minutes: int | None = Field(default=None, ge=1, le=10080)
    production_mode: str = "真人口播"
    locked_items: list[dict[str, str]] = Field(default_factory=list)


# ============================================================================
# 信号采集、分析与结构化推荐契约
# ============================================================================


class ManualSignalIngest(BaseModel):
    title: str = Field(..., min_length=1, max_length=240)
    content: str = ""
    platform: str = "手动投喂"
    source_board: str = "manual_paste"
    canonical_url: str = ""
    author_id: str = ""
    sample_source: str = "user_paste"
    license_scope: str = "user_owned"
    is_example: bool = False


class UrlIngestRequest(BaseModel):
    url: str = Field(..., min_length=8, max_length=1000)
    platform: str = "公开网页"


class AudienceQuestionCreate(BaseModel):
    question_text: str = Field(..., min_length=2)
    source_type: Literal["search", "qa", "comment", "dm", "support", "backend_export", "title_only"] = "comment"
    source_scope: str = "用户导入"
    author_ref: str = ""
    platform: str = "通用"
    cluster_topic: str = ""


class BenchmarkCreate(BaseModel):
    author_handle: str = Field(..., min_length=1)
    platform: str = "抖音"
    format_type: str = "口播"
    title: str = Field(..., min_length=1)
    url: str = ""
    hours_since_publish: int = Field(default=72, ge=1)
    views: int | None = Field(default=None, ge=0)
    likes: int | None = Field(default=None, ge=0)
    saves: int | None = Field(default=None, ge=0)
    comments: int | None = Field(default=None, ge=0)
    is_paid_promo: bool = False
    gives_verifiable_answer: Literal["yes", "no", "unknown"] = "unknown"
    topic_tag: str = ""
    notes: str = ""


class RecommendationRequest(BaseModel):
    account_id: str
    brief_id: str | None = None
    entry_mode: Literal["rising_opportunity", "own_topic", "from_past_work"] = "rising_opportunity"
    custom_topic: str = ""
    past_publish_id: str | None = None
    # 可选实时覆盖参数（用于首页/对比页切换条件即时重排）
    override_goal: Literal["reach", "followers", "saves", "discussion", "tool_use", "conversion"] | None = None
    override_budget_minutes: int | None = Field(default=None, ge=5, le=1440)
    override_deadline_minutes: int | None = Field(default=None, ge=1, le=10080)
    override_platform: str | None = None
    override_camera_limit: str | None = None
    exclude_asset_ids: list[str] = Field(default_factory=list)
    new_contradicting_evidence: str = ""


class RecommendationFeedbackRequest(BaseModel):
    action: Literal["adopt", "swap_format", "adjust_goal", "defer", "reject", "score_override"]
    reject_reason: Literal[
        "", "no_time", "no_asset", "not_me", "already_done", "wrong_audience", "distrust_evidence"
    ] = ""
    note: str = ""
    new_format_id: str | None = None
    new_goal: str | None = None
    score_overrides: dict[str, int] | None = None


class RecommendationContract(BaseModel):
    """规格书第四节要求的强制结构化字段契约"""

    id: str
    project_id: str
    account_id: str
    brief_version: int
    audience_job: str
    kernel_ids: list[str]
    source_ids: list[str]
    asset_ids: list[str]
    format_id: str | None
    first_frame: str
    payoff: str
    cost_minutes: int
    expires_at: datetime | None
    decision: Literal["primary", "backup", "experiment", "defer"]
    reasons: list[str]
    counterevidence: list[str]
    primary_metric: str
    guardrail: str
    window: str
    next_test: str
    card_payload: dict[str, Any] = Field(default_factory=dict)
    score_breakdown: dict[str, Any] = Field(default_factory=dict)
    feasibility: dict[str, Any] = Field(default_factory=dict)
    reverse_check: dict[str, Any] = Field(default_factory=dict)
    status: str = "active"


# ============================================================================
# 创作台、分镜、局部改稿
# ============================================================================


class StoryboardSegment(BaseModel):
    index: int
    start_sec: int = Field(..., ge=0)
    end_sec: int = Field(..., gt=0)
    camera_action: str
    spoken_text: str
    screen_text: str = ""
    asset_ref: str = ""
    emotion_sound: str = ""
    viewer_question: str = ""
    payoff_flag: bool = False
    locked: bool = False
    ai_prompts: dict[str, str] = Field(default_factory=dict)

    @field_validator("end_sec")
    @classmethod
    def check_end_gt_start(cls, v: int, info):
        start = info.data.get("start_sec", 0)
        if v <= start:
            raise ValueError("分镜结束秒数必须大于开始秒数")
        return v


class DraftGenerateRequest(BaseModel):
    account_id: str
    recommendation_id: str | None = None
    brief_id: str | None = None
    custom_topic: str = ""
    kernel_ids: list[str] = Field(default_factory=list)
    format_id: str | None = None
    platform: str = "抖音"
    selected_angle_index: int = Field(default=0, ge=0, le=3)
    custom_angle: dict[str, str] | None = None
    previewed_angles: list[dict[str, Any]] | None = None
    include_interactive_tool: bool = False
    include_visual_prompts: bool = False


class DraftRewriteRequest(BaseModel):
    action: Literal[
        "de_preach",
        "concrete_example",
        "swap_hook_3s",
        "inject_asset",
        "shorten_20",
        "compress_45s",
        "manual_edit",
        "toggle_lock",
    ]
    segment_index: int | None = None
    asset_id: str | None = None
    manual_text: str | None = None
    manual_screen_text: str | None = None
    locked: bool | None = None
    force_unlock: bool = False


# ============================================================================
# 看板、发布记录、指标快照、复盘
# ============================================================================


class KanbanCreate(BaseModel):
    account_id: str
    recommendation_id: str | None = None
    draft_id: str | None = None
    canvas_graph_id: str | None = None
    parent_kanban_id: str | None = None
    title: str = Field(..., min_length=1, max_length=240)
    column_status: Literal["idea", "to_shoot", "in_production", "published_review"] = "idea"
    platform: str = "抖音"
    cover_color: str = ""
    primary_goal: str = "followers"
    hypothesis: str = ""
    control_reference: str = ""
    changed_variable: str = ""
    scheduled_date: str = ""
    notes: str = ""


class KanbanUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=240)
    column_status: Literal["idea", "to_shoot", "in_production", "published_review"] | None = None
    platform: str | None = None
    cover_color: str | None = None
    scheduled_date: str | None = None
    canvas_graph_id: str | None = None
    notes: str | None = None
    changed_variable: str | None = None
    hypothesis: str | None = None


class KanbanMove(BaseModel):
    column_status: Literal["idea", "to_shoot", "in_production", "published_review"]
    position: int = 0


class PublishRecordCreate(BaseModel):
    account_id: str
    kanban_item_id: str | None = None
    recommendation_id: str | None = None
    draft_version_id: str | None = None
    publish_date: datetime | None = None
    platform: str = "抖音"
    format_type: str = "真人口播"
    actual_title: str = Field(..., min_length=1, max_length=240)
    actual_cover: str = ""
    actual_hook: str = ""
    actual_duration_sec: int | None = Field(default=None, ge=1)
    actual_cost_minutes: int | None = Field(default=None, ge=1)
    promotion_type: Literal["organic", "paid", "external_interference"] = "organic"
    hypothesis: str = ""
    primary_goal: Literal["reach", "followers", "saves", "discussion", "tool_use", "conversion"] = "followers"
    primary_metric_key: str = "followers_per_1k_views"
    guardrail_key: str = "unfollow_rate"
    attribution_scope: Literal["per_video", "account_level", "unknown"] = "per_video"


class MetricSnapshotCreate(BaseModel):
    window_label: Literal["24h", "72h", "7d", "30d"] = "72h"
    is_window_complete: bool = True
    impressions: int | None = Field(default=None, ge=0)
    views: int | None = Field(default=None, ge=0)
    likes: int | None = Field(default=None, ge=0)
    comments: int | None = Field(default=None, ge=0)
    completion_rate: float | None = Field(default=None, ge=0.0, le=100.0)
    retention_3s_rate: float | None = Field(default=None, ge=0.0, le=100.0)
    new_followers: int | None = Field(default=None, ge=0)
    account_daily_new_followers: int | None = Field(default=None, ge=0)
    saves: int | None = Field(default=None, ge=0)
    valid_discussions: int | None = Field(default=None, ge=0)
    discussion_sample_denominator: int | None = Field(default=None, ge=0)
    tool_unique_opens: int | None = Field(default=None, ge=0)
    tool_first_completions: int | None = Field(default=None, ge=0)
    conversions: int | None = Field(default=None, ge=0)
    unfollows: int | None = Field(default=None, ge=0)
    negative_feedback: int | None = Field(default=None, ge=0)
    source_note: str = "手动录入"
    metric_definitions: dict[str, str] = Field(default_factory=dict)


class LlmConfigUpdate(BaseModel):
    provider: Literal["local", "openai", "deepseek", "gemini", "anthropic", "openai_compatible"] = "local"
    base_url: str = ""
    model_name: str = ""
    api_key: str | None = None  # 只写，响应只返回掩码
    daily_budget_usd: float = Field(default=2.0, ge=0.0, le=500.0)
    per_task_budget_usd: float = Field(default=0.3, ge=0.0, le=50.0)
    timeout_seconds: float = Field(default=60.0, ge=3.0, le=180.0)

export interface DecisionCardData {
  id: string;
  decision: 'primary' | 'backup' | 'experiment' | 'defer';
  audience_job: string;
  format_name?: string;
  cost_minutes: number;
  scratch_minutes?: number;
  primary_metric: string;
  guardrail: string;
  window: string;
  next_test: string;
  reasons: string[];
  counterevidence: string[];
  source_ids: string[];
  asset_ids: string[];
  status?: string;
  card_payload: {
    what_to_shoot: { title: string; target_audience: string; concrete_scene: string; takeaway: string };
    why_now: {
      source_refs: string[];
      observed_at: string;
      trend_statement: string;
      heat_vs_demand_vs_inference: { heat: string; demand: string; supply_gap: string; author_inference: string };
      sample_boundary: string;
      counterexample: string;
      abandon_timeliness_rule: string;
    };
    why_you: {
      confirmed_assets: string[];
      what_others_miss: string;
      evidence_gathering_method: string;
    };
    how_to_shoot: {
      first_frame: string;
      hook_3s: string;
      mid_evidence: string;
      end_payoff: string;
      format_name: string;
      platform: string;
      estimated_duration_sec: number;
      prep_and_shoot_minutes: number;
      min_materials: string;
      first_step: string;
      alt_format_tradeoff: string;
    };
    what_to_learn: {
      primary_metric: string;
      guardrail_metric: string;
      window: string;
      baseline_comparison: string;
      failure_signal: string;
      next_single_variable: string;
      why_watch_next: string;
    };
  };
  score_breakdown: {
    dimensions: Record<string, { score: number | null; basis: string }>;
    known_score: number;
    max_known_score: number;
    coverage_count: number;
    unknown_fields: string[];
    external_demand_strength: string;
    trend_status: string;
    note: string;
  };
  feasibility: {
    passed: boolean;
    blockers: string[];
    adaptations: string[];
    must_correct_content: boolean;
  };
  reverse_check: {
    most_likely_failure: string;
    falsifying_evidence: string;
    half_time_validation: string;
  };
}

export interface DecisionBundle {
  goal: string;
  goal_label?: string;
  budget_minutes: number;
  deadline_minutes: number | null;
  primary: DecisionCardData | null;
  backup: DecisionCardData | null;
  experiment: DecisionCardData | null;
  defer: DecisionCardData | null;
  missing_evidence_checklist: string[];
}

export interface TrendSampleItem {
  signal_id: string;
  title: string;
  platform: string;
  source_board: string;
  rank: number | null;
  board_length: number | null;
  state: string;
  observed_at: string;
}

export interface TrendPointItem {
  time: string;
  snapshot_count: number;
  avg_relative_pos: number | null;
  platforms_covered: number;
  coverage_annotation?: string;
  samples?: TrendSampleItem[];
}

export interface FormatOption {
  id: string;
  name: string;
  default_cost_minutes: number;
}

export interface BriefItem {
  id: string;
  version: number;
  raw_input: string;
  primary_goal: string;
  guardrail_metric: string;
  core_judgment: string;
  required_scene: string;
  forbidden_zones: string;
  platform: string;
  budget_minutes: number;
  deadline_minutes: number | null;
  production_mode: string;
  locked_items: Array<{ kind: string; text: string }>;
  conflicts: Array<{ conflict: string; minimal_adjustment: string }>;
  created_at: string;
}

export interface CuratedSignalItem {
  id: string;
  title: string;
  platforms: string[];
  lifecycle: string;
  trend_status: string;
  evidence_count: number;
  is_example: boolean;
}

export interface DashboardData {
  offline_mode: boolean;
  active_account: {
    id: string;
    name: string;
    platform: string;
    primary_goal: string;
    today_time_minutes: number;
    camera_privacy_limits: string;
  } | null;
  decision_bundle: DecisionBundle | null;
  schedule: Array<{ episode: number; week: number; pair: string; topic: string; variable: string }>;
  pending_reviews: Array<{ id: string; actual_title: string; platform: string; primary_goal: string; publish_date: string }>;
  source_statuses: Array<{
    id: string;
    display_name: string;
    platform: string;
    board_type: string;
    status: string;
    last_success_at: string | null;
    last_failure_reason: string;
  }>;
  stats: {
    raw_today: number;
    dedup_today: number;
    usable_today: number;
    kernel_count: number;
    asset_count: number;
    to_shoot_count: number;
  };
  curated_six: CuratedSignalItem[];
  trend_chart: TrendPointItem[];
}

export interface ScanLogItem {
  source_id: string;
  display_name?: string;
  status: string;
  error?: string;
  usable_count?: number;
}

export interface DiffSummary {
  changed_condition: string;
  diffs: Array<{ field: string; before: string; after: string }>;
}

export const DIM_LABELS: Record<string, string> = {
  problem_specificity: '受众问题具体度',
  goal_alignment: '本期目标匹配',
  creator_evidence: '个人证据说服力',
  format_payoff: '形式兑现力',
  series_potential: '连载潜力',
};

export const REJECT_REASONS = [
  { code: 'no_time', label: '没时间' },
  { code: 'no_asset', label: '没素材' },
  { code: 'not_me', label: '不像我' },
  { code: 'already_done', label: '已经做过' },
  { code: 'wrong_audience', label: '受众不对' },
  { code: 'distrust_evidence', label: '不相信证据' },
];

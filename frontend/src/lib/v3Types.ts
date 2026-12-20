export type PlatformCode = 'douyin' | 'xiaohongshu' | 'bilibili';

export interface PlatformOption {
  code: PlatformCode;
  label: string;
  shortLabel: string;
  cnName: string;
  hint: string;
  badgeCls: string;
}

export const PLATFORM_OPTIONS: PlatformOption[] = [
  {
    code: 'douyin',
    label: '抖音短视频',
    shortLabel: '抖音',
    cnName: '抖音',
    hint: '前3秒钩子 · 30~60秒强节奏完播',
    badgeCls: 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950',
  },
  {
    code: 'xiaohongshu',
    label: '小红书图文',
    shortLabel: '小红书',
    cnName: '小红书',
    hint: '封面点击 · 搜索词与收藏干货',
    badgeCls: 'bg-rose-500/12 text-rose-600 dark:bg-rose-500/20 dark:text-rose-300',
  },
  {
    code: 'bilibili',
    label: 'B站中长',
    shortLabel: 'B站',
    cnName: 'B站',
    hint: '高信息密度 · 章节结构与深度互动',
    badgeCls: 'bg-sky-500/12 text-sky-600 dark:bg-sky-500/20 dark:text-sky-300',
  },
];

export function platformCodeToCn(code: string): string {
  const c = (code || '').toLowerCase();
  if (c === 'xiaohongshu' || c === '小红书') return '小红书';
  if (c === 'bilibili' || c === 'b站') return 'B站';
  return '抖音';
}

export function cnToPlatformCode(cn: string): PlatformCode {
  const c = (cn || '').toLowerCase();
  if (c.includes('小红书') || c === 'xiaohongshu') return 'xiaohongshu';
  if (c.includes('b站') || c.includes('bilibili')) return 'bilibili';
  return 'douyin';
}

export interface HotCommentItem {
  text: string;
  likes: number;
  author?: string;
}

export interface ColloquialAngleItem {
  type: string;
  label: string;
  hook: string;
}

export interface RichSignalItem {
  id: string;
  platform: string;
  source_board: string;
  boards?: string[];
  aggregator_channel?: string;
  raw_id: string;
  raw_title: string;
  raw_excerpt: string;
  clean_excerpt: string;
  cover_url: string;
  hot_comments: HotCommentItem[];
  summary_one_liner: string;
  low_follower_hit: boolean;
  engagement_ratio: number | null;
  category_tag: string;
  angles: ColloquialAngleItem[];
  author_id: string;
  rank: number | null;
  board_length: number | null;
  metric_name: string;
  metric_unit: string;
  metric_value: number | null;
  metric_raw_text: string;
  canonical_url: string;
  observed_at: string;
  is_example: boolean;
  is_gossip: boolean;
  cluster_id?: string | null;
}

export interface CanvasGraphSummary {
  id: string;
  project_id: string;
  account_id: string | null;
  title: string;
  platform: PlatformCode | string;
  dsh_session_id: string;
  node_count: number;
  shot_count: number;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface CanvasUpstreamRef {
  node_id: string;
  type: string;
  depth: number;
  edge_label?: string;
  label?: string;
  summary?: string;
}

export interface CanvasNode {
  id: string;
  type: 'source' | 'strategy' | 'shot' | 'note' | string;
  position: { x: number; y: number };
  data: Record<string, unknown>;
  upstream_context?: CanvasUpstreamRef[];
}

export interface CanvasEdge {
  id: string;
  source: string;
  target: string;
  label?: string;
  type?: string;
  animated?: boolean;
}

export interface CanvasGraphDetail extends CanvasGraphSummary {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  viewport?: { x: number; y: number; zoom: number };
}

export interface SelectedCanvasNode {
  id: string;
  type: 'source' | 'strategy' | 'shot' | 'note' | string;
  label: string;
  badge?: string;
  summary: string;
  upstreamContext: CanvasUpstreamRef[];
}

export interface ComplianceFinding {
  field: string;
  term: string;
  rule_term: string;
  category: string;
  severity: 'high' | 'medium' | 'low' | string;
  reason: string;
  replacements: string[];
  start: number;
  end: number;
  snippet: string;
}

export interface ComplianceNodeReport {
  node_id: string;
  node_type: string;
  node_label: string;
  findings: ComplianceFinding[];
}

export interface ComplianceReport {
  graph_id?: string;
  project_id?: string;
  platform: string;
  risk_level: 'high' | 'medium' | 'low' | 'clean' | string;
  passed: boolean;
  counts: {
    total: number;
    high: number;
    medium: number;
    low: number;
  };
  summary: string;
  nodes: ComplianceNodeReport[];
}

export interface ProjectAssetItem {
  id: string;
  project_id: string;
  account_id: string | null;
  asset_type: string;
  title: string;
  content: string;
  source_ref: string;
  visibility: string;
  usage_conditions: string;
  revoked: boolean;
  tags: string[];
  created_at: string;
  updated_at: string;
}

export interface PlatformStrategyPreset {
  code: PlatformCode;
  cnName: string;
  recommendedDuration: string;
  algorithmFocus: string[];
  formatName: string;
  pacingHint: string;
}

export const PLATFORM_STRATEGY_PRESETS: Record<PlatformCode, PlatformStrategyPreset> = {
  douyin: {
    code: 'douyin',
    cnName: '抖音',
    recommendedDuration: '45秒',
    algorithmFocus: ['前3秒留存', '完播率', '评论互动'],
    formatName: '反差实景短节奏口播',
    pacingHint: '前3秒直接抛反差或结果，每8~12秒切换视觉动作，结尾留轻互动问题。',
  },
  xiaohongshu: {
    code: 'xiaohongshu',
    cnName: '小红书',
    recommendedDuration: '60秒 / 6图卡',
    algorithmFocus: ['封面点击率', '搜索关键词', '干货收藏率'],
    formatName: '清单体干货滑卡 / 实测避坑',
    pacingHint: '标题与首屏放清搜索词+情绪痛点，中段结构化清单便于截图收藏。',
  },
  bilibili: {
    code: 'bilibili',
    cnName: 'B站',
    recommendedDuration: '3分钟',
    algorithmFocus: ['信息密度', '章节完播', '弹幕与三连'],
    formatName: '分章节实证拆解',
    pacingHint: '开篇亮出完整结论与目录预期，中段给可复现案例和数据证据，引发弹幕共鸣。',
  },
};

export const SHOT_ROLE_META: Record<
  string,
  { label: string; shortLabel: string; accentCls: string; badgeCls: string }
> = {
  hook: {
    label: '前3秒钩子',
    shortLabel: '钩子',
    accentCls: 'from-rose-500 to-orange-500',
    badgeCls: 'bg-rose-500/12 text-rose-600 dark:text-rose-300 border-rose-500/25',
  },
  setup: {
    label: '场景代入',
    shortLabel: '代入',
    accentCls: 'from-indigo-500 to-blue-500',
    badgeCls: 'bg-indigo-500/12 text-indigo-600 dark:text-indigo-300 border-indigo-500/25',
  },
  proof: {
    label: '核心实证',
    shortLabel: '实证',
    accentCls: 'from-emerald-500 to-teal-500',
    badgeCls: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-300 border-emerald-500/25',
  },
  climax: {
    label: '反转高潮',
    shortLabel: '高潮',
    accentCls: 'from-violet-500 to-fuchsia-500',
    badgeCls: 'bg-violet-500/12 text-violet-600 dark:text-violet-300 border-violet-500/25',
  },
  cta: {
    label: '结尾互动',
    shortLabel: '互动',
    accentCls: 'from-sky-500 to-cyan-500',
    badgeCls: 'bg-sky-500/12 text-sky-600 dark:text-sky-300 border-sky-500/25',
  },
};

export interface AgentSkillItem {
  name: string;
  description: string;
  when_to_use?: string;
  source?: string;
  model_invocable?: boolean;
  user_invocable?: boolean;
}

export interface AgentHealthInfo {
  status: string;
  runtime?: string;
  dsh_version?: string;
  vault?: {
    has_key?: boolean;
    model_name?: string;
    provider?: string;
    source?: string;
  };
  skills_count?: number;
  skills?: string[];
  tools_count?: number;
  tools?: string[];
  active_sessions?: number;
}

export interface CreatorMemoryEntry {
  id: string;
  fact: string;
  category?: string;
  source?: string;
  created_at?: string;
}

export interface CreatorMemoryResponse {
  project_id: string;
  account_id: string | null;
  profile: {
    account_id: string | null;
    name: string;
    platform: string;
    target_audience: string;
    camera_privacy_limits: string;
    avoid_who: string;
    value_promise: string;
  };
  memories: CreatorMemoryEntry[];
  prompt_snippet: string;
  prompt_char_count: number;
}

export interface SkillMeta {
  id: string;
  title: string;
  shortTitle: string;
  tagline: string;
  scenario: string;
  starterPrompt: string;
  accent: string;
}

export const SKILL_DISPLAY_META: Record<string, SkillMeta> = {
  'idea-clarifier': {
    id: 'idea-clarifier',
    title: '想法澄清与选题切入',
    shortTitle: '热点选题',
    tagline: '用 1~2 个大白话追问，把模糊想法快速聚焦成能拍的好角度',
    scenario: '脑子里只有半句灵感，或想把实时热点转成自己的选题时',
    starterPrompt: '我有个模糊的想法，先帮我问 1~2 个关键问题把它理清楚：',
    accent: 'from-amber-500/15 to-orange-500/10 text-amber-600 dark:text-amber-300 border-amber-500/20',
  },
  'platform-strategy': {
    id: 'platform-strategy',
    title: '平台推流与结构策略',
    shortTitle: '平台策略',
    tagline: '按抖音完播、小红书收藏、B站信息密度定制差异化节奏与封面标题',
    scenario: '同一主题想适配不同平台推流机制，或拿不准时长和结构时',
    starterPrompt: '请结合我选定的平台推流机制，帮我规划这期内容的开头钩子、节奏结构和封面方向：',
    accent: 'from-sky-500/15 to-indigo-500/10 text-sky-600 dark:text-sky-300 border-sky-500/20',
  },
  'storyboard-director': {
    id: 'storyboard-director',
    title: '分镜导演与画面编排',
    shortTitle: '分镜导演',
    tagline: '直接拆出可开拍的镜头脚本（景别、画面动作、口播与屏幕字）并同步到画布',
    scenario: '选题已经确定，想直接出逐镜脚本或精修某一镜开头时',
    starterPrompt: '帮我按分镜结构拆解可实拍的逐镜脚本（第1镜强钩子到结尾互动），并写入画布：',
    accent: 'from-violet-500/15 to-fuchsia-500/10 text-violet-600 dark:text-violet-300 border-violet-500/20',
  },
  'style-imitation': {
    id: 'style-imitation',
    title: '爆款复刻与套壳重构',
    shortTitle: '爆款复刻',
    tagline: '拆解爆款视频的时间轴骨架与叙事节奏，保留结构换成你的原创主题',
    scenario: '刷到一条很喜欢的爆款视频或对标博主，想学结构不抄内容时',
    starterPrompt: '我刷到一个很喜欢的爆款视频方向，帮我拆解它的前 3 秒钩子与叙事骨架，并换成我的主题：',
    accent: 'from-rose-500/15 to-pink-500/10 text-rose-600 dark:text-rose-300 border-rose-500/20',
  },
  'compliance-and-review': {
    id: 'compliance-and-review',
    title: '违禁词扫雷与推流复盘',
    shortTitle: '推流诊断',
    tagline: '发前排查限流极限词并给合规替换；发后按四层漏斗做大白话归因诊断',
    scenario: '开拍前怕踩平台限流词，或发完视频播放卡壳想找原因时',
    starterPrompt: '帮我检查一下这段内容有没有平台限流/违禁风险，或者帮我诊断一下近期推流卡在哪一层：',
    accent: 'from-emerald-500/15 to-teal-500/10 text-emerald-600 dark:text-emerald-300 border-emerald-500/20',
  },
};

export const TOOL_FRIENDLY_LABELS: Record<string, string> = {
  hotspots_search: '查阅多平台实时热点',
  hotspots_get_detail: '读取热点正文与热评',
  canvas_get_graph: '读取当前画布节点',
  canvas_create_storyboard: '生成分镜节点写入画布',
  canvas_update_node: '精准修改画布镜头',
  canvas_add_branch: '新增 AB 对比分支镜头',
  canvas_delete_node: '清理画布节点',
  script_compliance_check: '执行违禁词与限流扫雷',
  creator_remember_preference: '记住你的创作偏好',
  video_extract_and_analyze: '一键提文案并拆爆款骨架',
  video_references_list: '翻阅对标学习库',
  video_reference_get: '读取对标视频逐字稿与骨架',
  video_reference_add_to_canvas: '把对标骨架放入画布',
  skill: '加载专业创作技能',
};

export interface VideoMediaCapabilities {
  has_ffmpeg: boolean;
  has_ffprobe: boolean;
  has_whisper: boolean;
  whisper_backend: string;
  has_ytdlp: boolean;
  can_asr: boolean;
  can_keyframes: boolean;
  missing_items: string[];
  install_guide: Array<{ tool: string; purpose: string; command: string }>;
  summary_note: string;
}

export interface VideoTranscriptSegment {
  start_sec: number;
  end_sec: number;
  text: string;
}

export interface VideoTimelineBeat {
  time_range: string;
  stage: string;
  label: string;
  camera_rhythm: string;
  summary: string;
  key_line: string;
}

export interface VideoStyleAnalysis {
  hook_0_3s?: {
    time_range: string;
    type: string;
    original_line: string;
    summary: string;
    why_it_works: string;
  };
  tension_section?: {
    time_range: string;
    summary: string;
    emotion_arc: string;
  };
  core_twist?: {
    time_range: string;
    summary: string;
    twist_mechanism: string;
  };
  ending_cta?: {
    time_range: string;
    summary: string;
    interaction_hook: string;
  };
  timeline_beats?: VideoTimelineBeat[];
  camera_rhythm?: string;
  spoken_tone?: {
    summary: string;
    avg_sentence_chars?: number;
    pace_label?: string;
    perspective?: string;
    recommended_speed?: string;
  };
  style_tags?: string[];
  reusable_skeleton_formula?: string;
  adaptation_suggestions?: Array<{
    angle: string;
    example_title: string;
    hook_template: string;
  }>;
  analysis_mode?: string;
  analysis_note?: string;
}

export interface VideoReferenceItem {
  id: string;
  project_id: string;
  platform: string;
  url: string;
  author_name: string;
  title: string;
  cover_url: string;
  duration_sec: number | null;
  duration_text: string;
  transcript: {
    text: string;
    segments: VideoTranscriptSegment[];
    source: string;
    source_label: string;
    description: string;
    category_tag: string;
    tags: string[];
    pages: Array<{ page: number; part: string; duration?: number }>;
    hot_comments: HotCommentItem[];
    danmaku?: {
      total_count?: number;
      peak_sec?: number | null;
      peak_time?: string;
      peak_density?: number;
      opening_samples?: string[];
      peak_samples?: string[];
      ending_samples?: string[];
    };
    stats?: {
      bvid?: string;
      views?: number;
      views_text?: string;
      likes?: number;
      coins?: number;
      favorites?: number;
      replies?: number;
      follower_count?: number | null;
      engagement_ratio?: number | null;
      low_follower_hit?: boolean;
    };
    degraded_reason: string;
    warnings: string[];
    env_capabilities?: VideoMediaCapabilities;
  };
  keyframe_grid_path: string;
  keyframe_grid_url: string;
  style_analysis: VideoStyleAnalysis;
  is_saved: boolean;
  created_at: string;
  updated_at: string;
}

export interface FunnelLayerItem {
  key: 'exposure_click' | 'retention_completion' | 'emotion_interaction' | 'follow_retention' | string;
  step: number;
  name: string;
  status: 'strong' | 'ok' | 'weak' | 'missing' | string;
  metric_display: string;
  verdict: string;
}

export interface FunnelDiagnosis {
  publish_id: string;
  title: string;
  platform: string;
  window_label: string;
  has_metrics: boolean;
  computed: Record<string, unknown> | null;
  layers: FunnelLayerItem[];
  bottleneck_key: string;
  bottleneck_title: string;
  plain_reason: string;
  next_single_change: string;
  suggested_next_title: string;
  ai_prompt: string;
}

export function getPlatformBadgeStyle(platform: string): string {
  if (platform.includes('B站') || platform.toLowerCase().includes('bilibili')) {
    return 'bg-sky-500/10 text-sky-600 border-sky-500/20 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/25';
  }
  if (platform.includes('抖音') || platform.toLowerCase().includes('douyin')) {
    return 'bg-zinc-900/8 text-zinc-800 border-zinc-900/15 dark:bg-zinc-100/12 dark:text-zinc-200 dark:border-zinc-100/20';
  }
  if (platform.includes('知乎')) {
    return 'bg-blue-500/10 text-blue-600 border-blue-500/20 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/25';
  }
  if (platform.includes('小红书')) {
    return 'bg-rose-500/10 text-rose-600 border-rose-500/20 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/25';
  }
  if (platform.includes('微博')) {
    return 'bg-amber-500/12 text-amber-700 border-amber-500/25 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/25';
  }
  if (platform.includes('百度')) {
    return 'bg-indigo-500/10 text-indigo-600 border-indigo-500/20 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/25';
  }
  return 'bg-secondary text-muted-foreground border-border';
}

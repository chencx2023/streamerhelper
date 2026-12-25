import { EXAMPLE } from './v31/types';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T = unknown>(path: string, init?: RequestInit): Promise<T> {
  if (EXAMPLE) throw new ApiError(403, '示例模式不能访问业务接口');
  const headers: Record<string, string> = {
    ...(init?.headers as Record<string, string> | undefined),
  };
  if (init?.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  const resp = await fetch(path, {
    ...init,
    headers,
    cache: 'no-store',
  });
  if (!resp.ok) {
    let msg = `请求失败 (${resp.status})`;
    try {
      const data = await resp.json();
      if (typeof data?.detail === 'string') msg = data.detail;
      else if (Array.isArray(data?.detail)) msg = data.detail.map((d: { msg?: string }) => d.msg).join('；');
    } catch {
      // ignore
    }
    throw new ApiError(resp.status, msg);
  }
  const ct = resp.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    return (await resp.json()) as T;
  }
  return (await resp.text()) as unknown as T;
}

export const GOAL_LABELS: Record<string, string> = {
  reach: '触达/破圈',
  followers: '涨粉/留人',
  saves: '收藏/实用交付',
  discussion: '有效讨论',
  tool_use: '工具使用',
  conversion: '咨询或成交',
};

export const DECISION_LABELS: Record<string, { label: string; color: string; accentBar: string }> = {
  primary: {
    label: '今日首选',
    color: 'bg-primary/12 text-primary border border-primary/25',
    accentBar: 'bg-primary',
  },
  backup: {
    label: '低成本备选',
    color: 'bg-emerald-50 text-emerald-800 border border-emerald-200/80 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800/70',
    accentBar: 'bg-emerald-500',
  },
  experiment: {
    label: '今日小实验',
    color: 'bg-amber-50 text-amber-800 border border-amber-200/80 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800/70',
    accentBar: 'bg-amber-500',
  },
  defer: {
    label: '暂缓建议',
    color: 'bg-rose-50 text-rose-800 border border-rose-200/80 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-800/70',
    accentBar: 'bg-rose-500',
  },
};

export const TREND_LABELS: Record<string, { label: string; cls: string }> = {
  accelerating: { label: '加速升温', cls: 'bg-primary/12 text-primary border border-primary/25' },
  rising: { label: '持续上升', cls: 'bg-emerald-50 text-emerald-800 border border-emerald-200/80 dark:bg-emerald-950/50 dark:text-emerald-200 dark:border-emerald-800' },
  steady: { label: '榜内持平', cls: 'bg-sky-50 text-sky-800 border border-sky-200/80 dark:bg-sky-950/50 dark:text-sky-200 dark:border-sky-800' },
  evergreen: { label: '常青需求', cls: 'bg-teal-50 text-teal-800 border border-teal-200/80 dark:bg-teal-950/50 dark:text-teal-200 dark:border-teal-800' },
  cooling: { label: '热度回落', cls: 'bg-stone-100 text-stone-700 border border-stone-200 dark:bg-stone-800 dark:text-stone-300 dark:border-stone-700' },
  off_board: { label: '已出榜', cls: 'bg-stone-100 text-stone-600 border border-stone-200 dark:bg-stone-800 dark:text-stone-400 dark:border-stone-700' },
  fetch_failed: { label: '采集异常', cls: 'bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800' },
  unknown: { label: '趋势待测', cls: 'bg-secondary text-muted-foreground border border-border/80' },
};

export const LIFECYCLE_LABELS: Record<string, string> = {
  new: '新入榜',
  rising: '上升中',
  flat: '持平',
  falling: '回落',
  evergreen: '常青',
  unknown: '待观察',
};

export const ASSET_TYPE_LABELS: Record<string, string> = {
  story: '真实经历',
  artifact: '成品工具',
  table: '脱敏表格',
  prepped_recording: '复用底材',
  failure: '踩坑复盘',
  skill: '专业方法',
  audience_quote: '观众原话',
  screenshot: '过程截图',
  opinion: '核心观点',
  location: '实拍场地',
};

export const COMPETITION_LABELS: Record<string, string> = {
  low_verifiable: '低竞争（缺可验证方法）',
  medium: '中等竞争',
  high: '竞争充分',
  unknown: '未知（样本不足）',
};

export const SOURCE_TYPE_LABELS: Record<string, string> = {
  comment: '评论区原话',
  qa: '问答/搜索词',
  search: '搜索词',
  dm: '私信摘要',
  support: '客服/咨询记录',
  title_only: '仅标题',
};

export const FETCH_STATUS_LABELS: Record<string, string> = {
  ok: '成功',
  cached_duplicate: '缓存去重',
  failed: '采集失败',
  offline: '离线跳过',
  circuit_open: '熔断保护',
};

export const LLM_STEP_LABELS: Record<string, string> = {
  three_layer_kernel_extract: '三层内核拆解',
  persona_angles_generate: '差异化立意生成',
  persona_storyboard_generate: '分镜脚本生成',
  storyboard_rewrite: '局部导演改稿',
  candidate_critique: '方案反向评审',
  signal_extract: '信号事实抽取',
};

export const LLM_STATUS_LABELS: Record<string, string> = {
  ok: '调用成功',
  fallback_local: '本地规则接管',
  validation_failed: '结构校验回退',
  provider_error: '接口报错回退',
  budget_exceeded: '超出预算回退',
};

export const SEARCH_ENTITY_LABELS: Record<string, string> = {
  asset: '个人素材',
  kernel: '长期母题',
  cluster: '雷达事件簇',
  signal: '原始线索',
  question: '观众提问',
};

export function formatMatchKind(kind: string): string {
  if (!kind) return '命中';
  if (kind === 'exact' || kind === 'exact_literal') return '精准命中';
  if (kind.startsWith('synonym:')) return `同义词 · ${kind.slice(8)}`;
  return kind;
}

export function formatGenerationMode(mode: string): string {
  if (!mode || mode === 'local_rules') return '本地规则';
  if (mode === 'manual_edit') return '手动精修';
  if (mode === 'rollback') return '版本回滚';
  if (mode.startsWith('llm:')) {
    const prov = mode.slice(4);
    const map: Record<string, string> = {
      deepseek: 'DeepSeek 真模型',
      openai: 'OpenAI 真模型',
      gemini: 'Gemini 真模型',
      anthropic: 'Claude 真模型',
      openai_compatible: '兼容真模型',
    };
    return map[prov] || `真模型 (${prov})`;
  }
  return mode;
}

export function cleanExamplePrefix(text: string): string {
  return (text || '')
    .replace(/(\[教学示例\]|【教学示例】|\[示例\]|【示例】)\s*/g, '')
    .trim();
}

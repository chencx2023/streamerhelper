export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T = unknown>(path: string, init?: RequestInit): Promise<T> {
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

export const DECISION_LABELS: Record<string, { label: string; color: string }> = {
  primary: { label: '今日首选', color: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200' },
  backup: { label: '低成本备选', color: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200' },
  experiment: { label: '今日小实验', color: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200' },
  defer: { label: '暂缓建议', color: 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200' },
};

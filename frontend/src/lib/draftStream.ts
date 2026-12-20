import { ApiError, apiFetch } from '@/lib/api';

export type DraftGenerationStep = 'init' | 'loading_persona' | 'reasoning' | 'auditing' | 'polling';

export interface DraftStageMeta {
  stage?: DraftGenerationStep | string;
  engine?: string;
  provider?: string;
  modelName?: string;
}

export interface DraftStreamResult {
  draftId: string;
  generationMode?: string;
  fallbackScope?: string;
}

export interface DraftStreamOptions {
  projectId: string;
  body: Record<string, unknown>;
  initialStage?: string;
  onStage?: (message: string, meta?: DraftStageMeta) => void;
  signal?: AbortSignal;
}

function createAbortError(): Error {
  const err = new Error('已取消生成任务');
  err.name = 'AbortError';
  return err;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(createAbortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function pollDraftJobUntilDone(
  projectId: string,
  jobId: string,
  signal?: AbortSignal
): Promise<DraftStreamResult> {
  let consecutiveNetErrors = 0;
  for (let i = 0; i < 180; i++) {
    await sleep(i === 0 ? 500 : 1000, signal);
    let job: {
      status: string;
      result?: { draft_id?: string; generation_mode?: string; fallback_scope?: string };
      error_message?: string;
    };
    try {
      job = await apiFetch(`/api/projects/${projectId}/tasks/${jobId}`, { signal });
      consecutiveNetErrors = 0;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') throw err;
      if (err instanceof ApiError && err.status >= 400 && err.status < 500) throw err;
      consecutiveNetErrors += 1;
      if (consecutiveNetErrors >= 3) throw err;
      continue;
    }
    if (job.status === 'completed' && job.result?.draft_id) {
      return {
        draftId: String(job.result.draft_id),
        generationMode: job.result.generation_mode,
        fallbackScope: job.result.fallback_scope || undefined,
      };
    }
    if (job.status === 'failed' || job.status === 'cancelled') {
      throw new Error(job.error_message || '后台生成任务失败');
    }
  }
  throw new Error('等待分镜生成超时，请刷新页面查看草稿列表');
}

async function fallbackSyncGenerate(
  projectId: string,
  body: Record<string, unknown>,
  onStage?: (message: string, meta?: DraftStageMeta) => void,
  signal?: AbortSignal
): Promise<DraftStreamResult> {
  onStage?.('正在通过标准模式生成完整分镜制作包...', { stage: 'reasoning' });
  const created = await apiFetch<{
    id: string;
    payload?: { generation_meta?: { fallback_scope?: string } };
    versions?: Array<{ generation_mode?: string }>;
  }>(`/api/projects/${projectId}/studio/drafts/generate`, {
    method: 'POST',
    body: JSON.stringify(body),
    signal,
  });
  const mode = created.versions?.[0]?.generation_mode;
  const rawFallback = created.payload?.generation_meta?.fallback_scope;
  const fallbackScope =
    mode === 'local_rules' && rawFallback && rawFallback !== '无密钥本地规则接管'
      ? rawFallback
      : undefined;
  return {
    draftId: String(created.id),
    generationMode: mode,
    fallbackScope,
  };
}

/**
 * Generate a studio draft via `/studio/drafts/generate-async` + SSE stage stream,
 * with smooth fallback:
 * - Pre-job fallback (EventSource unavailable or async endpoint unsupported 404/405/501): sync `/studio/drafts/generate`.
 * - Post-job SSE disconnect fallback: polls `/tasks/{job_id}` without ever re-triggering LLM generation or double-charging.
 */
export async function generateDraftWithProgress({
  projectId,
  body,
  initialStage = '正在初始化生成任务并融合博主五维风格...',
  onStage,
  signal,
}: DraftStreamOptions): Promise<DraftStreamResult> {
  if (signal?.aborted) {
    throw createAbortError();
  }

  onStage?.(initialStage, { stage: 'init' });

  if (typeof EventSource === 'undefined') {
    return await fallbackSyncGenerate(projectId, body, onStage, signal);
  }

  let asyncJob: { job_id: string; stream_url: string };
  try {
    asyncJob = await apiFetch<{ job_id: string; stream_url: string }>(
      `/api/projects/${projectId}/studio/drafts/generate-async`,
      {
        method: 'POST',
        body: JSON.stringify(body),
        signal,
      }
    );
  } catch (err) {
    if (err instanceof ApiError && (err.status === 404 || err.status === 405 || err.status === 501)) {
      return await fallbackSyncGenerate(projectId, body, onStage, signal);
    }
    throw err;
  }

  try {
    return await new Promise<DraftStreamResult>((resolve, reject) => {
      if (signal?.aborted) {
        reject(createAbortError());
        return;
      }

      const es = new EventSource(asyncJob.stream_url);
      let settled = false;

      const onAbort = () => {
        finish(() => reject(createAbortError()));
      };

      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        es.close();
        fn();
      };

      signal?.addEventListener('abort', onAbort, { once: true });

      es.addEventListener('stage', (ev) => {
        try {
          const payload = JSON.parse((ev as MessageEvent).data);
          if (payload.message) {
            onStage?.(String(payload.message), {
              stage: payload.stage ? String(payload.stage) : undefined,
              engine: payload.engine ? String(payload.engine) : undefined,
              provider: payload.provider ? String(payload.provider) : undefined,
              modelName: payload.model_name ? String(payload.model_name) : undefined,
            });
          }
        } catch {
          // ignore malformed stage payload
        }
      });

      es.addEventListener('done', (ev) => {
        try {
          const payload = JSON.parse((ev as MessageEvent).data);
          if (payload.draft_id) {
            finish(() =>
              resolve({
                draftId: String(payload.draft_id),
                generationMode: payload.generation_mode ? String(payload.generation_mode) : undefined,
                fallbackScope: payload.fallback_scope ? String(payload.fallback_scope) : undefined,
              })
            );
            return;
          }
          finish(() => reject(new Error('SSE_DISCONNECTED')));
        } catch {
          finish(() => reject(new Error('解析生成结果失败')));
        }
      });

      es.addEventListener('cancelled', (ev) => {
        try {
          const raw = (ev as MessageEvent).data;
          const payload = raw ? JSON.parse(raw) : {};
          finish(() => reject(new Error(payload.message || '生成任务已取消')));
        } catch {
          finish(() => reject(new Error('生成任务已取消')));
        }
      });

      es.addEventListener('error', (ev) => {
        try {
          const raw = (ev as MessageEvent).data;
          if (raw) {
            const payload = JSON.parse(raw);
            finish(() => reject(new Error(payload.error || '生成任务异常')));
            return;
          }
        } catch {
          // network/stream drop -> fall through to polling existing background job
        }
        finish(() => reject(new Error('SSE_DISCONNECTED')));
      });
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'SSE_DISCONNECTED') {
      onStage?.('连接波动，正在同步后台生成结果（不重复扣费）...', { stage: 'polling' });
      return await pollDraftJobUntilDone(projectId, asyncJob.job_id, signal);
    }
    throw err;
  }
}

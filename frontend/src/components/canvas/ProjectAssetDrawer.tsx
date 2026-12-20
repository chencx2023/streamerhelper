'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Archive,
  Bookmark,
  Flame,
  GripVertical,
  ImagePlus,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { apiFetch } from '@/lib/api';
import {
  ProjectAssetItem,
  RichSignalItem,
  VideoReferenceItem,
  getPlatformBadgeStyle,
} from '@/lib/v3Types';

export interface DraggableAssetPayload {
  kind: 'source' | 'note';
  title: string;
  platform?: string;
  coverUrl?: string;
  summary?: string;
  hotComments?: string[];
  styleTags?: string[];
  url?: string;
  assetId?: string;
  signalId?: string;
  referenceId?: string;
  hookSummary?: string;
  skeletonFormula?: string;
  skeletonSummary?: string;
  cameraRhythm?: string;
  spokenTone?: string;
  transcriptPreview?: string;
}

export const ASSET_DRAG_MIME = 'application/x-kernelstudio-asset';

interface ParsedCanvasMeta {
  platform?: string;
  coverUrl?: string;
  url?: string;
  hotComments?: string[];
  styleTags?: string[];
}

function parseAssetMeta(asset: ProjectAssetItem): ParsedCanvasMeta {
  if (!asset.usage_conditions) return {};
  try {
    const parsed = JSON.parse(asset.usage_conditions);
    if (parsed && typeof parsed === 'object' && parsed.canvas_meta) {
      return parsed.canvas_meta as ParsedCanvasMeta;
    }
  } catch {
    // Plain text usage_conditions from legacy personal assets
  }
  return {};
}

async function compressImageToDataUrl(file: File, maxWidth = 640): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.onload = () => {
      const rawUrl = String(reader.result || '');
      const img = new Image();
      img.onerror = () => resolve(rawUrl);
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

interface ProjectAssetDrawerProps {
  open: boolean;
  onClose: () => void;
  projectId: string;
  accountId: string | null;
  activeCanvasSourceTitles: Set<string>;
  refreshToken: number;
  onInsertAssetToCanvas: (payload: DraggableAssetPayload) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export function ProjectAssetDrawer({
  open,
  onClose,
  projectId,
  accountId,
  activeCanvasSourceTitles,
  refreshToken,
  onInsertAssetToCanvas,
  onNotify,
}: ProjectAssetDrawerProps) {
  const [tab, setTab] = useState<'sediment' | 'benchmarks' | 'hotspots'>('sediment');
  const [assets, setAssets] = useState<ProjectAssetItem[]>([]);
  const [videoRefs, setVideoRefs] = useState<VideoReferenceItem[]>([]);
  const [hotspots, setHotspots] = useState<RichSignalItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');

  // Quick add/upload form inside Asset Library
  const [adding, setAdding] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newSummary, setNewSummary] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newPlatform, setNewPlatform] = useState('自存参考');
  const [newCoverUrl, setNewCoverUrl] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadAssets = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      const list = await apiFetch<ProjectAssetItem[]>(
        `/api/projects/${projectId}/assets?include_revoked=false`
      );
      // Prioritize canvas_reference assets first, then newest personal assets
      const sorted = [...list].sort((a, b) => {
        const aRef = a.asset_type === 'canvas_reference' ? 0 : 1;
        const bRef = b.asset_type === 'canvas_reference' ? 0 : 1;
        if (aRef !== bRef) return aRef - bRef;
        return new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime();
      });
      setAssets(sorted);
    } catch {
      setAssets([]);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  const loadVideoRefs = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      const list = await apiFetch<VideoReferenceItem[]>(
        `/api/projects/${projectId}/video-references`
      );
      setVideoRefs(list);
    } catch {
      setVideoRefs([]);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  const loadHotspots = useCallback(async () => {
    if (!projectId) return;
    setLoading(true);
    try {
      const list = await apiFetch<RichSignalItem[]>(
        `/api/projects/${projectId}/radar/signals?limit=24&balanced=true&hide_gossip=true`
      );
      setHotspots(list);
    } catch {
      setHotspots([]);
    } finally {
      setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    if (!open || !projectId) return;
    if (tab === 'sediment') {
      void loadAssets();
    } else if (tab === 'benchmarks') {
      void loadVideoRefs();
    } else {
      void loadHotspots();
    }
  }, [open, projectId, tab, refreshToken, loadAssets, loadVideoRefs, loadHotspots]);

  if (!open) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageToDataUrl(file);
      setNewCoverUrl(dataUrl);
      if (!newTitle.trim()) {
        setNewTitle(file.name.replace(/\.[^.]+$/, '').slice(0, 40));
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '图片处理失败', 'error');
    }
  };

  const handleCreateAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectId || !newTitle.trim()) return;
    setSubmitting(true);
    try {
      const metaBlob = JSON.stringify({
        canvas_meta: {
          platform: newPlatform.trim() || '自存参考',
          coverUrl: newCoverUrl,
          url: newUrl.trim(),
          hotComments: [],
          styleTags: ['自传素材'],
        },
      });
      const created = await apiFetch<ProjectAssetItem>(`/api/projects/${projectId}/assets`, {
        method: 'POST',
        body: JSON.stringify({
          account_id: accountId || null,
          asset_type: 'canvas_reference',
          title: newTitle.trim(),
          content: newSummary.trim() || newTitle.trim(),
          source_ref: (newUrl.trim() || newPlatform.trim() || '创作者上传').slice(0, 250),
          visibility: 'public_quotable',
          usage_conditions: metaBlob,
          tags: ['画布素材'],
        }),
      });
      setAssets((prev) => [created, ...prev]);
      setNewTitle('');
      setNewSummary('');
      setNewUrl('');
      setNewCoverUrl('');
      setAdding(false);
      onNotify('已存入项目资产库，可直接拖入画布', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '保存素材失败', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const qLower = query.trim().toLowerCase();
  const filteredAssets = assets.filter((a) => {
    if (!qLower) return true;
    return (
      a.title.toLowerCase().includes(qLower) ||
      a.content.toLowerCase().includes(qLower) ||
      a.tags.some((t) => t.toLowerCase().includes(qLower))
    );
  });
  const filteredVideoRefs = videoRefs.filter((v) => {
    if (!qLower) return true;
    return (
      v.title.toLowerCase().includes(qLower) ||
      v.platform.toLowerCase().includes(qLower) ||
      (v.style_analysis?.style_tags || []).some((t) => t.toLowerCase().includes(qLower))
    );
  });
  const filteredHotspots = hotspots.filter((s) => {
    if (!qLower) return true;
    return (
      s.raw_title.toLowerCase().includes(qLower) ||
      s.platform.toLowerCase().includes(qLower) ||
      s.summary_one_liner.toLowerCase().includes(qLower)
    );
  });

  const handleDragStart = (e: React.DragEvent, payload: DraggableAssetPayload) => {
    e.dataTransfer.setData(ASSET_DRAG_MIME, JSON.stringify(payload));
    e.dataTransfer.effectAllowed = 'copy';
  };

  return (
    <aside
      aria-label="项目资产库"
      data-testid="project-asset-drawer"
      className="ks-animate-in absolute left-3 top-3 bottom-3 z-30 w-[284px] rounded-2xl border border-border/85 bg-card/95 dark:bg-[#11141e]/95 backdrop-blur-xl shadow-2xl flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="px-3.5 py-2.5 border-b border-border/75 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-6 h-6 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-300 flex items-center justify-center shrink-0">
            <Archive className="w-3.5 h-3.5" />
          </span>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-foreground truncate">项目资产库</div>
            <div className="text-[10px] text-muted-foreground truncate">删掉画布节点也随时可拖回</div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="ks-btn-ghost p-1 rounded-lg"
          aria-label="收起项目资产库"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Tabs & Search */}
      <div className="p-2.5 border-b border-border/70 space-y-2 shrink-0">
        <div className="grid grid-cols-3 gap-1 p-0.5 rounded-xl bg-secondary/60 border border-border/70">
          <button
            type="button"
            onClick={() => setTab('sediment')}
            className={`py-1 rounded-lg text-[10.5px] font-medium transition-colors ${
              tab === 'sediment'
                ? 'bg-card text-primary shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            资产 ({assets.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('benchmarks')}
            data-testid="asset-drawer-tab-benchmarks"
            className={`py-1 rounded-lg text-[10.5px] font-medium transition-colors flex items-center justify-center gap-0.5 ${
              tab === 'benchmarks'
                ? 'bg-card text-primary shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Bookmark className="w-2.5 h-2.5 text-amber-500" />
            对标库
          </button>
          <button
            type="button"
            onClick={() => setTab('hotspots')}
            className={`py-1 rounded-lg text-[10.5px] font-medium transition-colors flex items-center justify-center gap-0.5 ${
              tab === 'hotspots'
                ? 'bg-card text-primary shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <Flame className="w-2.5 h-2.5 text-orange-500" />
            热点
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="relative flex-1">
            <Search className="w-3 h-3 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索素材或热点..."
              className="ks-input py-1.5 pl-7 pr-2 text-[11px]"
            />
          </div>
          {tab === 'sediment' && (
            <button
              type="button"
              onClick={() => setAdding((v) => !v)}
              className={`p-1.5 rounded-xl border text-xs transition-colors shrink-0 ${
                adding
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-secondary/50 hover:border-primary/50 text-foreground'
              }`}
              title="上传图片或存入参考素材"
              aria-label="存入新素材"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Inline Upload / Add Asset Form */}
        {adding && tab === 'sediment' && (
          <form onSubmit={handleCreateAsset} className="rounded-xl border border-primary/25 bg-primary/[0.04] p-2.5 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-medium text-primary">
              <span className="flex items-center gap-1">
                <ImagePlus className="w-3.5 h-3.5" /> 存入素材到项目库
              </span>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-card border border-border text-[10px] text-foreground hover:border-primary/50"
              >
                <Upload className="w-2.5 h-2.5" /> 传封面图
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                className="hidden"
              />
            </div>

            {newCoverUrl && (
              <div className="relative h-20 rounded-lg overflow-hidden border border-border">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={newCoverUrl} alt="预览" className="w-full h-full object-cover" />
                <button
                  type="button"
                  onClick={() => setNewCoverUrl('')}
                  className="absolute top-1 right-1 w-5 h-5 rounded-full bg-black/60 text-white flex items-center justify-center"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            )}

            <input
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="素材标题（如：封面参考 / 爆款案例）"
              className="ks-input py-1 px-2 text-[11px]"
              required
            />
            <textarea
              rows={2}
              value={newSummary}
              onChange={(e) => setNewSummary(e.target.value)}
              placeholder="核心卖点、摘录或使用说明..."
              className="ks-input py-1 px-2 text-[11px] resize-none"
            />
            <div className="grid grid-cols-2 gap-1.5">
              <input
                value={newPlatform}
                onChange={(e) => setNewPlatform(e.target.value)}
                placeholder="来源平台"
                className="ks-input py-1 px-2 text-[10.5px]"
              />
              <input
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
                placeholder="链接（可选）"
                className="ks-input py-1 px-2 text-[10.5px]"
              />
            </div>
            <div className="flex justify-end gap-1.5">
              <button
                type="button"
                onClick={() => setAdding(false)}
                className="ks-btn-ghost py-1 px-2 text-[10.5px]"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={submitting || !newTitle.trim()}
                className="ks-btn-primary py-1 px-2.5 text-[10.5px]"
              >
                {submitting ? '保存中...' : '存进资产库'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Scrollable Items */}
      <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
        {loading ? (
          <div className="py-12 flex items-center justify-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="w-4 h-4 animate-spin text-primary" /> 加载素材中...
          </div>
        ) : tab === 'sediment' ? (
          filteredAssets.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border p-4 text-center space-y-2 text-[11px] text-muted-foreground">
              <Sparkles className="w-5 h-5 mx-auto text-primary/70" />
              <p>画布上引用或上传的素材会自动沉淀在这里，即使从画布删掉也能随时拖回。</p>
            </div>
          ) : (
            filteredAssets.map((a) => {
              const meta = parseAssetMeta(a);
              const onCanvas = activeCanvasSourceTitles.has(a.title);
              const payload: DraggableAssetPayload = {
                kind: 'source',
                title: a.title,
                platform: meta.platform || (a.asset_type === 'canvas_reference' ? '画布沉淀' : '个人素材'),
                coverUrl: meta.coverUrl || '',
                summary: a.content,
                hotComments: meta.hotComments || [],
                styleTags: meta.styleTags && meta.styleTags.length > 0 ? meta.styleTags : a.tags,
                url: meta.url || (a.source_ref.startsWith('http') ? a.source_ref : ''),
                assetId: a.id,
              };

              return (
                <div
                  key={a.id}
                  draggable
                  onDragStart={(e) => handleDragStart(e, payload)}
                  data-testid={`asset-drawer-item-${a.id}`}
                  className="group rounded-xl border border-border/80 bg-secondary/35 hover:bg-secondary/70 hover:border-primary/40 p-2.5 space-y-1.5 cursor-grab active:cursor-grabbing transition-all"
                >
                  {meta.coverUrl && (
                    <div className="h-20 w-full rounded-lg overflow-hidden bg-secondary">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={meta.coverUrl}
                        alt={a.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  )}
                  <div className="flex items-start justify-between gap-1.5">
                    <div className="flex items-start gap-1 min-w-0">
                      <GripVertical className="w-3.5 h-3.5 text-muted-foreground/60 shrink-0 mt-0.5" />
                      <div className="text-xs font-medium text-foreground leading-snug line-clamp-2">
                        {a.title}
                      </div>
                    </div>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[9.5px] font-medium shrink-0 ${
                        onCanvas
                          ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                          : 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {onCanvas ? '画布中' : '可拖回'}
                    </span>
                  </div>
                  <p className="text-[11px] text-muted-foreground line-clamp-2 pl-4 leading-relaxed">
                    {a.content}
                  </p>
                  <div className="flex items-center justify-between pl-4 pt-0.5">
                    <span className="text-[10px] text-muted-foreground truncate">
                      {payload.platform}
                    </span>
                    <button
                      type="button"
                      onClick={() => onInsertAssetToCanvas(payload)}
                      className="text-[10.5px] font-medium text-primary hover:underline"
                    >
                      + {onCanvas ? '再放一份' : '拖回画布'}
                    </button>
                  </div>
                </div>
              );
            })
          )
        ) : tab === 'benchmarks' ? (
          filteredVideoRefs.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border p-4 text-center space-y-2 text-[11px] text-muted-foreground">
              <Bookmark className="w-5 h-5 mx-auto text-amber-500/80" />
              <p>对标学习库暂时为空。前往「灵感与爆款 → 爆款复刻」贴一条视频链接拆解骨架后，随时可拖入画布连线套壳重构。</p>
            </div>
          ) : (
            filteredVideoRefs.map((v) => {
              const st = v.style_analysis || {};
              const formula = st.reusable_skeleton_formula || '';
              const hookSum = st.hook_0_3s?.summary || '';
              const summaryParts = [
                formula ? `【爆款骨架】${formula}` : '',
                hookSum ? `0~3s钩子：${hookSum}` : '',
                st.core_twist?.summary ? `核心反转：${st.core_twist.summary}` : '',
              ].filter(Boolean);
              const payload: DraggableAssetPayload = {
                kind: 'source',
                title: v.title,
                platform: v.platform,
                coverUrl: v.cover_url || '',
                summary: summaryParts.join(' ｜ ') || v.transcript?.text?.slice(0, 220) || '',
                hotComments: (v.transcript?.hot_comments || []).slice(0, 3).map((c) => c.text),
                styleTags: ['爆款骨架', ...(st.style_tags || [])].slice(0, 5),
                url: v.url,
                referenceId: v.id,
                hookSummary: hookSum,
                skeletonFormula: formula,
                skeletonSummary: summaryParts.join(' ｜ '),
                cameraRhythm: st.camera_rhythm || '',
                spokenTone: st.spoken_tone?.summary || '',
                transcriptPreview: (v.transcript?.text || '').slice(0, 500),
              };
              const onCanvas = activeCanvasSourceTitles.has(v.title);

              return (
                <div
                  key={v.id}
                  draggable
                  onDragStart={(e) => handleDragStart(e, payload)}
                  data-testid={`asset-drawer-vref-${v.id}`}
                  className="group rounded-xl border border-amber-500/25 bg-amber-500/[0.04] hover:bg-amber-500/[0.09] hover:border-amber-500/50 p-2.5 space-y-1.5 cursor-grab active:cursor-grabbing transition-all"
                >
                  {v.cover_url && (
                    <div className="h-20 w-full rounded-lg overflow-hidden bg-secondary">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={v.cover_url}
                        alt={v.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-1">
                    <span className={`ks-badge border py-0 px-1.5 text-[9.5px] ${getPlatformBadgeStyle(v.platform)}`}>
                      {v.platform}
                    </span>
                    <span className="text-[9.5px] font-medium text-amber-700 dark:text-amber-300">
                      ⭐ 爆款骨架
                    </span>
                  </div>
                  <div className="text-xs font-medium text-foreground leading-snug line-clamp-2">{v.title}</div>
                  {hookSum && (
                    <p className="text-[10.5px] text-muted-foreground line-clamp-2 leading-relaxed">{hookSum}</p>
                  )}
                  <div className="flex items-center justify-between pt-0.5">
                    <span className="text-[10px] text-muted-foreground truncate">
                      {onCanvas ? '已在画布中' : '拖入连线可套壳'}
                    </span>
                    <button
                      type="button"
                      onClick={() => onInsertAssetToCanvas(payload)}
                      className="text-[10.5px] font-medium text-primary hover:underline"
                    >
                      + 拖入画布
                    </button>
                  </div>
                </div>
              );
            })
          )
        ) : filteredHotspots.length === 0 ? (
          <div className="py-10 text-center text-xs text-muted-foreground">暂无可用实时热点</div>
        ) : (
          filteredHotspots.map((sig) => {
            const payload: DraggableAssetPayload = {
              kind: 'source',
              title: sig.raw_title,
              platform: sig.platform,
              coverUrl: sig.cover_url || '',
              summary: sig.summary_one_liner || sig.clean_excerpt,
              hotComments: (sig.hot_comments || []).slice(0, 3).map((c) => c.text),
              styleTags: [sig.category_tag, sig.low_follower_hit ? '低粉爆款' : ''].filter(Boolean),
              url: sig.canonical_url,
              signalId: sig.id,
            };

            return (
              <div
                key={sig.id}
                draggable
                onDragStart={(e) => handleDragStart(e, payload)}
                className="group rounded-xl border border-border/80 bg-secondary/35 hover:bg-secondary/70 hover:border-primary/40 p-2.5 space-y-1.5 cursor-grab active:cursor-grabbing transition-all"
              >
                {sig.cover_url && (
                  <div className="h-20 w-full rounded-lg overflow-hidden bg-secondary">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={sig.cover_url}
                      alt={sig.raw_title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}
                <div className="flex items-center justify-between gap-1">
                  <span className={`ks-badge border py-0 px-1.5 text-[9.5px] ${getPlatformBadgeStyle(sig.platform)}`}>
                    {sig.platform}
                  </span>
                  {sig.low_follower_hit && (
                    <span className="text-[9.5px] font-semibold text-orange-600 dark:text-orange-300">
                      低粉爆款
                    </span>
                  )}
                </div>
                <div className="text-xs font-medium text-foreground leading-snug line-clamp-2">
                  {sig.raw_title}
                </div>
                <div className="flex items-center justify-between pt-0.5">
                  <span className="text-[10px] text-muted-foreground truncate">
                    {sig.hot_comments?.length ? `${sig.hot_comments.length} 条热评` : '拖拽到画布'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onInsertAssetToCanvas(payload)}
                    className="text-[10.5px] font-medium text-primary hover:underline"
                  >
                    + 放入画布
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}

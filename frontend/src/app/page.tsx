'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Activity,
  ArrowRight,
  ArrowUp,
  AtSign,
  ChevronDown,
  Clapperboard,
  CopyCheck,
  Flame,
  Link2,
  Loader2,
  MessageCircle,
  Palette,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { useWorkspace } from '@/components/WorkspaceContext';
import { EXAMPLE } from '@/lib/v31/types';
import { ExampleHome } from '@/components/v31/Home';
import { AttachedRef, useCopilot } from '@/components/CopilotContext';
import { HotspotDetailModal } from '@/components/v3/HotspotDetailModal';
import { OnboardingAction, OnboardingModal } from '@/components/v3/OnboardingModal';
import { apiFetch } from '@/lib/api';
import {
  PLATFORM_OPTIONS,
  RichSignalItem,
  SKILL_DISPLAY_META,
  VideoReferenceItem,
  getPlatformBadgeStyle,
} from '@/lib/v3Types';

const HOTSPOT_PLATFORMS = ['全部', 'B站', '抖音', '知乎', '微博', '百度'];

function GalleryCoverCard({
  item,
  onSelect,
  onCite,
}: {
  item: RichSignalItem;
  onSelect: (sig: RichSignalItem) => void;
  onCite: (sig: RichSignalItem) => void;
}) {
  const [imgErr, setImgErr] = useState(false);
  const showCover = Boolean(item.cover_url && !imgErr);
  const topComment = item.hot_comments?.[0]?.text || '';
  const engPct =
    item.engagement_ratio !== null && item.engagement_ratio !== undefined
      ? `${(item.engagement_ratio * 100).toFixed(1)}%`
      : '';

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onSelect(item)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(item);
        }
      }}
      className="group w-[272px] sm:w-[288px] shrink-0 ks-card-interactive overflow-hidden flex flex-col cursor-pointer"
    >
      {/* 16:10 Cover */}
      <div className="relative h-36 w-full bg-gradient-to-br from-primary/15 via-indigo-500/10 to-secondary overflow-hidden">
        {showCover ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.cover_url}
            alt={item.raw_title}
            referrerPolicy="no-referrer"
            onError={() => setImgErr(true)}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="w-full h-full p-4 flex flex-col justify-end bg-gradient-to-br from-primary/14 via-violet-500/10 to-sky-500/10">
            <span className="text-[11px] font-medium text-primary/80 mb-1">{item.category_tag || item.platform}</span>
            <p className="text-xs font-medium text-foreground/85 line-clamp-2 leading-relaxed">
              {item.summary_one_liner}
            </p>
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-black/15 pointer-events-none" />
        <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-black/55 text-white backdrop-blur-md">
            {item.platform}
          </span>
          {item.low_follower_hit && (
            <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-gradient-to-r from-orange-500 to-rose-500 text-white shadow-sm">
              <Flame className="w-2.5 h-2.5" /> 低粉爆款
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onCite(item);
          }}
          className="absolute top-2.5 right-2.5 opacity-0 group-hover:opacity-100 px-2 py-1 rounded-lg bg-black/60 hover:bg-primary text-white text-[10px] font-medium backdrop-blur-md transition-all flex items-center gap-0.5"
          title="@ 引用到对话框"
        >
          <AtSign className="w-3 h-3" /> 引用
        </button>
        {(item.metric_raw_text || engPct) && (
          <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between text-[10px] text-white/95 font-medium">
            <span className="truncate">{item.metric_raw_text}</span>
            {engPct && <span className="shrink-0 bg-black/45 px-1.5 py-0.5 rounded">互动 {engPct}</span>}
          </div>
        )}
      </div>

      {/* Card Body */}
      <div className="p-3.5 flex-1 flex flex-col justify-between gap-2.5">
        <div className="space-y-1.5">
          <h3 className="text-[13px] font-semibold text-foreground line-clamp-2 leading-snug group-hover:text-primary transition-colors">
            {item.raw_title}
          </h3>
          <p className="text-[11px] text-muted-foreground line-clamp-2 leading-relaxed">
            {item.summary_one_liner}
          </p>
        </div>
        {topComment && (
          <div className="rounded-lg bg-secondary/55 px-2.5 py-1.5 text-[11px] text-muted-foreground flex items-start gap-1.5">
            <MessageCircle className="w-3 h-3 text-primary/75 shrink-0 mt-0.5" />
            <span className="line-clamp-1">{topComment}</span>
          </div>
        )}
      </div>
    </div>
  );
}

export default function HomePage() {
  return EXAMPLE ? <ExampleHome /> : <ConnectedHome />;
}

function ConnectedHome() {
  const router = useRouter();
  const {
    activeProjectId,
    activeAccount,
    activePlatform,
    setActivePlatform,
    creatorMemory,
    setProfileDrawerOpen,
    toast,
  } = useWorkspace();
  const {
    sendMessage,
    streaming,
    activeSkill,
    setActiveSkill,
    attachedRefs,
    addRef,
    removeRef,
    citeHotspotToChat,
    startCanvasFromHotspot,
  } = useCopilot();

  // Prompt-First Composer state
  const [promptText, setPromptText] = useState('');
  const [canvasMode, setCanvasMode] = useState(false);
  const [openPopover, setOpenPopover] = useState<'plus' | 'at' | 'skill' | 'pref' | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [noteInput, setNoteInput] = useState('');
  const [ingestingUrl, setIngestingUrl] = useState(false);
  const [atQuery, setAtQuery] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const hotspotsSectionRef = useRef<HTMLElement | null>(null);

  // Hotspots state
  const [hotspotPlatform, setHotspotPlatform] = useState('全部');
  const [lowFollowerOnly, setLowFollowerOnly] = useState(false);
  const [signals, setSignals] = useState<RichSignalItem[]>([]);
  const [gallerySignals, setGallerySignals] = useState<RichSignalItem[]>([]);
  const [videoRefs, setVideoRefs] = useState<VideoReferenceItem[]>([]);
  const [loadingSignals, setLoadingSignals] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [pageIdx, setPageIdx] = useState(0);
  const [selectedSignal, setSelectedSignal] = useState<RichSignalItem | null>(null);

  // First-visit 4-card onboarding
  const [showOnboarding, setShowOnboarding] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const done = window.localStorage.getItem('ks_v3_onboarding_done');
      if (!done) {
        setShowOnboarding(true);
      }
    }
  }, []);

  const dismissOnboarding = () => {
    setShowOnboarding(false);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('ks_v3_onboarding_done', '1');
    }
  };

  const loadHotspots = useCallback(async () => {
    if (!activeProjectId) return;
    setLoadingSignals(true);
    try {
      const qs = new URLSearchParams({
        limit: '48',
        hide_gossip: 'true',
        balanced: hotspotPlatform === '全部' ? 'true' : 'false',
      });
      if (hotspotPlatform !== '全部') qs.set('platform', hotspotPlatform);
      if (lowFollowerOnly) qs.set('low_follower_only', 'true');

      const [feed, gallery, vrefs] = await Promise.all([
        apiFetch<RichSignalItem[]>(`/api/projects/${activeProjectId}/radar/signals?${qs.toString()}`),
        apiFetch<RichSignalItem[]>(
          `/api/projects/${activeProjectId}/radar/signals?limit=24&hide_gossip=true&balanced=true`
        ),
        apiFetch<VideoReferenceItem[]>(`/api/projects/${activeProjectId}/video-references?limit=6`).catch(() => []),
      ]);
      setSignals(feed);
      setVideoRefs(vrefs);
      setPageIdx(0);
      // Gallery prioritizes items with real cover images, hot comments, or low-follower breakout tags
      const sortedGallery = [...gallery].sort((a, b) => {
        const sa = (a.cover_url ? 4 : 0) + (a.low_follower_hit ? 3 : 0) + (a.hot_comments.length > 0 ? 2 : 0);
        const sb = (b.cover_url ? 4 : 0) + (b.low_follower_hit ? 3 : 0) + (b.hot_comments.length > 0 ? 2 : 0);
        return sb - sa;
      });
      setGallerySignals(sortedGallery.slice(0, 12));
    } catch {
      setSignals([]);
    } finally {
      setLoadingSignals(false);
    }
  }, [activeProjectId, hotspotPlatform, lowFollowerOnly]);

  useEffect(() => {
    void loadHotspots();
  }, [loadHotspots]);

  const handleRefreshHotspots = async () => {
    if (!activeProjectId || scanning) return;
    setScanning(true);
    toast('正在抓取 B站、抖音、知乎、微博与百度最新热点及高赞热评...', 'info');
    try {
      const job = await apiFetch<{ job_id: string }>(`/api/projects/${activeProjectId}/radar/scan`, {
        method: 'POST',
        body: JSON.stringify({ force_refresh: true }),
      });
      // Poll job completion cleanly up to 35s
      for (let i = 0; i < 35; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        const st = await apiFetch<{ status: string }>(`/api/projects/${activeProjectId}/tasks/${job.job_id}`);
        if (st.status === 'completed' || st.status === 'failed' || st.status === 'cancelled') {
          break;
        }
      }
      await loadHotspots();
      toast('热点已更新，点击任意条目即可查看真实正文与网友热评', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '刷新热点失败', 'error');
    } finally {
      setScanning(false);
    }
  };

  const handleAttachUrl = async () => {
    const raw = urlInput.trim();
    if (!raw || !activeProjectId) return;
    setIngestingUrl(true);
    try {
      const res = await apiFetch<{ title?: string; excerpt?: string; final_url?: string }>(
        `/api/projects/${activeProjectId}/radar/ingest/url`,
        {
          method: 'POST',
          body: JSON.stringify({ url: raw, platform: '公开网页' }),
        }
      );
      addRef({
        id: `url_${Date.now()}`,
        kind: 'url',
        title: res.title || raw,
        summary: res.excerpt || '',
        url: res.final_url || raw,
      });
      setUrlInput('');
      setOpenPopover(null);
      toast('链接已解析并引用进对话框', 'success');
    } catch {
      // Fallback: still attach raw URL so AI can reference it
      addRef({
        id: `url_${Date.now()}`,
        kind: 'url',
        title: raw.slice(0, 48),
        url: raw,
      });
      setUrlInput('');
      setOpenPopover(null);
      toast('已将链接附入对话，发送后由助手结合处理', 'info');
    } finally {
      setIngestingUrl(false);
    }
  };

  const handleAttachNote = () => {
    const raw = noteInput.trim();
    if (!raw) return;
    addRef({
      id: `note_${Date.now()}`,
      kind: 'note',
      title: raw.slice(0, 30) + (raw.length > 30 ? '…' : ''),
      summary: raw,
    });
    setNoteInput('');
    setOpenPopover(null);
  };

  const handleCiteIntoComposer = (sig: RichSignalItem) => {
    const ref: AttachedRef = {
      id: `hotspot_${sig.id}`,
      kind: 'hotspot',
      signalId: sig.id,
      title: sig.raw_title,
      platform: sig.platform,
      summary: sig.summary_one_liner || sig.clean_excerpt,
      url: sig.canonical_url,
      coverUrl: sig.cover_url,
      hotComments: (sig.hot_comments || []).slice(0, 3).map((c) => c.text),
    };
    addRef(ref);
    setOpenPopover(null);
    textareaRef.current?.focus();
    toast(`已 @ 引用「${sig.raw_title.slice(0, 18)}…」`, 'info');
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const text = promptText.trim();
    if (!text && attachedRefs.length === 0) return;
    const finalPrompt =
      text || `请结合我引用的「${attachedRefs[0]?.title || '热点'}」，给我 2~3 个适合当前平台的切入角度。`;
    setPromptText('');
    setOpenPopover(null);
    await sendMessage(finalPrompt, {
      platform: activePlatform,
      skill: activeSkill || undefined,
      openCanvas: canvasMode,
    });
  };

  const handleOnboardingPick = (action: OnboardingAction) => {
    dismissOnboarding();
    if (action === 'idea') {
      setActiveSkill('idea-clarifier');
      textareaRef.current?.focus();
    } else if (action === 'hotspot') {
      hotspotsSectionRef.current?.scrollIntoView({ behavior: 'smooth' });
    } else if (action === 'imitate') {
      setActiveSkill('style-imitation');
      setOpenPopover('plus');
      textareaRef.current?.focus();
    } else if (action === 'canvas') {
      setCanvasMode(true);
      router.push('/canvas');
    }
  };

  const handleQuickAction = (key: 'canvas' | 'imitate' | 'hotspot' | 'storyboard' | 'diagnose') => {
    if (key === 'canvas') {
      router.push('/canvas');
      return;
    }
    if (key === 'imitate') {
      router.push('/discover?tab=imitate');
      return;
    }
    if (key === 'hotspot') {
      setActiveSkill('idea-clarifier');
      hotspotsSectionRef.current?.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    if (key === 'storyboard') {
      setActiveSkill('storyboard-director');
      setCanvasMode(true);
      setPromptText('帮我把下面这个想法直接拆成可开拍的 4~5 镜分镜脚本并写入画布：');
      textareaRef.current?.focus();
      return;
    }
    if (key === 'diagnose') {
      setActiveSkill('compliance-and-review');
      setPromptText('帮我诊断一下近期视频播放卡住的原因，或者先扫一遍这段口播有没有限流风险词：');
      textareaRef.current?.focus();
    }
  };

  // Filtered hotspots for @ mention popover
  const mentionCandidates = useMemo(() => {
    const pool = gallerySignals.length > 0 ? gallerySignals : signals;
    const kw = atQuery.trim().toLowerCase();
    if (!kw) return pool.slice(0, 8);
    return pool
      .filter(
        (s) =>
          s.raw_title.toLowerCase().includes(kw) ||
          s.platform.toLowerCase().includes(kw) ||
          s.summary_one_liner.toLowerCase().includes(kw)
      )
      .slice(0, 8);
  }, [gallerySignals, signals, atQuery]);

  // 3x2 paginated items (6 per page)
  const pageCount = Math.max(1, Math.ceil(signals.length / 6));
  const visibleSix = signals.slice(pageIdx * 6, pageIdx * 6 + 6);
  const activeSkillMeta = activeSkill ? SKILL_DISPLAY_META[activeSkill] : null;
  const memories = creatorMemory?.memories || [];

  return (
    <div className="space-y-9 pb-12">
      {/* HERO: Prompt-First Spacious Composer (小云雀风) */}
      <section className="pt-4 sm:pt-8 max-w-[820px] mx-auto space-y-5">
        <div className="text-center space-y-2.5">
          <h1 className="text-2xl sm:text-[30px] font-semibold tracking-tight text-foreground">
            把脑子里的模糊想法，聊成能拍的爆款
          </h1>
          {/* Platform Agent Mode Pills */}
          <div className="inline-flex items-center gap-1 p-1 rounded-full border border-border/80 bg-card/80 backdrop-blur-sm shadow-sm">
            {PLATFORM_OPTIONS.map((p) => {
              const active = activePlatform === p.code;
              return (
                <button
                  key={p.code}
                  type="button"
                  onClick={() => setActivePlatform(p.code)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-all duration-150 ${
                    active
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Giant Breathable Composer Box */}
        <form onSubmit={handleSend} className="ks-composer-shell p-4 sm:p-5 relative">
          {/* Attached Refs Row */}
          {attachedRefs.length > 0 && (
            <div className="flex flex-wrap gap-1.5 mb-2.5">
              {attachedRefs.map((r) => (
                <span
                  key={r.id}
                  className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-xl bg-primary/10 text-primary border border-primary/20 text-xs max-w-full"
                >
                  <span className="font-semibold shrink-0">{r.kind === 'hotspot' ? '@' : '+'}</span>
                  {r.platform && <span className="text-[10px] opacity-80 shrink-0">{r.platform}</span>}
                  <span className="truncate max-w-[240px]">{r.title}</span>
                  <button
                    type="button"
                    onClick={() => removeRef(r.id)}
                    className="p-0.5 rounded-md hover:bg-primary/15"
                    aria-label="移除引用"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <textarea
            ref={textareaRef}
            rows={3}
            value={promptText}
            onChange={(e) => setPromptText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSend();
              }
            }}
            placeholder="开始创作前，先和助手把需求聊清楚"
            className="w-full bg-transparent text-[15px] leading-relaxed text-foreground placeholder:text-muted-foreground/70 focus:outline-none resize-none min-h-[82px]"
          />

          {/* Bottom Composer Toolbar */}
          <div className="mt-3 pt-2.5 border-t border-border/60 flex flex-wrap items-center justify-between gap-2 relative">
            {/* Left capsules: +  @  技能v  创作偏好v */}
            <div className="flex flex-wrap items-center gap-1.5">
              {/* + Attach link / material */}
              <button
                type="button"
                onClick={() => setOpenPopover(openPopover === 'plus' ? null : 'plus')}
                className={`inline-flex items-center justify-center w-8 h-8 rounded-full border text-xs transition-colors ${
                  openPopover === 'plus'
                    ? 'bg-primary/12 text-primary border-primary/35'
                    : 'border-border/80 bg-secondary/45 text-muted-foreground hover:text-foreground hover:bg-secondary'
                }`}
                title="贴链接或素材"
                aria-label="贴链接或素材"
              >
                <Plus className="w-4 h-4" />
              </button>

              {/* @ Cite hotspot or reference */}
              <button
                type="button"
                onClick={() => setOpenPopover(openPopover === 'at' ? null : 'at')}
                className={`inline-flex items-center gap-1 px-2.5 h-8 rounded-full border text-xs transition-colors ${
                  openPopover === 'at'
                    ? 'bg-primary/12 text-primary border-primary/35 font-medium'
                    : 'border-border/80 bg-secondary/45 text-muted-foreground hover:text-foreground hover:bg-secondary'
                }`}
                title="引用一条热点或对标视频"
              >
                <AtSign className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">引用热点</span>
              </button>

              {/* 技能 v */}
              <button
                type="button"
                onClick={() => setOpenPopover(openPopover === 'skill' ? null : 'skill')}
                className={`inline-flex items-center gap-1 px-2.5 h-8 rounded-full border text-xs transition-colors ${
                  activeSkillMeta || openPopover === 'skill'
                    ? 'bg-primary/12 text-primary border-primary/35 font-medium'
                    : 'border-border/80 bg-secondary/45 text-muted-foreground hover:text-foreground hover:bg-secondary'
                }`}
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>{activeSkillMeta ? activeSkillMeta.shortTitle : '技能'}</span>
                <ChevronDown className="w-3 h-3 opacity-75" />
              </button>

              {/* 创作偏好 v */}
              <button
                type="button"
                onClick={() => setOpenPopover(openPopover === 'pref' ? null : 'pref')}
                className={`inline-flex items-center gap-1 px-2.5 h-8 rounded-full border text-xs transition-colors ${
                  openPopover === 'pref'
                    ? 'bg-primary/12 text-primary border-primary/35 font-medium'
                    : 'border-border/80 bg-secondary/45 text-muted-foreground hover:text-foreground hover:bg-secondary'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>创作偏好</span>
                {memories.length > 0 && (
                  <span className="text-[10px] px-1.5 rounded-full bg-primary/15 text-primary font-semibold">
                    {memories.length}
                  </span>
                )}
                <ChevronDown className="w-3 h-3 opacity-75" />
              </button>
            </div>

            {/* Right controls: [○ 画布] toggle + Send */}
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                role="switch"
                aria-checked={canvasMode}
                onClick={() => setCanvasMode((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-3 h-8 rounded-full border text-xs font-medium transition-all ${
                  canvasMode
                    ? 'bg-primary/12 text-primary border-primary/40'
                    : 'border-border/80 bg-secondary/45 text-muted-foreground hover:text-foreground'
                }`}
                title="开启后发送直接进入自由画布与 AI 副驾驶协同创作"
              >
                <span
                  className={`w-3.5 h-3.5 rounded-full border-2 flex items-center justify-center transition-colors ${
                    canvasMode ? 'border-primary bg-primary' : 'border-muted-foreground/50'
                  }`}
                >
                  {canvasMode && <span className="w-1.5 h-1.5 rounded-full bg-white" />}
                </span>
                <span>画布</span>
              </button>

              <button
                type="submit"
                disabled={!activeProjectId || streaming || (!promptText.trim() && attachedRefs.length === 0)}
                className="w-9 h-9 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-md hover:brightness-105 disabled:opacity-35 transition-all"
                aria-label="发送给 AI 助手"
                title="发送 (Enter)"
              >
                {streaming ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowUp className="w-4 h-4" />}
              </button>
            </div>

            {/* Popover: + Paste link / material */}
            {openPopover === 'plus' && (
              <div className="ks-animate-in absolute left-0 top-11 z-40 w-80 sm:w-96 rounded-2xl border border-border bg-card shadow-2xl p-3.5 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-foreground flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-primary" /> 贴入参考链接或素材片段
                  </span>
                  <button type="button" onClick={() => setOpenPopover(null)} className="text-muted-foreground hover:text-foreground">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex gap-1.5">
                  <input
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder="粘贴 B站/抖音/小红书或文章链接..."
                    className="ks-input py-1.5 text-xs flex-1"
                  />
                  <button
                    type="button"
                    disabled={ingestingUrl || !urlInput.trim()}
                    onClick={() => void handleAttachUrl()}
                    className="ks-btn-primary py-1.5 px-3 text-xs shrink-0"
                  >
                    {ingestingUrl ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : '引用'}
                  </button>
                </div>
                {urlInput.trim() && /bilibili|b23\.tv|douyin|xiaohongshu|xhslink|BV[0-9A-Za-z]{10}/i.test(urlInput) && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = urlInput.trim();
                      setOpenPopover(null);
                      router.push(`/discover?tab=imitate&url=${encodeURIComponent(target)}`);
                    }}
                    className="w-full py-1.5 px-3 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-300 border border-rose-500/25 hover:bg-rose-500/15 text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <CopyCheck className="w-3.5 h-3.5" /> 去爆款复刻页一键提文案 & 拆骨架 →
                  </button>
                )}
                <div className="pt-2 border-t border-border/70 space-y-1.5">
                  <textarea
                    rows={2}
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    placeholder="或随手贴一段口播草稿 / 评论区原话..."
                    className="ks-input py-1.5 text-xs resize-none"
                  />
                  <button
                    type="button"
                    disabled={!noteInput.trim()}
                    onClick={handleAttachNote}
                    className="ks-btn-secondary w-full py-1.5 text-xs"
                  >
                    附入对话框
                  </button>
                </div>
              </div>
            )}

            {/* Popover: @ Cite Hotspot */}
            {openPopover === 'at' && (
              <div className="ks-animate-in absolute left-0 top-11 z-40 w-80 sm:w-[400px] rounded-2xl border border-border bg-card shadow-2xl p-3 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <input
                    value={atQuery}
                    onChange={(e) => setAtQuery(e.target.value)}
                    placeholder="搜索热点标题或平台（如 B站 / 抖音）..."
                    className="ks-input py-1.5 text-xs flex-1"
                    autoFocus
                  />
                  <button type="button" onClick={() => setOpenPopover(null)} className="text-muted-foreground hover:text-foreground p-1">
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="max-h-60 overflow-y-auto space-y-1">
                  {mentionCandidates.length === 0 ? (
                    <div className="py-5 text-center text-muted-foreground">暂无匹配热点，可先点下方「刷新热点」</div>
                  ) : (
                    mentionCandidates.map((sig) => (
                      <button
                        key={sig.id}
                        type="button"
                        onClick={() => handleCiteIntoComposer(sig)}
                        className="w-full text-left px-2.5 py-2 rounded-xl hover:bg-secondary/75 transition-colors flex items-start justify-between gap-2"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="font-medium text-foreground truncate">{sig.raw_title}</div>
                          <div className="text-[10px] text-muted-foreground truncate">{sig.summary_one_liner}</div>
                        </div>
                        <span className={`ks-badge border py-0 text-[10px] shrink-0 ${getPlatformBadgeStyle(sig.platform)}`}>
                          {sig.platform}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* Popover: 技能 v */}
            {openPopover === 'skill' && (
              <div className="ks-animate-in absolute left-14 top-11 z-40 w-72 rounded-2xl border border-border bg-card shadow-2xl p-2 space-y-1 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setActiveSkill('');
                    setOpenPopover(null);
                  }}
                  className={`w-full text-left px-3 py-2 rounded-xl transition-colors ${
                    !activeSkill ? 'bg-primary/10 text-primary font-medium' : 'hover:bg-secondary/70'
                  }`}
                >
                  <div>智能自动匹配（推荐）</div>
                  <div className="text-[10px] text-muted-foreground font-normal">根据你聊的内容自动调度合适技能</div>
                </button>
                {Object.values(SKILL_DISPLAY_META).map((sk) => (
                  <button
                    key={sk.id}
                    type="button"
                    onClick={() => {
                      setActiveSkill(sk.id);
                      setOpenPopover(null);
                    }}
                    className={`w-full text-left px-3 py-2 rounded-xl transition-colors ${
                      activeSkill === sk.id ? 'bg-primary/10 text-primary font-medium' : 'hover:bg-secondary/70'
                    }`}
                  >
                    <div>{sk.title}</div>
                    <div className="text-[10px] text-muted-foreground font-normal line-clamp-1">{sk.tagline}</div>
                  </button>
                ))}
              </div>
            )}

            {/* Popover: 创作偏好 v */}
            {openPopover === 'pref' && (
              <div className="ks-animate-in absolute left-28 top-11 z-40 w-80 rounded-2xl border border-border bg-card shadow-2xl p-3.5 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-foreground">当前创作偏好</span>
                  <button
                    type="button"
                    onClick={() => {
                      setOpenPopover(null);
                      setProfileDrawerOpen(true);
                    }}
                    className="text-primary font-medium hover:underline text-[11px]"
                  >
                    编辑轻档案 →
                  </button>
                </div>
                <div className="rounded-xl bg-secondary/45 p-2.5 space-y-1 text-[11px]">
                  <div>
                    <span className="text-muted-foreground">博主定位：</span>
                    <span className="text-foreground font-medium">{activeAccount?.name || '未设置'}</span>
                  </div>
                  <div>
                    <span className="text-muted-foreground">拍摄方式：</span>
                    <span className="text-foreground">{activeAccount?.camera_privacy_limits || '可出镜'}</span>
                  </div>
                  {activeAccount?.avoid_who && (
                    <div>
                      <span className="text-muted-foreground">风格禁忌：</span>
                      <span className="text-foreground">{activeAccount.avoid_who}</span>
                    </div>
                  )}
                </div>
                <div className="space-y-1.5">
                  <div className="text-[11px] text-muted-foreground">AI 记住的习惯（{memories.length}）</div>
                  {memories.length === 0 ? (
                    <div className="text-[11px] text-muted-foreground/80">
                      聊天中随口说你的偏好（如“不露脸”“语速快”），AI 会自动记住。
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {memories.slice(0, 6).map((m) => (
                        <span key={m.id} className="px-2 py-0.5 rounded-lg bg-primary/10 text-primary text-[11px]">
                          {m.fact}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </form>

        {/* 5 Refined Rounded-Icon Quick Entries */}
        <div className="grid grid-cols-5 gap-2 sm:gap-3 pt-1">
          {[
            {
              key: 'canvas' as const,
              label: '打开画布',
              icon: Palette,
              tint: 'bg-violet-500/12 text-violet-600 dark:text-violet-300',
            },
            {
              key: 'imitate' as const,
              label: '爆款复刻',
              icon: CopyCheck,
              tint: 'bg-rose-500/12 text-rose-600 dark:text-rose-300',
            },
            {
              key: 'hotspot' as const,
              label: '热点选题',
              icon: Flame,
              tint: 'bg-amber-500/12 text-amber-600 dark:text-amber-300',
            },
            {
              key: 'storyboard' as const,
              label: '分镜导演',
              icon: Clapperboard,
              tint: 'bg-sky-500/12 text-sky-600 dark:text-sky-300',
            },
            {
              key: 'diagnose' as const,
              label: '推流诊断',
              icon: Activity,
              tint: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-300',
            },
          ].map((entry) => {
            const Icon = entry.icon;
            return (
              <button
                key={entry.key}
                type="button"
                onClick={() => handleQuickAction(entry.key)}
                className="group flex flex-col items-center gap-2 py-2.5 px-1.5 rounded-2xl hover:bg-card/85 hover:shadow-sm border border-transparent hover:border-border/80 transition-all"
              >
                <span
                  className={`w-11 h-11 rounded-2xl ${entry.tint} flex items-center justify-center transition-transform duration-200 group-hover:scale-105`}
                >
                  <Icon className="w-5 h-5" />
                </span>
                <span className="text-xs font-medium text-foreground/90 whitespace-nowrap">{entry.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* SECTION 2: 创作热点 (度加 AI 3×2 极简排号条) */}
      <section ref={hotspotsSectionRef} className="space-y-3.5 max-w-[960px] mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[15px] font-semibold text-foreground flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-primary" /> 创作热点
            </h2>
            <div className="flex flex-wrap items-center gap-1">
              {HOTSPOT_PLATFORMS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setHotspotPlatform(p)}
                  className={`px-2.5 py-1 rounded-full text-xs transition-colors ${
                    hotspotPlatform === p
                      ? 'bg-foreground text-background font-medium'
                      : 'text-muted-foreground hover:text-foreground hover:bg-secondary/80'
                  }`}
                >
                  {p}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setLowFollowerOnly((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs border transition-all ${
                  lowFollowerOnly
                    ? 'bg-gradient-to-r from-orange-500 to-rose-500 text-white border-transparent font-medium shadow-sm'
                    : 'border-border/80 bg-card/70 text-muted-foreground hover:text-foreground'
                }`}
              >
                <Flame className="w-3 h-3" /> 素人/低粉爆款
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {pageCount > 1 && (
              <button
                type="button"
                onClick={() => setPageIdx((prev) => (prev + 1) % pageCount)}
                className="ks-btn-ghost py-1 px-2.5 text-xs rounded-full"
              >
                换一批
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleRefreshHotspots()}
              disabled={scanning}
              className="ks-btn-secondary py-1.5 px-3 text-xs rounded-full"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
              {scanning ? '抓取中...' : '刷新热点'}
            </button>
            <Link
              href="/discover"
              className="inline-flex items-center gap-0.5 text-xs font-medium text-primary hover:underline pl-1"
            >
              全部 <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>

        {/* 3x2 Numbered Minimalist Strip */}
        <div className="ks-card p-2 sm:p-3">
          {loadingSignals ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2 p-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="h-12 rounded-xl bg-secondary/55 animate-pulse" />
              ))}
            </div>
          ) : visibleSix.length === 0 ? (
            <div className="py-10 text-center space-y-2.5">
              <p className="text-xs text-muted-foreground">当前筛选下暂无热点条目</p>
              <button
                type="button"
                onClick={() => void handleRefreshHotspots()}
                disabled={scanning}
                className="ks-btn-primary text-xs py-2 px-4 rounded-full"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
                立即抓取全网实时热点
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-1">
              {visibleSix.map((sig, i) => {
                const displayRank = pageIdx * 6 + i + 1;
                const rankColor =
                  displayRank === 1
                    ? 'text-rose-500 font-bold'
                    : displayRank === 2
                    ? 'text-orange-500 font-bold'
                    : displayRank === 3
                    ? 'text-amber-500 font-bold'
                    : 'text-muted-foreground/75 font-semibold';

                return (
                  <button
                    key={sig.id}
                    type="button"
                    onClick={() => setSelectedSignal(sig)}
                    className="group flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-xl hover:bg-secondary/65 transition-colors text-left"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className={`w-5 text-center text-sm tabular-nums shrink-0 ${rankColor}`}>
                        {displayRank}
                      </span>
                      <span className="text-[13px] font-medium text-foreground truncate group-hover:text-primary transition-colors">
                        {sig.raw_title}
                      </span>
                      {sig.low_follower_hit && (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded-md bg-orange-500/12 text-orange-600 dark:text-orange-300 text-[10px] font-medium shrink-0">
                          低粉爆款
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className={`ks-badge border py-0 text-[10px] ${getPlatformBadgeStyle(sig.platform)}`}>
                        {sig.platform}
                      </span>
                      {sig.metric_raw_text && (
                        <span className="hidden sm:inline text-[11px] text-muted-foreground tabular-nums max-w-[78px] truncate">
                          {sig.metric_raw_text}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* SECTION 3: 本周高共鸣图文 / 低粉爆款 横向画廊 */}
      {gallerySignals.length > 0 && (
        <section className="space-y-3.5 max-w-[960px] mx-auto">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-semibold text-foreground">本周高共鸣图文 & 低粉爆款</h2>
              <p className="text-xs text-muted-foreground">带真实封面与网友热评，点开即看切入角度或一键开拍</p>
            </div>
            <Link
              href="/discover"
              className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-primary"
            >
              进入灵感瀑布流 <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="flex gap-3.5 overflow-x-auto pb-2 ks-no-scrollbar">
            {gallerySignals.map((sig) => (
              <GalleryCoverCard
                key={sig.id}
                item={sig}
                onSelect={setSelectedSignal}
                onCite={handleCiteIntoComposer}
              />
            ))}
          </div>
        </section>
      )}

      {/* SECTION 4: ⭐ 已拆解爆款对标学习库（快捷复用） */}
      {videoRefs.length > 0 && (
        <section className="space-y-3.5 max-w-[960px] mx-auto">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-semibold text-foreground">⭐ 已拆解爆款骨架卡</h2>
              <p className="text-xs text-muted-foreground">点击查看纯净逐字稿、时间轴骨架，或一键换血套壳进画布</p>
            </div>
            <Link
              href="/discover?tab=imitate"
              className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-primary"
            >
              粘贴新视频拆解 <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {videoRefs.slice(0, 3).map((v) => (
              <Link
                key={v.id}
                href="/discover?tab=imitate"
                className="ks-card-interactive p-4 flex flex-col justify-between gap-2.5 group"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className={`ks-badge border py-0 text-[10px] ${getPlatformBadgeStyle(v.platform)}`}>
                      {v.platform}
                    </span>
                    {v.duration_text && (
                      <span className="text-[10.5px] text-muted-foreground tabular-nums">{v.duration_text}</span>
                    )}
                  </div>
                  <h3 className="text-[13px] font-semibold text-foreground line-clamp-2 group-hover:text-primary transition-colors">
                    {v.title}
                  </h3>
                  {v.style_analysis?.reusable_skeleton_formula && (
                    <p className="text-[11px] text-muted-foreground line-clamp-2 leading-relaxed">
                      {v.style_analysis.reusable_skeleton_formula}
                    </p>
                  )}
                </div>
                <div className="text-[11px] font-medium text-primary flex items-center gap-1">
                  <CopyCheck className="w-3.5 h-3.5" /> 查看逐字稿 / 套壳重构 →
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Rich Hotspot Detail Modal */}
      <HotspotDetailModal
        signal={selectedSignal}
        onClose={() => setSelectedSignal(null)}
        onCiteToChat={(sig, customPrompt) => {
          if (customPrompt) {
            citeHotspotToChat(sig, customPrompt);
          } else {
            handleCiteIntoComposer(sig);
          }
        }}
        onOpenInCanvas={(sig, hook) => {
          void startCanvasFromHotspot(sig, hook);
        }}
      />

      {/* First-Visit 4-Card Onboarding Modal */}
      <OnboardingModal
        open={showOnboarding}
        onDismiss={dismissOnboarding}
        onPick={handleOnboardingPick}
      />
    </div>
  );
}

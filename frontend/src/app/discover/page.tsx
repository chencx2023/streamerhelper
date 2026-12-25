'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  AtSign,
  CopyCheck,
  Flame,
  Loader2,
  MessageCircle,
  Palette,
  RefreshCw,
  Search,
  TrendingUp,
} from 'lucide-react';
import { useWorkspace } from '@/components/WorkspaceContext';
import { EXAMPLE } from '@/lib/v31/types';
import { ExampleDiscover } from '@/components/v31/Discover';
import { useCopilot } from '@/components/CopilotContext';
import { HotspotDetailModal } from '@/components/v3/HotspotDetailModal';
import { VideoImitationWorkbench } from '@/components/v3/VideoImitationWorkbench';
import { apiFetch } from '@/lib/api';
import { RichSignalItem, getPlatformBadgeStyle } from '@/lib/v3Types';

const PLATFORMS = ['全部', 'B站', '抖音', '知乎', '微博', '百度'];

function DiscoverSignalCard({
  item,
  onOpen,
  onCite,
  onCanvas,
}: {
  item: RichSignalItem;
  onOpen: (sig: RichSignalItem) => void;
  onCite: (sig: RichSignalItem) => void;
  onCanvas: (sig: RichSignalItem) => void;
}) {
  const [imgErr, setImgErr] = useState(false);
  const hasCover = Boolean(item.cover_url && !imgErr);
  const topComment = item.hot_comments?.[0];
  const engPct =
    item.engagement_ratio !== null && item.engagement_ratio !== undefined
      ? `${(item.engagement_ratio * 100).toFixed(1)}%`
      : '';

  return (
    <article
      onClick={() => onOpen(item)}
      className="group ks-card-interactive overflow-hidden flex flex-col cursor-pointer"
    >
      {hasCover && (
        <div className="relative h-44 w-full bg-secondary overflow-hidden">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={item.cover_url}
            alt={item.raw_title}
            referrerPolicy="no-referrer"
            onError={() => setImgErr(true)}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/15" />
          <div className="absolute top-2.5 left-2.5 flex flex-wrap gap-1.5">
            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-black/55 text-white backdrop-blur-md">
              {item.platform}
            </span>
            {item.low_follower_hit && (
              <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-gradient-to-r from-orange-500 to-rose-500 text-white shadow-sm">
                <Flame className="w-2.5 h-2.5" /> 低粉爆款
              </span>
            )}
          </div>
          {(item.metric_raw_text || engPct) && (
            <div className="absolute bottom-2 left-3 right-3 flex items-center justify-between text-[11px] text-white/95 font-medium">
              <span className="truncate">{item.metric_raw_text}</span>
              {engPct && (
                <span className="inline-flex items-center gap-0.5 bg-black/50 px-1.5 py-0.5 rounded text-[10px] shrink-0">
                  <TrendingUp className="w-2.5 h-2.5" /> {engPct}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      <div className="p-4 flex-1 flex flex-col justify-between gap-3">
        <div className="space-y-2">
          {!hasCover && (
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={`ks-badge border py-0 text-[10px] ${getPlatformBadgeStyle(item.platform)}`}>
                  {item.platform}
                </span>
                {item.category_tag && (
                  <span className="ks-badge bg-secondary text-muted-foreground py-0 text-[10px]">
                    {item.category_tag}
                  </span>
                )}
                {item.low_follower_hit && (
                  <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-gradient-to-r from-orange-500 to-rose-500 text-white">
                    <Flame className="w-2.5 h-2.5" /> 低粉爆款
                  </span>
                )}
              </div>
              {item.metric_raw_text && (
                <span className="text-[11px] text-muted-foreground tabular-nums">{item.metric_raw_text}</span>
              )}
            </div>
          )}

          <h3 className="text-[14px] font-semibold text-foreground leading-snug line-clamp-2 group-hover:text-primary transition-colors">
            {item.raw_title}
          </h3>
          <p className="text-xs text-muted-foreground leading-relaxed line-clamp-3">
            {item.summary_one_liner}
          </p>

          {topComment && (
            <div className="rounded-xl bg-secondary/50 border border-border/60 px-3 py-2 text-[11px] text-foreground/85 flex items-start gap-1.5">
              <MessageCircle className="w-3.5 h-3.5 text-primary/75 shrink-0 mt-0.5" />
              <span className="line-clamp-2 leading-relaxed">“{topComment.text}”</span>
            </div>
          )}
        </div>

        <div
          className="pt-2.5 border-t border-border/70 flex items-center justify-between gap-2"
          onClick={(e) => e.stopPropagation()}
        >
          <span className="text-[11px] text-muted-foreground truncate">
            {item.author_id ? `@${item.author_id}` : item.hot_comments.length > 0 ? `${item.hot_comments.length} 条高赞热评` : '点击看切入角度'}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onCite(item)}
              className="ks-btn-ghost py-1 px-2 text-[11px] rounded-lg"
            >
              <AtSign className="w-3 h-3 text-primary" /> 聊一聊
            </button>
            <button
              type="button"
              onClick={() => onCanvas(item)}
              className="ks-btn-soft py-1 px-2.5 text-[11px] rounded-lg"
            >
              <Palette className="w-3 h-3" /> 进画布
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}

function DiscoverPageInner() {
  const searchParams = useSearchParams();
  const initialTab = searchParams.get('tab') === 'imitate' ? 'imitate' : 'hotspots';
  const initialUrl = searchParams.get('url') || '';

  const { activeProjectId, toast } = useWorkspace();
  const { citeHotspotToChat, startCanvasFromHotspot } = useCopilot();

  const [tab, setTab] = useState<'hotspots' | 'imitate'>(initialTab);
  const [platform, setPlatform] = useState('全部');
  const [lowFollowerOnly, setLowFollowerOnly] = useState(false);
  const [hideGossip, setHideGossip] = useState(true);
  const [keyword, setKeyword] = useState('');
  const [signals, setSignals] = useState<RichSignalItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [selectedSignal, setSelectedSignal] = useState<RichSignalItem | null>(null);

  useEffect(() => {
    if (searchParams.get('tab') === 'imitate') {
      setTab('imitate');
    }
  }, [searchParams]);

  const loadSignals = useCallback(async () => {
    if (!activeProjectId) return;
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        limit: '100',
        hide_gossip: hideGossip ? 'true' : 'false',
        balanced: platform === '全部' && !keyword.trim() ? 'true' : 'false',
      });
      if (platform !== '全部') qs.set('platform', platform);
      if (lowFollowerOnly) qs.set('low_follower_only', 'true');
      if (keyword.trim()) qs.set('keyword', keyword.trim());

      const list = await apiFetch<RichSignalItem[]>(
        `/api/projects/${activeProjectId}/radar/signals?${qs.toString()}`
      );
      setSignals(list);
    } catch {
      setSignals([]);
    } finally {
      setLoading(false);
    }
  }, [activeProjectId, platform, lowFollowerOnly, hideGossip, keyword]);

  useEffect(() => {
    void loadSignals();
  }, [loadSignals]);

  const handleScanAll = async () => {
    if (!activeProjectId || scanning) return;
    setScanning(true);
    toast('正在抓取全网多平台热点（B站热门+排行+热搜 / 抖音 / 知乎 / 微博 / 百度）...', 'info');
    try {
      const job = await apiFetch<{ job_id: string }>(`/api/projects/${activeProjectId}/radar/scan`, {
        method: 'POST',
        body: JSON.stringify({ force_refresh: true }),
      });
      for (let i = 0; i < 40; i++) {
        await new Promise((r) => setTimeout(r, 1000));
        const st = await apiFetch<{ status: string }>(`/api/projects/${activeProjectId}/tasks/${job.job_id}`);
        if (st.status === 'completed' || st.status === 'failed' || st.status === 'cancelled') break;
      }
      await loadSignals();
      toast('全网热点刷新完成', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '抓取热点失败', 'error');
    } finally {
      setScanning(false);
    }
  };

  return (
    <div className="space-y-6 pb-10">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold tracking-tight text-foreground flex items-center gap-2">
            <Flame className="w-5 h-5 text-orange-500" /> 灵感与爆款广场
          </h1>
          <p className="text-xs text-muted-foreground">
            多平台真实图文、高赞热评与素人低粉爆款；点开任意卡片看大白话切入角度，一键开拍。
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="ks-tab-bar">
            <button
              type="button"
              onClick={() => setTab('hotspots')}
              className={tab === 'hotspots' ? 'ks-tab-active' : 'ks-tab-idle'}
            >
              <Flame className="w-3.5 h-3.5" /> 实时热点瀑布流
            </button>
            <button
              type="button"
              onClick={() => setTab('imitate')}
              className={tab === 'imitate' ? 'ks-tab-active' : 'ks-tab-idle'}
            >
              <CopyCheck className="w-3.5 h-3.5" /> 爆款复刻与对标
            </button>
          </div>
          {tab === 'hotspots' && (
            <button
              type="button"
              onClick={() => void handleScanAll()}
              disabled={scanning}
              className="ks-btn-primary text-xs py-2 px-3.5 rounded-xl"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
              {scanning ? '抓取中...' : '抓取最新热点'}
            </button>
          )}
        </div>
      </div>

      {tab === 'hotspots' ? (
        <>
          {/* Filter Bar */}
          <div className="ks-card p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {PLATFORMS.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPlatform(p)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
                    platform === p
                      ? 'bg-foreground text-background'
                      : 'bg-secondary/50 text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {p}
                </button>
              ))}

              <button
                type="button"
                onClick={() => setLowFollowerOnly((v) => !v)}
                className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium border transition-all ${
                  lowFollowerOnly
                    ? 'bg-gradient-to-r from-orange-500 to-rose-500 text-white border-transparent shadow-sm'
                    : 'border-border bg-card text-foreground hover:border-orange-400/50'
                }`}
              >
                <Flame className="w-3.5 h-3.5" /> 素人/低粉爆款
              </button>

              <button
                type="button"
                onClick={() => setHideGossip((v) => !v)}
                className={`px-3 py-1.5 rounded-full text-xs border transition-colors ${
                  hideGossip
                    ? 'border-primary/30 bg-primary/8 text-primary font-medium'
                    : 'border-border bg-card text-muted-foreground'
                }`}
              >
                {hideGossip ? '已过滤纯娱乐吃瓜' : '显示全部（含吃瓜）'}
              </button>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-56">
                <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  placeholder="搜索热点关键词..."
                  className="ks-input pl-8 py-1.5 text-xs"
                />
              </div>
              <span className="text-xs text-muted-foreground shrink-0 tabular-nums">共 {signals.length} 条</span>
            </div>
          </div>

          {/* Waterfall Grid */}
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {Array.from({ length: 9 }).map((_, i) => (
                <div key={i} className="ks-card h-64 animate-pulse bg-secondary/45" />
              ))}
            </div>
          ) : signals.length === 0 ? (
            <div className="ks-card py-16 text-center space-y-3">
              <p className="text-sm text-muted-foreground">当前筛选条件下暂无热点条目</p>
              <button
                type="button"
                onClick={() => void handleScanAll()}
                disabled={scanning}
                className="ks-btn-primary text-xs py-2.5 px-5 rounded-full"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
                立即抓取 B站 / 抖音 / 知乎 / 百度 / 微博热点
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {signals.map((sig) => (
                <DiscoverSignalCard
                  key={sig.id}
                  item={sig}
                  onOpen={setSelectedSignal}
                  onCite={(s) =>
                    citeHotspotToChat(
                      s,
                      `我对「${s.raw_title}」这条热点很感兴趣，结合它的网友高赞共鸣，帮我想 2 个适合我账号拍的切入角度。`
                    )
                  }
                  onCanvas={(s) => void startCanvasFromHotspot(s)}
                />
              ))}
            </div>
          )}
        </>
      ) : (
        /* Imitation & Benchmark Tab: 轻抖提文案 + 小云雀爆款复刻 + 大肥鱼看片拆解 */
        <VideoImitationWorkbench initialUrl={initialUrl} />
      )}

      <HotspotDetailModal
        signal={selectedSignal}
        onClose={() => setSelectedSignal(null)}
        onCiteToChat={(sig, prompt) =>
          citeHotspotToChat(
            sig,
            prompt || `我想借「${sig.raw_title}」这条热点做一条内容，请先问我 1~2 个问题帮我把角度定清楚。`
          )
        }
        onOpenInCanvas={(sig, hook) => void startCanvasFromHotspot(sig, hook)}
      />
    </div>
  );
}

export default function DiscoverPage() {
  return (
    <Suspense
      fallback={
        <div className="py-16 flex items-center justify-center gap-2 text-xs text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin text-primary" /> 正在打开灵感与爆款广场...
        </div>
      }
    >
      {EXAMPLE ? <ExampleDiscover /> : <DiscoverPageInner />}
    </Suspense>
  );
}

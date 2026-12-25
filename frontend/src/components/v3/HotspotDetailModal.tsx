'use client';

import React, { useState } from 'react';
import {
  ArrowRight,
  AtSign,
  ExternalLink,
  Flame,
  MessageCircle,
  Palette,
  Sparkles,
  ThumbsUp,
  TrendingUp,
  X,
} from 'lucide-react';
import { RichSignalItem, getPlatformBadgeStyle } from '@/lib/v3Types';

interface HotspotDetailModalProps {
  signal: RichSignalItem | null;
  onClose: () => void;
  onCiteToChat: (signal: RichSignalItem, customPrompt?: string) => void;
  onOpenInCanvas: (signal: RichSignalItem, angleHook?: string) => void;
}

const ANGLE_BADGE_STYLES: Record<string, string> = {
  科普揭秘: 'bg-sky-500/12 text-sky-600 dark:text-sky-300 border-sky-500/20',
  亲身避坑: 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/25',
  反差吐槽: 'bg-rose-500/12 text-rose-600 dark:text-rose-300 border-rose-500/20',
};

export function HotspotDetailModal({
  signal,
  onClose,
  onCiteToChat,
  onOpenInCanvas,
}: HotspotDetailModalProps) {
  const [imgFailed, setImgFailed] = useState(false);

  if (!signal) return null;

  const hasCover = Boolean(signal.cover_url && !imgFailed);
  const hasCleanBody = Boolean(signal.clean_excerpt && signal.clean_excerpt.trim().length >= 10);
  const comments = signal.hot_comments || [];
  const angles = signal.angles || [];
  const engPct =
    signal.engagement_ratio !== null && signal.engagement_ratio !== undefined
      ? `${(signal.engagement_ratio * 100).toFixed(1)}%`
      : '';

  return (
    <div
      className="!mt-0 fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[3px] p-4"
      onClick={onClose}
    >
      <div
        className="ks-animate-in w-full max-w-2xl max-h-[88vh] rounded-2xl border border-border bg-card shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={signal.raw_title}
      >
        {/* Top Cover Hero or Subtle Header Banner */}
        <div className="relative shrink-0">
          {hasCover ? (
            <div className="relative h-48 sm:h-56 w-full overflow-hidden bg-secondary">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={signal.cover_url}
                alt={signal.raw_title}
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-black/15" />
              <button
                type="button"
                onClick={onClose}
                className="absolute top-3.5 right-3.5 w-8 h-8 rounded-full bg-black/45 hover:bg-black/65 text-white flex items-center justify-center backdrop-blur-md transition-colors"
                aria-label="关闭详情"
              >
                <X className="w-4 h-4" />
              </button>
              <div className="absolute bottom-3.5 left-5 right-5 space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="ks-badge bg-white/90 text-zinc-900 border border-white/40 font-semibold">
                    {signal.platform}
                  </span>
                  {signal.category_tag && (
                    <span className="ks-badge bg-black/45 text-white/90 border border-white/15 backdrop-blur-sm">
                      {signal.category_tag}
                    </span>
                  )}
                  {signal.low_follower_hit && (
                    <span className="ks-badge bg-gradient-to-r from-orange-500 to-rose-500 text-white shadow-sm">
                      <Flame className="w-3 h-3" /> 素人/低粉爆款
                    </span>
                  )}
                  {engPct && (
                    <span className="ks-badge bg-emerald-500/85 text-white">
                      <TrendingUp className="w-3 h-3" /> 互动率 {engPct}
                    </span>
                  )}
                </div>
                <h2 className="text-base sm:text-lg font-semibold text-white leading-snug line-clamp-2">
                  {signal.raw_title}
                </h2>
              </div>
            </div>
          ) : (
            <div className="px-5 pt-5 pb-4 border-b border-border/75 bg-gradient-to-br from-primary/[0.06] via-transparent to-indigo-500/[0.04]">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`ks-badge border ${getPlatformBadgeStyle(signal.platform)}`}>
                      {signal.platform}
                    </span>
                    {signal.category_tag && (
                      <span className="ks-badge bg-secondary text-muted-foreground border border-border/70">
                        {signal.category_tag}
                      </span>
                    )}
                    {signal.low_follower_hit && (
                      <span className="ks-badge bg-gradient-to-r from-orange-500 to-rose-500 text-white">
                        <Flame className="w-3 h-3" /> 素人/低粉爆款
                      </span>
                    )}
                    {engPct && (
                      <span className="ks-badge bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20">
                        互动率 {engPct}
                      </span>
                    )}
                  </div>
                  <h2 className="text-base sm:text-lg font-semibold text-foreground leading-snug">
                    {signal.raw_title}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={onClose}
                  className="ks-btn-ghost p-1.5 rounded-lg shrink-0"
                  aria-label="关闭详情"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {/* Meta strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <div className="flex flex-wrap items-center gap-3">
              {signal.author_id && <span>发布者：{signal.author_id}</span>}
              {signal.metric_raw_text && (
                <span className="font-medium text-foreground/85">{signal.metric_raw_text}</span>
              )}
              {signal.rank && <span>榜内第 {signal.rank} 位</span>}
            </div>
            {signal.canonical_url && (
              <a
                href={signal.canonical_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-primary hover:underline"
              >
                查看原内容 <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>

          {/* One-Liner Summary */}
          <div className="rounded-xl border border-primary/20 bg-primary/[0.05] px-4 py-3 space-y-1">
            <div className="text-[11px] font-semibold text-primary flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" /> 一句话看懂发生了什么
            </div>
            <p className="text-[13px] text-foreground leading-relaxed">{signal.summary_one_liner}</p>
          </div>

          {/* Clean Body Excerpt (NO ugly debug message if empty!) */}
          {hasCleanBody ? (
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-foreground">正文摘录</div>
              <p className="text-[13px] text-muted-foreground leading-relaxed bg-secondary/40 rounded-xl px-4 py-3 border border-border/70">
                {signal.clean_excerpt}
              </p>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-border/75 bg-secondary/35 px-4 py-2.5 text-xs">
              <span className="text-muted-foreground">这是一条正在热议的榜单热词，想快速了解来龙去脉？</span>
              <button
                type="button"
                onClick={() => {
                  onCiteToChat(
                    signal,
                    `帮我快速梳理一下「${signal.raw_title}」这条热点的来龙去脉，并告诉我普通人怎么蹭最自然。`
                  );
                  onClose();
                }}
                className="text-primary font-medium hover:underline shrink-0"
              >
                让 AI 帮我查背景 →
              </button>
            </div>
          )}

          {/* Top Liked Comments */}
          {comments.length > 0 && (
            <div className="space-y-2.5">
              <div className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                <MessageCircle className="w-3.5 h-3.5 text-primary" /> 网友高赞热评（{comments.length}）
              </div>
              <HotspotComments comments={comments}/>
            </div>
          )}

          {/* 2-3 Doujia-style Colloquial Creation Angles */}
          {angles.length > 0 && (
            <div className="space-y-2.5">
              <div className="text-xs font-semibold text-foreground">你可以这样切入拍（点任意角度直接聊）</div>
              <div className="grid grid-cols-1 gap-2">
                {angles.slice(0, 3).map((ang, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      onCiteToChat(
                        signal,
                        `我想借「${signal.raw_title}」这条热点，试试【${ang.type}】这个切入角度：「${ang.label}」（参考开场：${ang.hook}）。先帮我用 1~2 个问题确认细节或给个精简结构。`
                      );
                      onClose();
                    }}
                    className="group text-left rounded-xl border border-border/80 bg-card hover:border-primary/45 hover:bg-primary/[0.03] px-3.5 py-3 transition-all flex items-start justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span
                          className={`ks-badge border py-0 text-[10px] ${
                            ANGLE_BADGE_STYLES[ang.type] || 'bg-secondary text-foreground border-border'
                          }`}
                        >
                          {ang.type}
                        </span>
                        <span className="text-[13px] font-medium text-foreground truncate">{ang.label}</span>
                      </div>
                      <p className="text-xs text-muted-foreground leading-relaxed">{ang.hook}</p>
                    </div>
                    <ArrowRight className="w-4 h-4 text-muted-foreground group-hover:text-primary group-hover:translate-x-0.5 transition-all shrink-0 mt-1" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Action Footer */}
        <div className="px-5 py-3.5 border-t border-border/80 bg-secondary/25 flex flex-wrap items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              onCiteToChat(signal);
              onClose();
            }}
            className="ks-btn-secondary text-xs py-2.5 px-4"
          >
            <AtSign className="w-3.5 h-3.5 text-primary" /> @ 进对话框聊一聊
          </button>
          <button
            type="button"
            onClick={() => {
              onOpenInCanvas(signal);
              onClose();
            }}
            className="ks-btn-primary text-xs py-2.5 px-4"
          >
            <Palette className="w-3.5 h-3.5" /> 直接开拍进画布
          </button>
        </div>
      </div>
    </div>
  );
}

export function HotspotComments({ comments }: { comments: { text: string; author?: string; likes?: number }[] }) {
  return (
    <div className="space-y-2">
      {comments.slice(0, 5).map((c, idx) => (
        <div
          key={idx}
          className="rounded-xl border border-border/75 bg-secondary/35 px-3.5 py-2.5 flex items-start justify-between gap-3"
        >
          <div className="space-y-1 min-w-0">
            <p className="text-[13px] text-foreground/95 leading-relaxed">“{c.text}”</p>
            {c.author && <div className="text-[11px] text-muted-foreground">—— {c.author}</div>}
          </div>
          {c.likes != null && c.likes > 0 && (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground bg-card border border-border/70 rounded-full px-2 py-0.5 shrink-0 tabular-nums">
              <ThumbsUp className="w-3 h-3 text-primary/80" />
              {c.likes >= 10000 ? `${(c.likes / 10000).toFixed(1)}万` : c.likes}
            </span>
          )}
        </div>
      ))}
    </div>
  );
}

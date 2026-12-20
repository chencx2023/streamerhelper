'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowRight, Flame, Layers, PenTool } from 'lucide-react';
import { cleanExamplePrefix, TREND_LABELS } from '@/lib/api';
import { CuratedSignalItem } from './types';

interface CuratedKernelsSectionProps {
  offlineMode: boolean;
  items: CuratedSignalItem[];
  onUseTopic: (title: string) => void;
}

export function CuratedKernelsSection({ offlineMode, items, onUseTopic }: CuratedKernelsSectionProps) {
  return (
    <section className="ks-card p-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="w-7 h-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
            <Flame className="w-3.5 h-3.5" />
          </span>
          <h2 className="text-sm font-semibold tracking-tight">
            {offlineMode ? '离线本地精选线索（已隐藏实时热榜）' : '今日高共鸣内核精选'}
          </h2>
        </div>
        <Link
          href="/radar"
          className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
        >
          进入机会雷达查看全部 <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      {items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border py-8 px-4 text-center text-xs text-muted-foreground">
          {offlineMode
            ? '离线模式下不展示实时热榜。你可以在「机会雷达」粘贴受众提问或直接用个人素材决策。'
            : '暂无入库线索，点击上方「手动巡检数据源」或在「机会雷达」导入。'}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {items.map((item) => {
            const trend = TREND_LABELS[item.trend_status] || TREND_LABELS.unknown;
            const displayTitle = cleanExamplePrefix(item.title);
            return (
              <div
                key={item.id}
                className="group rounded-xl border border-border/80 bg-secondary/25 hover:bg-card hover:border-foreground/15 hover:shadow-sm px-4 py-3 flex items-center justify-between gap-3 transition-all duration-150"
              >
                <div className="min-w-0 space-y-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {item.is_example && (
                      <span className="ks-badge bg-secondary text-muted-foreground border border-border/80 shrink-0 text-[10px]">
                        示例
                      </span>
                    )}
                    <span className="font-medium text-[13px] truncate text-foreground group-hover:text-primary transition-colors">
                      {displayTitle}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                    <span>{item.platforms.join(' / ')}</span>
                    <span>·</span>
                    <span className="inline-flex items-center gap-0.5 tabular-nums">
                      <Layers className="w-3 h-3" /> 证据 {item.evidence_count} 份
                    </span>
                    <span className={`ks-badge text-[10px] py-0 ${trend.cls}`}>{trend.label}</span>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => onUseTopic(item.title)}
                    className="ks-btn-secondary text-[11px] py-1.5 px-2.5"
                    title="以此内核重排今日方案"
                  >
                    <PenTool className="w-3 h-3" /> 围绕它拍
                  </button>
                  <Link href={`/radar?cluster=${item.id}`} className="ks-btn-ghost text-[11px] py-1.5 px-2">
                    拆解
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

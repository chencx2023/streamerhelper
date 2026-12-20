'use client';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, Clock, Loader2, Sparkles } from 'lucide-react';

const STAGE_STEPS: Array<{ key: string; label: string }> = [
  { key: 'loading_persona', label: '融合档案风格' },
  { key: 'reasoning', label: '生成钩子与分镜' },
  { key: 'auditing', label: '时长与禁词审核' },
];

function getActiveStepIndex(step?: string): number {
  if (step === 'auditing') return 2;
  if (step === 'reasoning' || step === 'polling') return 1;
  return 0;
}

interface DraftGenerationProgressProps {
  stage: string;
  step?: string;
  topic?: string;
  compact?: boolean;
  testId?: string;
}

export function DraftGenerationProgress({
  stage,
  step,
  topic,
  compact = false,
  testId,
}: DraftGenerationProgressProps) {
  const [elapsedSec, setElapsedSec] = useState(0);

  useEffect(() => {
    setElapsedSec(0);
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [topic]);

  const activeIdx = getActiveStepIndex(step);
  const progressPct = activeIdx === 0 ? 32 : activeIdx === 1 ? 68 : 94;

  if (compact) {
    return (
      <div
        role="status"
        aria-live="polite"
        data-testid={testId}
        className="overflow-hidden rounded-xl border border-primary/35 bg-card shadow-md text-[11px] text-primary"
      >
        <div className="h-1 w-full bg-primary/10">
          <div
            className="h-full bg-primary transition-all duration-500 ease-out"
            style={{ width: `${progressPct}%` }}
          />
        </div>
        <div className="px-3 py-2.5 space-y-2 bg-primary/[0.04]">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2 min-w-0">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0 mt-0.5" />
              <span className="leading-snug font-medium text-foreground">{stage}</span>
            </div>
            {elapsedSec > 0 && (
              <span className="inline-flex items-center gap-0.5 text-[10px] text-primary/80 tabular-nums shrink-0">
                <Clock className="w-3 h-3" /> {elapsedSec}s
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            {STAGE_STEPS.map((s, idx) => {
              const done = idx < activeIdx;
              const current = idx === activeIdx;
              return (
                <span
                  key={s.key}
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] border transition-colors ${
                    done
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800'
                      : current
                      ? 'bg-card text-primary border-primary/40 font-medium'
                      : 'bg-transparent text-muted-foreground border-border/60'
                  }`}
                >
                  {done ? (
                    <CheckCircle2 className="w-2.5 h-2.5" />
                  ) : (
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        current ? 'bg-primary ks-pulse-dot' : 'bg-muted-foreground/40'
                      }`}
                    />
                  )}
                  {s.label}
                </span>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid={testId}
      className="overflow-hidden rounded-xl border border-primary/35 bg-card shadow-md"
    >
      <div className="h-1 w-full bg-primary/10">
        <div
          className="h-full bg-primary transition-all duration-500 ease-out"
          style={{ width: `${progressPct}%` }}
        />
      </div>
      <div className="bg-primary/[0.045] px-4 py-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-primary min-w-0">
            <Loader2 className="w-4 h-4 animate-spin shrink-0" />
            <Sparkles className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">
              {topic ? `正在为「${topic}」生成分镜制作包` : '正在实时生成可实拍分镜制作包'}
            </span>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-card border border-primary/20 px-2.5 py-0.5 text-[11px] text-primary tabular-nums shrink-0">
            <Clock className="w-3 h-3" /> 已用 {elapsedSec}s
          </span>
        </div>

        <p className="text-xs text-foreground/90 leading-relaxed pl-0 sm:pl-6">{stage}</p>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 pl-0 sm:pl-6">
          {STAGE_STEPS.map((s, idx) => {
            const done = idx < activeIdx;
            const current = idx === activeIdx;
            return (
              <span
                key={s.key}
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] border transition-colors ${
                  done
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800'
                    : current
                    ? 'bg-card text-primary border-primary/40 font-medium shadow-sm'
                    : 'bg-secondary/40 text-muted-foreground border-border/70'
                }`}
              >
                {done ? (
                  <CheckCircle2 className="w-3 h-3" />
                ) : (
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      current ? 'bg-primary ks-pulse-dot' : 'bg-muted-foreground/40'
                    }`}
                  />
                )}
                {idx + 1}. {s.label}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}

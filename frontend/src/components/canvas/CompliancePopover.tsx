'use client';

import React, { useState } from 'react';
import {
  CheckCircle2,
  Crosshair,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { ComplianceReport } from '@/lib/v3Types';

interface CompliancePopoverProps {
  report: ComplianceReport | null;
  open: boolean;
  onClose: () => void;
  onFocusNode: (nodeId: string) => void;
  onReplaceOne: (
    nodeId: string,
    field: string,
    term: string,
    replacement: string
  ) => Promise<void>;
  onReplaceAll: () => Promise<void>;
  onRescan: () => Promise<void>;
}

const FIELD_CN: Record<string, string> = {
  spoken: '口播',
  screenText: '屏幕字',
  camera: '画面',
  tips: '提示',
  coreMessage: '核心主张',
  targetAudience: '受众',
  formatName: '形式',
  title: '标题',
  summary: '摘要',
  content: '内容',
};

export function CompliancePopover({
  report,
  open,
  onClose,
  onFocusNode,
  onReplaceOne,
  onReplaceAll,
  onRescan,
}: CompliancePopoverProps) {
  const [busyKey, setBusyKey] = useState<string | null>(null);

  if (!open || !report) return null;

  const isClean = report.counts.total === 0;

  return (
    <div
      data-testid="compliance-popover"
      className="ks-animate-in absolute right-3 top-3 z-30 w-[360px] max-w-[calc(100%-24px)] max-h-[calc(100%-24px)] rounded-2xl border border-border/90 bg-card/95 dark:bg-[#121520]/96 backdrop-blur-xl shadow-2xl flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div
        className={`px-4 py-3 border-b border-border/75 flex items-start justify-between gap-2 shrink-0 ${
          isClean
            ? 'bg-emerald-500/[0.07]'
            : report.counts.high > 0
            ? 'bg-rose-500/[0.08]'
            : 'bg-amber-500/[0.08]'
        }`}
      >
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            {isClean ? (
              <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            ) : (
              <ShieldAlert
                className={`w-4 h-4 shrink-0 ${
                  report.counts.high > 0 ? 'text-rose-500' : 'text-amber-500'
                }`}
              />
            )}
            <span>违禁词与限流扫雷</span>
          </div>
          <p className="text-[11px] text-muted-foreground leading-relaxed">{report.summary}</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="ks-btn-ghost p-1 rounded-lg shrink-0"
          aria-label="关闭扫雷面板"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Action Bar */}
      {!isClean && (
        <div className="px-3.5 py-2 border-b border-border/70 bg-secondary/35 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-1.5 text-[10.5px]">
            {report.counts.high > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-300 font-semibold">
                高危 {report.counts.high}
              </span>
            )}
            {report.counts.medium > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 font-semibold">
                中风险 {report.counts.medium}
              </span>
            )}
            {report.counts.low > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-700 dark:text-sky-300 font-medium">
                建议 {report.counts.low}
              </span>
            )}
          </div>
          <button
            type="button"
            disabled={busyKey !== null}
            onClick={async () => {
              setBusyKey('all');
              try {
                await onReplaceAll();
              } finally {
                setBusyKey(null);
              }
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-medium transition-colors disabled:opacity-50"
          >
            {busyKey === 'all' ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Wand2 className="w-3 h-3" />
            )}
            全部一键替换
          </button>
        </div>
      )}

      {/* Findings List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {isClean ? (
          <div className="py-6 text-center space-y-2">
            <CheckCircle2 className="w-9 h-9 mx-auto text-emerald-500" />
            <div className="text-xs font-medium text-foreground">全画布合规通过</div>
            <p className="text-[11px] text-muted-foreground">
              未检出广告法极限词或平台站外导流限流词，可以直接开拍提词。
            </p>
          </div>
        ) : (
          report.nodes.map((nr) => (
            <div
              key={nr.node_id}
              className="rounded-xl border border-border/80 bg-secondary/25 overflow-hidden"
            >
              <div className="px-3 py-2 border-b border-border/60 flex items-center justify-between gap-2 bg-secondary/45">
                <span className="text-xs font-semibold text-foreground truncate">
                  {nr.node_label}
                </span>
                <button
                  type="button"
                  onClick={() => onFocusNode(nr.node_id)}
                  className="inline-flex items-center gap-1 text-[10.5px] text-primary hover:underline shrink-0"
                >
                  <Crosshair className="w-3 h-3" /> 定位节点
                </button>
              </div>
              <div className="p-2.5 space-y-2">
                {nr.findings.map((f, idx) => {
                  const key = `${nr.node_id}_${f.field}_${f.term}_${idx}`;
                  const isHigh = f.severity === 'high';
                  return (
                    <div
                      key={key}
                      className="rounded-lg border border-border/65 bg-card/85 p-2 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`px-1.5 py-0.5 rounded text-[11px] font-semibold ${
                              isHigh
                                ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                                : f.severity === 'medium'
                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                : 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                            }`}
                          >
                            {f.term}
                          </span>
                          <span className="text-[10px] text-muted-foreground truncate">
                            {FIELD_CN[f.field] || f.field} · {f.category}
                          </span>
                        </div>
                      </div>
                      <p className="text-[10.5px] text-muted-foreground leading-snug">{f.reason}</p>
                      {f.replacements.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1 pt-0.5">
                          <span className="text-[10px] text-muted-foreground mr-0.5">替换为：</span>
                          {f.replacements.map((rep) => (
                            <button
                              key={rep}
                              type="button"
                              disabled={busyKey !== null}
                              onClick={async () => {
                                setBusyKey(key + rep);
                                try {
                                  await onReplaceOne(nr.node_id, f.field, f.term, rep);
                                } finally {
                                  setBusyKey(null);
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 hover:bg-emerald-500 hover:text-white text-[10.5px] font-medium transition-colors"
                            >
                              <Sparkles className="w-2.5 h-2.5" />
                              {rep}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Footer */}
      <div className="px-3.5 py-2 border-t border-border/75 bg-secondary/25 flex items-center justify-between text-[10.5px] text-muted-foreground shrink-0">
        <span>也可直接点击画布节点里的高亮词替换</span>
        <button
          type="button"
          onClick={() => void onRescan()}
          className="text-primary font-medium hover:underline"
        >
          重新扫描
        </button>
      </div>
    </div>
  );
}

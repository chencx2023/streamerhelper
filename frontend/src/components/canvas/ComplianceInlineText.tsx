'use client';

import React, { useMemo, useState } from 'react';
import { ShieldAlert, Sparkles, X } from 'lucide-react';
import { ComplianceFinding } from '@/lib/v3Types';

interface ComplianceInlineTextProps {
  text: string;
  field: string;
  findings: ComplianceFinding[];
  onReplace: (term: string, replacement: string) => Promise<void>;
  className?: string;
}

export function ComplianceInlineText({
  text,
  field,
  findings,
  onReplace,
  className = '',
}: ComplianceInlineTextProps) {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [replacing, setReplacing] = useState(false);

  const fieldFindings = useMemo(
    () =>
      findings
        .filter((f) => f.field === field && f.term)
        .sort((a, b) => a.start - b.start),
    [findings, field]
  );

  if (!text) return null;
  if (fieldFindings.length === 0) {
    return <span className={className}>{text}</span>;
  }

  // Build non-overlapping segments matching terms inside current text
  const segments: Array<{ kind: 'text'; value: string } | { kind: 'finding'; value: string; finding: ComplianceFinding; key: string }> = [];
  let cursor = 0;

  fieldFindings.forEach((f, idx) => {
    const matchIdx = text.indexOf(f.term, cursor);
    if (matchIdx < 0) return;
    if (matchIdx > cursor) {
      segments.push({ kind: 'text', value: text.slice(cursor, matchIdx) });
    }
    segments.push({
      kind: 'finding',
      value: text.slice(matchIdx, matchIdx + f.term.length),
      finding: f,
      key: `${field}_${idx}_${matchIdx}`,
    });
    cursor = matchIdx + f.term.length;
  });

  if (cursor < text.length) {
    segments.push({ kind: 'text', value: text.slice(cursor) });
  }

  if (segments.every((s) => s.kind === 'text')) {
    return <span className={className}>{text}</span>;
  }

  return (
    <span className={className}>
      {segments.map((seg, i) => {
        if (seg.kind === 'text') {
          return <React.Fragment key={i}>{seg.value}</React.Fragment>;
        }
        const f = seg.finding;
        const isHigh = f.severity === 'high';
        const isMed = f.severity === 'medium';
        const isOpen = activeKey === seg.key;
        const markStyle = isHigh
          ? 'bg-rose-500/20 text-rose-700 dark:text-rose-200 underline decoration-wavy decoration-rose-500'
          : isMed
          ? 'bg-amber-500/20 text-amber-800 dark:text-amber-200 underline decoration-wavy decoration-amber-500'
          : 'bg-sky-500/15 text-sky-700 dark:text-sky-200 underline decoration-dotted decoration-sky-500';

        return (
          <span key={seg.key} className="relative inline">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setActiveKey(isOpen ? null : seg.key);
              }}
              className={`nodrag nopan inline rounded px-0.5 font-medium cursor-pointer transition-colors hover:brightness-95 ${markStyle}`}
              title={`${f.category}：点击一键替换为合规表达`}
            >
              {seg.value}
            </button>

            {isOpen && (
              <span
                onClick={(e) => e.stopPropagation()}
                className="nodrag nopan nowheel absolute left-0 top-full mt-1.5 z-50 w-64 rounded-xl border border-border bg-card text-card-foreground shadow-2xl p-2.5 block text-left"
              >
                <span className="flex items-center justify-between gap-2 pb-1.5 border-b border-border/70">
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600 dark:text-rose-300">
                    <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                    {f.category}
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveKey(null)}
                    className="p-0.5 rounded hover:bg-secondary text-muted-foreground"
                    aria-label="关闭替换提示"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
                <span className="block text-[11px] text-muted-foreground leading-relaxed py-1.5">
                  {f.reason}
                </span>
                {f.replacements.length > 0 && (
                  <span className="block space-y-1 pt-1">
                    <span className="block text-[10px] font-medium text-foreground/80">点击一键替换为合规口语：</span>
                    <span className="flex flex-wrap gap-1">
                      {f.replacements.map((rep) => (
                        <button
                          key={rep}
                          type="button"
                          disabled={replacing}
                          onClick={async () => {
                            setReplacing(true);
                            try {
                              await onReplace(f.term, rep);
                              setActiveKey(null);
                            } finally {
                              setReplacing(false);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/25 hover:bg-emerald-500 hover:text-white text-[11px] font-medium transition-colors"
                        >
                          <Sparkles className="w-2.5 h-2.5" />
                          {rep}
                        </button>
                      ))}
                    </span>
                  </span>
                )}
              </span>
            )}
          </span>
        );
      })}
    </span>
  );
}

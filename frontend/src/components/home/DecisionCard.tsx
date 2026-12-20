'use client';

import React from 'react';
import {
  BarChart3,
  CheckCircle2,
  Clapperboard,
  Clock,
  Eye,
  PauseCircle,
  PlayCircle,
  Repeat,
  ShieldAlert,
  SlidersHorizontal,
  Target,
  ThumbsDown,
} from 'lucide-react';
import { cleanExamplePrefix, DECISION_LABELS, GOAL_LABELS } from '@/lib/api';
import { DecisionCardData, DIM_LABELS, FormatOption } from './types';

interface DecisionCardProps {
  card: DecisionCardData;
  isExpanded: boolean;
  swapOpen: boolean;
  goalOpen: boolean;
  formats: FormatOption[];
  cardDiffs?: string[];
  onToggleExpand: () => void;
  onToggleSwap: () => void;
  onToggleGoal: () => void;
  onSwapFormat: (formatId: string) => void;
  onAdjustGoal: (newGoal: string) => void;
  onScoreOverride: (dimKey: string, score: number) => void;
  onAdopt: (goStudio: boolean) => void;
  onDefer: () => void;
  onOpenReject: () => void;
}

export function DecisionCard(props: DecisionCardProps) {
  const {
    card,
    isExpanded,
    swapOpen,
    goalOpen,
    formats,
    cardDiffs,
    onToggleExpand,
    onToggleSwap,
    onToggleGoal,
    onSwapFormat,
    onAdjustGoal,
    onScoreOverride,
    onAdopt,
    onDefer,
    onOpenReject,
  } = props;

  const meta = DECISION_LABELS[card.decision] || DECISION_LABELS.backup;
  const cp = card.card_payload;
  const rawTitle = cp.what_to_shoot.title || '';
  const isExampleTitle = /\[教学示例\]|【教学示例】/.test(rawTitle);
  const displayTitle = cleanExamplePrefix(rawTitle);

  return (
    <article
      className={`ks-card-interactive overflow-hidden flex flex-col justify-between ${
        card.status === 'rejected' ? 'opacity-65 border-rose-300' : ''
      }`}
    >
      {/* Top Semantic Accent Bar */}
      <div className={`h-1 w-full ${meta.accentBar}`} />

      <div className="p-5 flex-1 flex flex-col justify-between gap-5">
        <div className="space-y-4">
          {/* Card Header Metadata */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={`ks-badge ${meta.color}`}>{meta.label}</span>
              {isExampleTitle && (
                <span className="ks-badge bg-secondary text-muted-foreground border border-border/80">示例</span>
              )}
              {card.status === 'rejected' && (
                <span className="ks-badge bg-rose-600 text-white">已标不感兴趣</span>
              )}
              <span className="ks-badge bg-secondary text-secondary-foreground">
                {card.format_name || cp.how_to_shoot.format_name}
              </span>
              <span className="ks-badge bg-secondary/60 text-muted-foreground tabular-nums">
                <Clock className="w-3 h-3" />
                {card.cost_minutes} 分钟
              </span>
            </div>

            <div
              className="text-right shrink-0"
              title="已知维度总分 / 已评估满分（未知维度单独标注，绝不虚构补零）"
            >
              <div className="inline-flex items-baseline gap-0.5 rounded-lg bg-secondary/70 px-2 py-0.5 font-mono text-xs font-semibold text-foreground tabular-nums">
                <span>{card.score_breakdown.known_score}</span>
                <span className="text-[10px] text-muted-foreground">/{card.score_breakdown.max_known_score}</span>
              </div>
              {card.score_breakdown.unknown_fields.length > 0 && (
                <div className="text-[10px] text-amber-700 dark:text-amber-400 mt-0.5">
                  未知 {card.score_breakdown.unknown_fields.length} 项
                </div>
              )}
            </div>
          </div>

          {card.feasibility.must_correct_content && (
            <div className="rounded-lg bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 px-3 py-2 text-xs text-rose-800 dark:text-rose-200 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0" />
              <span>新证据与原判断冲突：即使赶得上发布，也必须先更正内容结论！</span>
            </div>
          )}

          {/* Title + Scene/Takeaway Summary */}
          <div className="space-y-2">
            <h2 className="text-[15px] font-semibold leading-snug tracking-tight text-foreground">
              {displayTitle}
            </h2>
            <div className="rounded-lg bg-secondary/40 border-l-2 border-primary/50 px-3 py-2 space-y-1 text-xs leading-relaxed">
              <p className="text-foreground/85">
                <span className="text-muted-foreground font-medium">场景：</span>
                {cleanExamplePrefix(cp.what_to_shoot.concrete_scene)}
              </p>
              <p className="text-muted-foreground">
                <span className="font-medium text-foreground/75">带走：</span>
                {cp.what_to_shoot.takeaway}
              </p>
            </div>
          </div>

          {/* 3-Point Shoot Highlights with Crisp Icons */}
          <div className="space-y-2.5 text-xs pt-1">
            <div className="flex items-start gap-2.5">
              <Clapperboard className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                <span className="font-medium text-foreground">前三秒开场：</span>
                <span className="text-muted-foreground">{cleanExamplePrefix(cp.how_to_shoot.hook_3s)}</span>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <PlayCircle className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                <span className="font-medium text-foreground">第一步动作：</span>
                <span className="text-muted-foreground">{cp.how_to_shoot.first_step}</span>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <BarChart3 className="w-3.5 h-3.5 text-primary shrink-0 mt-0.5" />
              <div className="leading-relaxed">
                <span className="font-medium text-foreground">考核口径：</span>
                <span className="text-primary font-semibold">{card.primary_metric}</span>
                <span className="text-muted-foreground">（{card.window} · 护栏：{card.guardrail}）</span>
              </div>
            </div>
          </div>

          {/* Feasibility Blockers if Deferred */}
          {!card.feasibility.passed && card.feasibility.blockers.length > 0 && (
            <div className="rounded-lg bg-rose-50/75 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 p-3 text-xs space-y-1.5">
              <div className="font-semibold text-rose-800 dark:text-rose-200">暂缓原因与改法</div>
              {card.feasibility.blockers.map((b, i) => (
                <p key={i} className="text-rose-700 dark:text-rose-300 leading-relaxed">• {b}</p>
              ))}
              {card.feasibility.adaptations.map((a, i) => (
                <p key={i} className="text-foreground leading-relaxed">→ {a}</p>
              ))}
            </div>
          )}

          {/* Per-Card Before/After Diff Banner */}
          {cardDiffs?.length ? (
            <div className="rounded-lg bg-primary/5 border border-primary/20 p-2.5 text-[11px] space-y-1">
              <div className="font-semibold text-primary">改动前后差异与原因：</div>
              {cardDiffs.map((line, i) => (
                <div key={i} className="text-foreground/90 leading-relaxed">• {line}</div>
              ))}
            </div>
          ) : null}

          {/* Collapsed-by-default Evidence Audit & Scoring Panel */}
          {isExpanded && (
            <div className="ks-animate-in space-y-3.5 border-t border-border/80 pt-4 text-xs">
              <div className="space-y-1">
                <div className="font-semibold text-foreground">外部信号与趋势</div>
                <p className="text-muted-foreground leading-relaxed">{cp.why_now.trend_statement}</p>
              </div>

              <div className="space-y-1">
                <div className="font-semibold text-foreground">为什么是你（禁止编造亲历）</div>
                {cp.why_you.confirmed_assets.length > 0 ? (
                  <ul className="list-disc pl-4 space-y-0.5 text-muted-foreground">
                    {cp.why_you.confirmed_assets.map((line, i) => (
                      <li key={i}>{line}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-amber-700 dark:text-amber-300">{cp.why_you.evidence_gathering_method}</p>
                )}
                <p className="text-muted-foreground leading-relaxed">{cp.why_you.what_others_miss}</p>
              </div>

              <div className="space-y-1">
                <div className="font-semibold text-foreground">为什么是现在（热度 / 需求 / 推断分列）</div>
                <p className="text-muted-foreground">• 热度：{cp.why_now.heat_vs_demand_vs_inference.heat}</p>
                <p className="text-muted-foreground">• 需求：{cp.why_now.heat_vs_demand_vs_inference.demand}</p>
                <p className="text-muted-foreground">• 供给缺口：{cp.why_now.heat_vs_demand_vs_inference.supply_gap}</p>
                <p className="text-muted-foreground">• 放弃时效条件：{cp.why_now.abandon_timeliness_rule}</p>
              </div>

              <div className="space-y-2">
                <div className="font-semibold flex items-center justify-between">
                  <span>分项适配评估（0~2 分，未知单列）</span>
                  <span className="text-[10px] font-normal text-muted-foreground flex items-center gap-1">
                    <SlidersHorizontal className="w-3 h-3" /> 点击校准并重排
                  </span>
                </div>
                <div className="space-y-1.5">
                  {Object.entries(card.score_breakdown.dimensions).map(([k, v]) => (
                    <div key={k} className="bg-secondary/45 rounded-lg px-2.5 py-2 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium shrink-0">{DIM_LABELS[k] || k}</span>
                        <div className="flex items-center gap-1 shrink-0">
                          {[0, 1, 2].map((val) => (
                            <button
                              key={val}
                              type="button"
                              onClick={() => onScoreOverride(k, val)}
                              className={`w-6 h-5 rounded font-mono text-[10px] border transition-colors ${
                                v.score === val
                                  ? 'bg-primary text-primary-foreground border-primary'
                                  : 'bg-card hover:bg-accent text-muted-foreground'
                              }`}
                              title={`人工纠正「${DIM_LABELS[k] || k}」为 ${val}/2 并重排`}
                            >
                              {val}
                            </button>
                          ))}
                          <span className="font-mono font-semibold text-[11px] ml-1 w-8 text-right tabular-nums">
                            {v.score === null ? '未知' : `${v.score}/2`}
                          </span>
                        </div>
                      </div>
                      <div className="text-[11px] text-muted-foreground leading-snug">{v.basis}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-lg bg-secondary/50 p-3 space-y-1">
                <div className="font-semibold text-foreground">反向检查</div>
                <p className="text-muted-foreground">• 最可能失败：{card.reverse_check.most_likely_failure}</p>
                <p className="text-muted-foreground">• 推翻证据：{card.reverse_check.falsifying_evidence}</p>
                <p className="text-muted-foreground">• 半成本验证：{card.reverse_check.half_time_validation}</p>
              </div>
            </div>
          )}

          {/* Inline Swap Format / Adjust Goal Panel */}
          {swapOpen && (
            <div className="ks-animate-in rounded-xl border border-border bg-secondary/45 p-3 text-xs space-y-2">
              <div className="font-medium flex items-center justify-between">
                <span>切换表达形式（实时更新耗时）</span>
                <button type="button" onClick={onToggleSwap} className="text-muted-foreground hover:text-foreground px-1">×</button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {formats.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => onSwapFormat(f.id)}
                    className="px-2.5 py-1 rounded-lg border border-border bg-card hover:bg-primary hover:text-primary-foreground hover:border-primary text-[11px] transition-colors"
                  >
                    {f.name} ({f.default_cost_minutes}分)
                  </button>
                ))}
              </div>
            </div>
          )}

          {goalOpen && (
            <div className="ks-animate-in rounded-xl border border-border bg-secondary/45 p-3 text-xs space-y-2">
              <div className="font-medium flex items-center justify-between">
                <span>调整本期主目标（同步切换考核口径）</span>
                <button type="button" onClick={onToggleGoal} className="text-muted-foreground hover:text-foreground px-1">×</button>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(GOAL_LABELS).map(([k, v]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => onAdjustGoal(k)}
                    className="px-2.5 py-1 rounded-lg border border-border bg-card hover:bg-primary hover:text-primary-foreground hover:border-primary text-[11px] transition-colors"
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Clean Two-Tier Card Action Bar */}
        <div className="space-y-2 pt-3 border-t border-border/75">
          {card.decision !== 'defer' && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onAdopt(true)}
                className={`${card.decision === 'primary' ? 'ks-btn-primary' : 'ks-btn-soft'} text-xs flex-1 py-2`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> 采纳并去创作台
              </button>
              <button type="button" onClick={() => onAdopt(false)} className="ks-btn-secondary text-xs py-2">
                仅进看板
              </button>
            </div>
          )}
          <div className="flex items-center justify-between gap-1">
            <div className="flex flex-wrap items-center gap-0.5">
              <button type="button" onClick={onToggleSwap} className="ks-btn-ghost text-[11px] px-2 py-1">
                <Repeat className="w-3 h-3" /> 换拍法
              </button>
              <button type="button" onClick={onToggleGoal} className="ks-btn-ghost text-[11px] px-2 py-1">
                <Target className="w-3 h-3" /> 调目标
              </button>
              <button type="button" onClick={onToggleExpand} className="ks-btn-ghost text-[11px] px-2 py-1">
                <Eye className="w-3 h-3" /> {isExpanded ? '收起证据' : '查看证据'}
              </button>
            </div>
            <div className="flex items-center gap-0.5 shrink-0">
              <button type="button" onClick={onDefer} className="ks-btn-ghost p-1.5" title="暂缓">
                <PauseCircle className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={onOpenReject} className="ks-btn-ghost p-1.5 hover:text-rose-600" title="不感兴趣">
                <ThumbsDown className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}

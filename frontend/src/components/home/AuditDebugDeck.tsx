'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  Calendar,
  ChevronDown,
  ChevronRight,
  Database,
  FileText,
  Layers,
  Radio,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { GOAL_LABELS } from '@/lib/api';
import { DashboardData, TrendPointItem } from './types';

interface AuditDebugDeckProps {
  dashboard: DashboardData;
  selectedTrendTime: string | null;
  setSelectedTrendTime: (t: string) => void;
}

export function AuditDebugDeck({ dashboard, selectedTrendTime, setSelectedTrendTime }: AuditDebugDeckProps) {
  const [open, setOpen] = useState(false);

  const activeTrendPoint: TrendPointItem | null =
    dashboard.trend_chart?.find((p) => p.time === selectedTrendTime) ||
    (dashboard.trend_chart?.length ? dashboard.trend_chart[dashboard.trend_chart.length - 1] : null);

  const readySources = dashboard.source_statuses.filter((s) => s.status === 'ready').length;

  return (
    <section className="ks-card overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-secondary/35 transition-colors"
      >
        <div className="flex items-center gap-2.5 text-xs font-semibold">
          {open ? <ChevronDown className="w-4 h-4 text-primary" /> : <ChevronRight className="w-4 h-4 text-muted-foreground" />}
          <ShieldCheck className="w-4 h-4 text-primary" />
          <span>证据审计与系统调试面板</span>
          <span className="font-normal text-muted-foreground hidden md:inline tabular-nums">
            · 可用线索 {dashboard.stats.usable_today} · 素材 {dashboard.stats.asset_count} · 母题 {dashboard.stats.kernel_count} · 待拍 {dashboard.stats.to_shoot_count} · 就绪源 {readySources}/{dashboard.source_statuses.length}
          </span>
        </div>
        <span className="text-[11px] text-primary font-medium">
          {open ? '收起面板' : '展开统计、快照走势与源健康'}
        </span>
      </button>

      {open && (
        <div className="ks-animate-in p-5 pt-4 border-t border-border/80 space-y-5">
          {/* Stats Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {[
              { label: '今日原始线索', value: dashboard.stats.raw_today, icon: Radio },
              { label: '今日去重后', value: dashboard.stats.dedup_today, icon: Activity },
              { label: '今日可用数', value: dashboard.stats.usable_today, icon: Sparkles },
              { label: '个人有效素材', value: dashboard.stats.asset_count, icon: Database },
              { label: '常青母题数', value: dashboard.stats.kernel_count, icon: Layers },
              { label: '看板待拍摄', value: dashboard.stats.to_shoot_count, icon: Calendar },
            ].map((st) => {
              const Icon = st.icon;
              return (
                <div key={st.label} className="rounded-xl border border-border/80 bg-secondary/30 p-3.5">
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>{st.label}</span>
                    <Icon className="w-3.5 h-3.5 text-primary/70" />
                  </div>
                  <div className="text-2xl font-semibold mt-1.5 tabular-nums tracking-tight">{st.value}</div>
                </div>
              );
            })}
          </div>

          {/* Lower Audit Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 rounded-xl border border-border/80 bg-card p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">观测快照覆盖趋势（点击时间窗下钻）</h3>
                <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-[#CB4A2A]" /> 观测快照数
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span className="w-2 h-2 rounded-full bg-[#15803D]" /> 覆盖平台数
                  </span>
                </div>
              </div>
              {dashboard.trend_chart.length === 0 ? (
                <p className="text-xs text-muted-foreground py-8 text-center">
                  尚无多轮快照点。完成 2 次以上巡检后将绘制真实时间轴走势，不编造模拟曲线。
                </p>
              ) : (
                <>
                  <div className="h-52 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart
                        data={dashboard.trend_chart}
                        onClick={(state) => {
                          if (state && state.activeLabel) {
                            setSelectedTrendTime(String(state.activeLabel));
                          }
                        }}
                      >
                        <CartesianGrid strokeDasharray="3 3" opacity={0.22} />
                        <XAxis dataKey="time" tick={{ fontSize: 11 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Line type="monotone" dataKey="snapshot_count" name="观测快照数" stroke="#CB4A2A" strokeWidth={2.2} activeDot={{ r: 5 }} />
                        <Line type="monotone" dataKey="platforms_covered" name="覆盖平台数" stroke="#15803D" strokeWidth={2} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {dashboard.trend_chart.map((pt) => (
                      <button
                        key={pt.time}
                        type="button"
                        onClick={() => setSelectedTrendTime(pt.time)}
                        className={`px-2.5 py-1 rounded-full text-[11px] border transition-colors tabular-nums ${
                          activeTrendPoint?.time === pt.time
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-secondary/50 hover:bg-accent border-border'
                        }`}
                      >
                        {pt.time} ({pt.snapshot_count}条/{pt.platforms_covered}平台)
                      </button>
                    ))}
                  </div>

                  {activeTrendPoint && (
                    <div className="rounded-xl border border-border/80 bg-secondary/35 p-3 space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold">
                          时间窗「{activeTrendPoint.time}」真实观测样本（{activeTrendPoint.samples?.length ?? 0} 条预览）
                        </span>
                        <span className="ks-badge bg-card border border-border text-[11px]">
                          {activeTrendPoint.coverage_annotation || `覆盖 ${activeTrendPoint.platforms_covered} 个平台`}
                        </span>
                      </div>
                      {activeTrendPoint.samples && activeTrendPoint.samples.length > 0 ? (
                        <div className="divide-y divide-border/70 max-h-40 overflow-y-auto">
                          {activeTrendPoint.samples.map((sm, idx) => (
                            <div key={`${sm.signal_id}_${idx}`} className="py-1.5 flex items-center justify-between gap-2">
                              <span className="truncate font-medium">{sm.title}</span>
                              <span className="text-[11px] text-muted-foreground shrink-0 tabular-nums">
                                {sm.platform}/{sm.source_board} · {sm.rank ? `第${sm.rank}名` : '无榜位'} ·{' '}
                                {sm.state === 'on_board' ? '在榜' : sm.state === 'off_board' ? '出榜' : '采集失败'}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-muted-foreground">该时间窗暂无可展开样本。</p>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="lg:col-span-5 space-y-4">
              <div className="rounded-xl border border-border/80 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold flex items-center gap-1.5">
                    <Calendar className="w-3.5 h-3.5 text-primary" /> 首轮 6 条起号排期
                  </h3>
                  <Link href="/personas" className="text-xs text-primary hover:underline">
                    生成/调整 →
                  </Link>
                </div>
                {dashboard.schedule.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    尚未生成栏目假设与 6 条排期，可前往「人设项目」一键基于真实素材生成。
                  </p>
                ) : (
                  <div className="space-y-1.5 text-xs">
                    {dashboard.schedule.slice(0, 6).map((ep) => (
                      <div key={ep.episode} className="flex items-center justify-between gap-2 bg-secondary/45 rounded-lg px-3 py-1.5">
                        <span className="font-medium truncate">
                          第{ep.episode}期（W{ep.week} · {ep.pair}）{ep.topic}
                        </span>
                        <span className="text-[11px] text-muted-foreground shrink-0">{ep.variable}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-border/80 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-primary" /> 近期发布与待复盘
                  </h3>
                  <Link href="/kanban" className="text-xs text-primary hover:underline">
                    去复盘看板 →
                  </Link>
                </div>
                {dashboard.pending_reviews.length === 0 ? (
                  <p className="text-xs text-muted-foreground">暂无发布记录。</p>
                ) : (
                  <div className="space-y-1.5 text-xs">
                    {dashboard.pending_reviews.map((p) => (
                      <div key={p.id} className="flex items-center justify-between bg-secondary/45 rounded-lg px-3 py-1.5 gap-2">
                        <span className="truncate font-medium">{p.actual_title}</span>
                        <span className="text-[11px] text-muted-foreground shrink-0">
                          {p.platform} · {GOAL_LABELS[p.primary_goal] || p.primary_goal}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-border/80 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold flex items-center gap-1.5">
                    <Radio className="w-3.5 h-3.5 text-primary" /> 分来源健康状态
                  </h3>
                  <Link href="/settings" className="text-xs text-primary hover:underline">
                    管理数据源 →
                  </Link>
                </div>
                <div className="grid grid-cols-2 gap-1.5 text-xs">
                  {dashboard.source_statuses.map((s) => (
                    <div
                      key={s.id}
                      className="rounded-lg border border-border/75 px-2.5 py-1.5 flex items-center justify-between gap-1 bg-secondary/20"
                      title={s.last_failure_reason || s.display_name}
                    >
                      <span className="truncate text-[11px]">{s.display_name}</span>
                      <span
                        className={`ks-badge shrink-0 text-[10px] ${
                          s.status === 'ready'
                            ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800'
                            : s.status === 'failed'
                            ? 'bg-rose-50 text-rose-800 border border-rose-200 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-800'
                            : s.status === 'offline'
                            ? 'bg-amber-50 text-amber-800 border border-amber-200'
                            : 'bg-secondary text-muted-foreground'
                        }`}
                      >
                        {s.status === 'ready' ? '已刷新' : s.status === 'failed' ? '失败' : s.status === 'offline' ? '离线' : '待巡检'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

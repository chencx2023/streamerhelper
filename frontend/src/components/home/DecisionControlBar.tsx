'use client';

import React from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  ClipboardList,
  Compass,
  RefreshCw,
  SlidersHorizontal,
  UserCheck,
} from 'lucide-react';
import { AccountItem } from '@/components/WorkspaceContext';
import { GOAL_LABELS } from '@/lib/api';
import { DashboardData, DiffSummary, ScanLogItem } from './types';

interface DecisionControlBarProps {
  activeAccount: AccountItem;
  accounts: AccountItem[];
  onSelectAccount: (id: string) => void;
  dashboard: DashboardData | null;
  entryMode: 'rising_opportunity' | 'own_topic' | 'from_past_work';
  setEntryMode: (v: 'rising_opportunity' | 'own_topic' | 'from_past_work') => void;
  customTopic: string;
  setCustomTopic: (v: string) => void;
  pastPublishId: string;
  setPastPublishId: (v: string) => void;
  goal: string;
  setGoal: (v: string) => void;
  budgetMinutes: string;
  setBudgetMinutes: (v: string) => void;
  deadlineMinutes: string;
  setDeadlineMinutes: (v: string) => void;
  loading: boolean;
  onReRecommend: () => void;
  briefPanelOpen: boolean;
  activeBriefId: string | null;
  onToggleBriefPanel: () => void;
  scanning: boolean;
  onManualScan: () => void;
  diffSummary: DiffSummary | null;
  scanLogs: ScanLogItem[];
  children?: React.ReactNode;
}

export function DecisionControlBar(props: DecisionControlBarProps) {
  const {
    activeAccount,
    accounts,
    onSelectAccount,
    dashboard,
    entryMode,
    setEntryMode,
    customTopic,
    setCustomTopic,
    pastPublishId,
    setPastPublishId,
    goal,
    setGoal,
    budgetMinutes,
    setBudgetMinutes,
    deadlineMinutes,
    setDeadlineMinutes,
    loading,
    onReRecommend,
    briefPanelOpen,
    activeBriefId,
    onToggleBriefPanel,
    scanning,
    onManualScan,
    diffSummary,
    scanLogs,
    children,
  } = props;

  return (
    <section className="ks-card p-5 space-y-5">
      {/* Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Compass className="w-4 h-4" />
            </span>
            <h1 className="ks-section-title">今日创作决策台</h1>
          </div>
          <p className="ks-section-desc pl-10">
            先过工时、截止与隐私硬约束，再结合个人实证给出今天最值得拍的可验证方案。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleBriefPanel}
            className={`ks-btn text-xs ${
              briefPanelOpen || activeBriefId
                ? 'bg-primary/10 text-primary border border-primary/30'
                : 'ks-btn-secondary'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5" />
            {activeBriefId ? '本期任务 Brief（已生效）' : '本期任务 Brief'}
          </button>
          <button
            type="button"
            onClick={onManualScan}
            disabled={scanning}
            className="ks-btn-secondary text-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
            {scanning ? '逐源扫描中...' : '手动巡检数据源'}
          </button>
          <Link href="/studio" className="ks-btn-primary text-xs">
            一键进创作台 <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* Subtle Persona Switcher Row */}
      {accounts.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-secondary/45 border border-border/60 px-3.5 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-muted-foreground flex items-center gap-1 mr-1">
              <UserCheck className="w-3.5 h-3.5 text-primary" /> 博主档案
            </span>
            {accounts.map((acc) => {
              const active = acc.id === activeAccount.id;
              return (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => onSelectAccount(acc.id)}
                  className={`px-3 py-1 rounded-lg text-xs transition-all duration-150 ${
                    active
                      ? 'bg-card text-foreground font-semibold shadow-sm border border-border'
                      : 'text-muted-foreground hover:text-foreground hover:bg-card/60'
                  }`}
                >
                  {acc.name}
                  <span className="text-[10px] text-muted-foreground ml-1">· {acc.platform}</span>
                </button>
              );
            })}
          </div>
          <Link href="/personas" className="text-[11px] text-primary hover:underline font-medium shrink-0">
            调整人设 / 五维风格 →
          </Link>
        </div>
      )}

      {/* Constraint Controls Strip */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pt-1">
        <div className="md:col-span-3">
          <label className="block text-[11px] font-medium text-muted-foreground mb-1.5">切入方式</label>
          <select
            value={entryMode}
            onChange={(e) => setEntryMode(e.target.value as typeof entryMode)}
            className="ks-input text-xs h-9 py-1"
          >
            <option value="rising_opportunity">找升温机会 / 已有素材</option>
            <option value="own_topic">带着自己的主题找拍法</option>
            <option value="from_past_work">用旧作品决定下一期</option>
          </select>
        </div>

        <div className="md:col-span-3">
          {entryMode === 'from_past_work' ? (
            <>
              <label className="block text-[11px] font-medium text-muted-foreground mb-1.5">基准旧作品</label>
              <select
                value={pastPublishId}
                onChange={(e) => setPastPublishId(e.target.value)}
                className="ks-input text-xs h-9 py-1"
              >
                {dashboard?.pending_reviews?.length ? (
                  dashboard.pending_reviews.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.actual_title}（{p.platform}）
                    </option>
                  ))
                ) : (
                  <option value="">暂无已发布旧作品（请先在看板登记）</option>
                )}
              </select>
            </>
          ) : (
            <>
              <label className="block text-[11px] font-medium text-muted-foreground mb-1.5">
                {entryMode === 'own_topic' ? '想拍的主题' : '聚焦关键词（可选）'}
              </label>
              <input
                type="text"
                value={customTopic}
                onChange={(e) => setCustomTopic(e.target.value)}
                placeholder="例如：两个 offer 差多少钱 / 同一客户多次填表去重"
                className="ks-input text-xs placeholder:text-[11px] h-9 py-1"
              />
            </>
          )}
        </div>

        <div className="md:col-span-2">
          <label className="block text-[11px] font-medium text-muted-foreground mb-1.5">本期主目标</label>
          <select value={goal} onChange={(e) => setGoal(e.target.value)} className="ks-input text-xs h-9 py-1">
            {Object.entries(GOAL_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-1">
          <label className="block text-[11px] font-medium text-muted-foreground mb-1.5">工时(分)</label>
          <input
            type="number"
            min={5}
            max={600}
            value={budgetMinutes}
            onChange={(e) => setBudgetMinutes(e.target.value)}
            onBlur={() => {
              const n = Number(budgetMinutes);
              if (!budgetMinutes.trim() || Number.isNaN(n) || n < 5) setBudgetMinutes('30');
            }}
            className="ks-input text-xs h-9 py-1 tabular-nums"
          />
        </div>

        <div className="md:col-span-1">
          <label className="block text-[11px] font-medium text-muted-foreground mb-1.5">截止(分)</label>
          <input
            type="number"
            min={5}
            placeholder="不限"
            value={deadlineMinutes}
            onChange={(e) => setDeadlineMinutes(e.target.value)}
            className="ks-input text-xs h-9 py-1 tabular-nums"
          />
        </div>

        <div className="md:col-span-2 flex items-end">
          <button
            type="button"
            onClick={onReRecommend}
            disabled={loading}
            className="ks-btn-primary w-full h-9 text-xs"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            {loading ? '计算中...' : '按当前条件重排'}
          </button>
        </div>
      </div>

      {/* Collapsible Brief Drawer Slot */}
      {children}

      {/* Live Before/After Diff Banner */}
      {diffSummary && (
        <div className="ks-animate-in rounded-xl bg-secondary/55 border border-border p-3.5 text-xs space-y-2">
          <div className="font-semibold text-foreground">
            条件变动对比（{diffSummary.changed_condition}）：
          </div>
          {diffSummary.diffs.length === 0 ? (
            <div className="text-muted-foreground">
              当前条件下首选结构未变化，可尝试切换目标或缩短工时至 20 分钟观察约束反转。
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {diffSummary.diffs.map((d, i) => (
                <div key={i} className="rounded-lg bg-card border border-border/80 px-3 py-2">
                  <div className="text-[10px] text-muted-foreground mb-0.5">{d.field}</div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="line-through text-muted-foreground">{d.before}</span>
                    <span className="font-semibold text-primary">→ {d.after}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SSE Live Scan Progress */}
      {scanLogs.length > 0 && (
        <div className="ks-animate-in rounded-xl border border-border bg-secondary/35 p-3.5 text-xs space-y-2">
          <div className="font-medium text-foreground">本次逐源巡检进度（实时流）</div>
          <div className="flex flex-wrap gap-1.5">
            {scanLogs.map((l, idx) => (
              <span
                key={idx}
                className={`ks-badge border ${
                  l.status === 'ok'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800'
                    : l.status === 'offline'
                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                    : 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-200 dark:border-rose-800'
                }`}
                title={l.error || ''}
              >
                {l.display_name || l.source_id}：{l.status === 'ok' ? `可用 ${l.usable_count ?? 0}` : l.status}
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

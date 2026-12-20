'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  FileSpreadsheet,
  FolderKanban,
  GitBranch,
  History,
  Plus,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useWorkspace } from '@/components/WorkspaceContext';
import { apiFetch, GOAL_LABELS } from '@/lib/api';

interface KanbanCard {
  id: string;
  account_id?: string | null;
  title: string;
  column_status: 'idea' | 'to_shoot' | 'in_production' | 'published_review';
  platform: string;
  primary_goal: string;
  hypothesis: string;
  control_reference: string;
  changed_variable: string;
  publish_count: number;
}

interface PublishItem {
  id: string;
  account_id?: string | null;
  actual_title: string;
  platform: string;
  format_type: string;
  promotion_type: string;
  primary_goal: string;
  attribution_scope: string;
  publish_date: string;
  persona_snapshot: {
    name?: string;
    platform?: string;
    handle?: string;
    target_audience?: string;
    value_promise?: string;
    primary_goal?: string;
    camera_privacy_limits?: string;
    style_sliders?: Record<string, number>;
    snapshot_at?: string;
  };
  snapshots: Array<{
    window_label: string;
    status: string;
    views: number | null;
    followers_per_1k_views: number | null;
    saves_per_1k_views: number | null;
    flags?: string[];
  }>;
}

interface CompareResult {
  goal: string;
  window_label: string;
  comparable_organic_count: number;
  baseline_median: number | null;
  baseline_note: string;
  suggest_reverify: boolean;
  winner: { publish_id: string; actual_title: string; primary_metric_value: number | null; primary_metric_label: string } | null;
  ranked_organic: Array<{
    publish_id: string;
    actual_title: string;
    primary_metric_label: string;
    primary_metric_value: number | null;
    attribution_scope: string;
    computed: { views: number | null; followers_per_1k_views: number | null; saves_per_1k_views: number | null; flags?: string[] };
  }>;
}

const COLUMNS: Array<{ key: KanbanCard['column_status']; label: string; dot: string }> = [
  { key: 'idea', label: '灵感储备', dot: 'bg-stone-400' },
  { key: 'to_shoot', label: '待拍摄', dot: 'bg-primary' },
  { key: 'in_production', label: '制作中', dot: 'bg-amber-500' },
  { key: 'published_review', label: '已发布复盘', dot: 'bg-emerald-500' },
];

export default function KanbanPage() {
  const { activeProjectId, activeAccountId, activeAccount, accounts, setActiveAccountId, toast } = useWorkspace();

  const [cards, setCards] = useState<KanbanCard[]>([]);
  const [publishes, setPublishes] = useState<PublishItem[]>([]);
  const [evalSummary, setEvalSummary] = useState<{
    total_recommendations: number;
    adopted_count: number;
    published_count: number;
    avg_decision_minutes: number | null;
    zero_to_one_milestone_achieved: boolean;
    milestone_note: string;
  } | null>(null);

  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<string | null>(null);

  const [newTitle, setNewTitle] = useState('');
  const [newHypo, setNewHypo] = useState('');

  const [publishingCard, setPublishingCard] = useState<KanbanCard | null>(null);
  const [pubTitle, setPubTitle] = useState('');
  const [pubPlatform, setPubPlatform] = useState('抖音');
  const [pubGoal, setPubGoal] = useState('followers');
  const [pubScope, setPubScope] = useState<'per_video' | 'account_level' | 'unknown'>('per_video');

  const [metricPubId, setMetricPubId] = useState('');
  const [metricWindow, setMetricWindow] = useState<'24h' | '72h' | '7d' | '30d'>('72h');
  const [metricComplete, setMetricComplete] = useState(true);
  const [metricViews, setMetricViews] = useState('');
  const [metricFollowers, setMetricFollowers] = useState('');
  const [metricSaves, setMetricSaves] = useState('');
  const [metricCsvText, setMetricCsvText] = useState(
    'window_label,views,new_followers,saves,is_window_complete\n24h,3200,11,145,true\n72h,10000,30,420,true'
  );
  const [showMetricCsv, setShowMetricCsv] = useState(false);

  const [cmpGoal, setCmpGoal] = useState('followers');
  const [cmpWindow, setCmpWindow] = useState('72h');
  const [cmpAttribution, setCmpAttribution] = useState<string>('');
  const [compareData, setCompareData] = useState<CompareResult | null>(null);
  const [diagnosis, setDiagnosis] = useState<{
    publish_id: string;
    known_phenomena: string;
    alternative_explanations: string;
    next_single_change: string;
  } | null>(null);
  const [nextVarInput, setNextVarInput] = useState('');
  const [viewingSnapshotPub, setViewingSnapshotPub] = useState<PublishItem | null>(null);

  useEffect(() => {
    setMetricPubId('');
    setDiagnosis(null);
    setNextVarInput('');
    setViewingSnapshotPub(null);
    setCompareData(null);
  }, [activeProjectId]);

  const loadAll = useCallback(async () => {
    if (!activeProjectId) return;
    try {
      const [k, p, ev] = await Promise.all([
        apiFetch<KanbanCard[]>(`/api/projects/${activeProjectId}/kanban`),
        apiFetch<PublishItem[]>(`/api/projects/${activeProjectId}/publishes`),
        apiFetch<NonNullable<typeof evalSummary>>(`/api/projects/${activeProjectId}/eval/summary`),
      ]);
      setCards(k);
      setPublishes(p);
      setEvalSummary(ev);
      setMetricPubId((prev) => (prev && p.some((item) => item.id === prev) ? prev : p[0]?.id || ''));
    } catch (e) {
      toast(e instanceof Error ? e.message : '加载看板失败', 'error');
    }
  }, [activeProjectId, toast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const loadComparison = useCallback(async () => {
    if (!activeProjectId || !activeAccountId) return;
    try {
      const qs = new URLSearchParams({ account_id: activeAccountId, goal: cmpGoal, window_label: cmpWindow });
      if (cmpAttribution) qs.set('attribution_override', cmpAttribution);
      const res = await apiFetch<CompareResult>(`/api/projects/${activeProjectId}/review/compare?${qs.toString()}`);
      setCompareData(res);
    } catch {
      setCompareData(null);
    }
  }, [activeProjectId, activeAccountId, cmpGoal, cmpWindow, cmpAttribution]);

  useEffect(() => {
    void loadComparison();
  }, [loadComparison]);

  const handleCreateCard = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || !activeAccountId || !newTitle.trim()) return;
    try {
      await apiFetch(`/api/projects/${activeProjectId}/kanban`, {
        method: 'POST',
        body: JSON.stringify({
          account_id: activeAccountId,
          title: newTitle,
          hypothesis: newHypo,
          column_status: 'idea',
        }),
      });
      setNewTitle('');
      setNewHypo('');
      toast('已加入看板灵感储备列', 'success');
      void loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : '新增看板任务失败', 'error');
    }
  };

  const moveCard = async (cardId: string, nextStatus: KanbanCard['column_status']) => {
    if (!activeProjectId) return;
    try {
      await apiFetch(`/api/projects/${activeProjectId}/kanban/${cardId}/move`, {
        method: 'PATCH',
        body: JSON.stringify({ column_status: nextStatus, position: 0 }),
      });
      void loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : '移动卡片失败', 'error');
    }
  };

  const handleDeleteCard = async (cardId: string) => {
    if (!activeProjectId) return;
    try {
      await apiFetch(`/api/projects/${activeProjectId}/kanban/${cardId}`, { method: 'DELETE' });
      toast('已移除看板任务', 'info');
      void loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : '删除卡片失败', 'error');
    }
  };

  const handleCreatePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || !activeAccountId || !pubTitle.trim()) return;
    try {
      const res = await apiFetch<{ id: string }>(`/api/projects/${activeProjectId}/publishes`, {
        method: 'POST',
        body: JSON.stringify({
          account_id: activeAccountId,
          kanban_item_id: publishingCard?.id || null,
          platform: pubPlatform,
          actual_title: pubTitle,
          primary_goal: pubGoal,
          attribution_scope: pubScope,
        }),
      });
      setPublishingCard(null);
      setPubTitle('');
      setMetricPubId(res.id);
      toast('已登记发布记录并冻结当前博主档案快照', 'success');
      await loadAll();
      await loadComparison();
    } catch (err) {
      toast(err instanceof Error ? err.message : '登记发布失败', 'error');
    }
  };

  const handleSaveMetrics = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || !metricPubId) return;
    try {
      await apiFetch(`/api/projects/${activeProjectId}/publishes/${metricPubId}/snapshots`, {
        method: 'POST',
        body: JSON.stringify({
          window_label: metricWindow,
          is_window_complete: metricComplete,
          views: metricViews === '' ? null : Number(metricViews),
          new_followers: metricFollowers === '' ? null : Number(metricFollowers),
          saves: metricSaves === '' ? null : Number(metricSaves),
        }),
      });
      toast(`已保存 ${metricWindow} 指标快照`, 'success');
      await loadAll();
      await loadComparison();
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存指标快照失败', 'error');
    }
  };

  const handleImportMetricsCsv = async () => {
    if (!activeProjectId || !metricPubId || !metricCsvText.trim()) return;
    try {
      const res = await apiFetch<{ imported_windows: number }>(
        `/api/projects/${activeProjectId}/publishes/${metricPubId}/snapshots/import-csv`,
        {
          method: 'POST',
          body: JSON.stringify({ csv_text: metricCsvText }),
        }
      );
      toast(`已通过 CSV 批量导入 ${res.imported_windows} 个时间窗指标快照`, 'success');
      await loadAll();
      await loadComparison();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'CSV 批量导入失败', 'error');
    }
  };

  const handleLoadDiagnosis = async (pubId: string) => {
    if (!activeProjectId) return;
    try {
      const res = await apiFetch<NonNullable<typeof diagnosis>>(
        `/api/projects/${activeProjectId}/review/${pubId}/diagnosis?window_label=${cmpWindow}`
      );
      setDiagnosis(res);
      setNextVarInput(res.next_single_change || '');
      return res;
    } catch (err) {
      toast(err instanceof Error ? err.message : '加载复盘诊断失败', 'error');
      return undefined;
    }
  };

  const handleCreateNextTask = async (pubId: string, explicitVariable?: string) => {
    if (!activeProjectId) return;
    try {
      let variable = (explicitVariable || '').trim();
      if (!variable) {
        if (diagnosis && diagnosis.publish_id === pubId && nextVarInput.trim()) {
          variable = nextVarInput.trim();
        } else {
          const diag = await handleLoadDiagnosis(pubId);
          variable = (diag?.next_single_change || '').trim();
        }
      }
      if (!variable) {
        toast('请填写下一轮单一改动变量', 'error');
        return;
      }
      await apiFetch(`/api/projects/${activeProjectId}/review/${pubId}/next-task`, {
        method: 'POST',
        body: JSON.stringify({ changed_variable: variable }),
      });
      toast(`已按复盘诊断变量创建下一轮实验任务：${variable.slice(0, 28)}`, 'success');
      void loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : '创建下一轮任务失败', 'error');
    }
  };

  const otherAccountsWithPublishes = accounts.filter(
    (a) => a.id !== activeAccountId && publishes.some((p) => p.account_id === a.id)
  );

  return (
    <div className="space-y-5">
      {/* Header + Quick Add Toolbar */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <FolderKanban className="w-4 h-4" />
            </span>
            <h1 className="ks-section-title">排期看板、发布快照与对照复盘</h1>
          </div>
          <p className="ks-section-desc pl-10">
            拖拽或按钮流转状态；发布即冻结博主档案快照；同口径自然中位数对照，一键开下一轮单变量实验。
          </p>
        </div>

        <form onSubmit={handleCreateCard} className="flex flex-wrap items-center gap-2">
          <input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="快速新增看板选题..." className="ks-input text-xs w-48 sm:w-52 h-9" />
          <input value={newHypo} onChange={(e) => setNewHypo(e.target.value)} placeholder="可证伪假设（可选）" className="ks-input text-xs w-44 h-9" />
          <button type="submit" disabled={!activeAccountId} className="ks-btn-primary text-xs h-9 shrink-0">
            <Plus className="w-3.5 h-3.5" /> 新增任务
          </button>
        </form>
      </div>

      {/* Eval Milestone Strip */}
      {evalSummary && (
        <div className="ks-card px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <CheckCircle2 className={`w-4 h-4 shrink-0 ${evalSummary.zero_to_one_milestone_achieved ? 'text-emerald-600' : 'text-muted-foreground'}`} />
            <span className="font-medium text-foreground">{evalSummary.milestone_note}</span>
          </div>
          <div className="flex flex-wrap gap-4 text-muted-foreground tabular-nums">
            <span>累计推荐 <strong className="text-foreground">{evalSummary.total_recommendations}</strong></span>
            <span>已采纳 <strong className="text-foreground">{evalSummary.adopted_count}</strong></span>
            <span>已发布 <strong className="text-foreground">{evalSummary.published_count}</strong></span>
            <span>
              平均决策耗时{' '}
              <strong className="text-foreground">
                {evalSummary.avg_decision_minutes !== null ? `${evalSummary.avg_decision_minutes} 分钟` : '待采集'}
              </strong>
            </span>
          </div>
        </div>
      )}

      {/* 4-Column Kanban Board */}
      <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {COLUMNS.map((col, colIdx) => {
          const colCards = cards.filter((c) => c.column_status === col.key);
          const isDropTarget = dragOverCol === col.key;
          return (
            <div
              key={col.key}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverCol(col.key);
              }}
              onDragLeave={() => setDragOverCol((prev) => (prev === col.key ? null : prev))}
              onDrop={() => {
                setDragOverCol(null);
                if (dragId) {
                  void moveCard(dragId, col.key);
                  setDragId(null);
                }
              }}
              className={`rounded-xl border p-3.5 space-y-3 min-h-[260px] transition-colors ${
                isDropTarget
                  ? 'border-primary bg-primary/[0.04]'
                  : 'border-border/80 bg-secondary/35'
              }`}
            >
              <div className="flex items-center justify-between pb-2 border-b border-border/75">
                <h2 className="text-xs font-semibold flex items-center gap-2 text-foreground">
                  <span className={`w-2 h-2 rounded-full ${col.dot}`} />
                  {col.label}
                </h2>
                <span className="ks-badge bg-card border border-border/80 tabular-nums">{colCards.length}</span>
              </div>
              <div className="space-y-2.5">
                {colCards.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-border/80 py-8 text-center text-[11px] text-muted-foreground/75">
                    拖放或流转卡片至此
                  </div>
                ) : (
                  colCards.map((c) => (
                    <div
                      key={c.id}
                      draggable
                      onDragStart={() => setDragId(c.id)}
                      onDragEnd={() => {
                        setDragId(null);
                        setDragOverCol(null);
                      }}
                      className="ks-card-interactive p-3.5 space-y-2 text-xs cursor-grab active:cursor-grabbing"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="font-semibold text-[13px] leading-snug text-foreground">{c.title}</div>
                        <button
                          type="button"
                          onClick={() => handleDeleteCard(c.id)}
                          className="text-muted-foreground/60 hover:text-rose-600 p-0.5 shrink-0 transition-colors"
                          aria-label="删除看板任务"
                          title="删除任务"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-1 text-[10px]">
                        <span className="ks-badge bg-secondary text-muted-foreground py-0">{c.platform}</span>
                        <span className="ks-badge bg-secondary/60 text-muted-foreground py-0">
                          {GOAL_LABELS[c.primary_goal] || c.primary_goal}
                        </span>
                        {c.publish_count > 0 && (
                          <span className="ks-badge bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800 py-0">
                            已发布 {c.publish_count} 次
                          </span>
                        )}
                      </div>
                      {c.hypothesis && <p className="text-muted-foreground line-clamp-2 leading-relaxed">假设：{c.hypothesis}</p>}
                      {c.changed_variable && (
                        <div className="text-[11px] text-primary flex items-start gap-1 leading-snug">
                          <GitBranch className="w-3 h-3 shrink-0 mt-0.5" />
                          <span>单变量：{c.changed_variable}</span>
                        </div>
                      )}
                      {c.control_reference && (
                        <div className="text-[11px] text-muted-foreground truncate" title={c.control_reference}>
                          {c.control_reference}
                        </div>
                      )}
                      <div className="flex items-center justify-between pt-2 border-t border-border/70 gap-1">
                        <div className="flex gap-0.5">
                          {colIdx > 0 && (
                            <button
                              type="button"
                              onClick={() => moveCard(c.id, COLUMNS[colIdx - 1].key)}
                              className="ks-btn-ghost p-1"
                              aria-label={`移至${COLUMNS[colIdx - 1].label}`}
                              title={`移至${COLUMNS[colIdx - 1].label}`}
                            >
                              <ArrowLeft className="w-3.5 h-3.5" />
                            </button>
                          )}
                          {colIdx < COLUMNS.length - 1 && (
                            <button
                              type="button"
                              onClick={() => moveCard(c.id, COLUMNS[colIdx + 1].key)}
                              className="ks-btn-ghost p-1"
                              aria-label={`移至${COLUMNS[colIdx + 1].label}`}
                              title={`移至${COLUMNS[colIdx + 1].label}`}
                            >
                              <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setPublishingCard(c);
                            setPubTitle(c.title);
                            setPubPlatform(c.platform || '抖音');
                            setPubGoal(c.primary_goal || activeAccount?.primary_goal || 'followers');
                          }}
                          className="ks-btn-secondary py-1 px-2.5 text-[11px]"
                        >
                          <Send className="w-3 h-3" /> {c.publish_count > 0 ? '再记发布' : '记发布'}
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          );
        })}
      </section>

      {/* Publish Record Modal */}
      {publishingCard && (
        <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleCreatePublish} className="ks-animate-in ks-card p-5 max-w-md w-full space-y-3.5 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-sm">登记发布记录（冻结此刻档案快照）</h3>
              <button type="button" onClick={() => setPublishingCard(null)} className="ks-btn-ghost p-1" aria-label="关闭">
                <X className="w-4 h-4" />
              </button>
            </div>
            <input value={pubTitle} onChange={(e) => setPubTitle(e.target.value)} placeholder="实际采用的发布标题" className="ks-input text-xs" required />
            <div className="grid grid-cols-2 gap-2.5">
              <select value={pubPlatform} onChange={(e) => setPubPlatform(e.target.value)} className="ks-input text-xs">
                <option value="抖音">抖音</option>
                <option value="小红书">小红书</option>
                <option value="B站">B站</option>
              </select>
              <select value={pubGoal} onChange={(e) => setPubGoal(e.target.value)} className="ks-input text-xs">
                {Object.entries(GOAL_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
            <select value={pubScope} onChange={(e) => setPubScope(e.target.value as typeof pubScope)} className="ks-input text-xs">
              <option value="per_video">单条视频可归因数据</option>
              <option value="account_level">仅账号日总增粉（取消单条归因）</option>
              <option value="unknown">无追踪链路（记未知）</option>
            </select>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setPublishingCard(null)} className="ks-btn-secondary text-xs">取消</button>
              <button type="submit" className="ks-btn-primary text-xs">确认登记发布</button>
            </div>
          </form>
        </div>
      )}

      {/* Review Comparator & Metrics Entry */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Record Metric Snapshot */}
        <div className="lg:col-span-4 ks-card p-5 space-y-3 text-xs h-fit">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">录入发布后多窗口指标快照</h2>
            <button
              type="button"
              onClick={() => setShowMetricCsv((v) => !v)}
              className="ks-btn-ghost py-1 px-2 text-[11px]"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> {showMetricCsv ? '手填模式' : 'CSV 批量导入'}
            </button>
          </div>
          <p className="text-[11px] text-muted-foreground leading-relaxed">
            留空表示未知（与 0 严格区分）；窗口未满请取消勾选，系统标为「观察中」。
          </p>
          <select value={metricPubId} onChange={(e) => setMetricPubId(e.target.value)} className="ks-input text-xs">
            <option value="">选择发布记录...</option>
            {publishes.map((p) => (
              <option key={p.id} value={p.id}>{p.actual_title}</option>
            ))}
          </select>

          {showMetricCsv ? (
            <div className="space-y-2.5">
              <div className="text-[11px] text-muted-foreground">
                支持列：window_label(24h/72h/7d/30d), views, new_followers, saves, is_window_complete
              </div>
              <textarea
                rows={4}
                value={metricCsvText}
                onChange={(e) => setMetricCsvText(e.target.value)}
                className="ks-input font-mono text-[11px]"
              />
              <button
                type="button"
                disabled={!metricPubId}
                onClick={handleImportMetricsCsv}
                className="ks-btn-primary w-full text-xs"
              >
                执行 CSV 批量导入快照
              </button>
            </div>
          ) : (
            <form onSubmit={handleSaveMetrics} className="space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                <select value={metricWindow} onChange={(e) => setMetricWindow(e.target.value as typeof metricWindow)} className="ks-input text-xs">
                  <option value="24h">24 小时窗口</option>
                  <option value="72h">72 小时窗口</option>
                  <option value="7d">7 天窗口</option>
                  <option value="30d">30 天长尾窗口</option>
                </select>
                <label className="flex items-center gap-1.5 text-muted-foreground cursor-pointer">
                  <input type="checkbox" checked={metricComplete} onChange={(e) => setMetricComplete(e.target.checked)} className="rounded accent-primary" />
                  观察窗已满
                </label>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input type="number" value={metricViews} onChange={(e) => setMetricViews(e.target.value)} placeholder="播放量" className="ks-input text-xs tabular-nums" />
                <input type="number" value={metricFollowers} onChange={(e) => setMetricFollowers(e.target.value)} placeholder="新增关注" className="ks-input text-xs tabular-nums" />
                <input type="number" value={metricSaves} onChange={(e) => setMetricSaves(e.target.value)} placeholder="收藏数" className="ks-input text-xs tabular-nums" />
              </div>
              <button type="submit" disabled={!metricPubId} className="ks-btn-primary w-full text-xs">保存指标快照</button>
            </form>
          )}
        </div>

        {/* Right: Dynamic Goal/Attribution Review Comparator */}
        <div className="lg:col-span-8 ks-card p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-primary" /> 同口径复盘对照
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="复盘对比目标" value={cmpGoal} onChange={(e) => setCmpGoal(e.target.value)} className="ks-input text-xs w-36 py-1 h-8">
                {Object.entries(GOAL_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>目标：{v}</option>
                ))}
              </select>
              <select aria-label="复盘观察窗口" value={cmpWindow} onChange={(e) => setCmpWindow(e.target.value)} className="ks-input text-xs w-24 py-1 h-8">
                <option value="24h">24h 窗</option>
                <option value="72h">72h 窗</option>
                <option value="7d">7d 窗</option>
                <option value="30d">30d 窗</option>
              </select>
              <select aria-label="复盘归因口径" value={cmpAttribution} onChange={(e) => setCmpAttribution(e.target.value)} className="ks-input text-xs w-44 py-1 h-8">
                <option value="">归因：按发布记录原口径</option>
                <option value="per_video">强制：单条可归因</option>
                <option value="account_level">切换：账号级日增粉(消归因)</option>
              </select>
            </div>
          </div>

          {compareData && (
            <div className="space-y-3">
              <div className="rounded-xl bg-secondary/45 border border-border/70 p-3 text-muted-foreground leading-relaxed">
                {compareData.baseline_note}
                {compareData.winner && (
                  <span className="ml-2 text-primary font-semibold">
                    当前目标下优胜样本：《{compareData.winner.actual_title}》（{compareData.winner.primary_metric_label} = {compareData.winner.primary_metric_value}）
                  </span>
                )}
              </div>

              {compareData.ranked_organic.length === 0 && otherAccountsWithPublishes.length > 0 && (
                <div className="rounded-xl border border-dashed border-border p-4 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span>当前账号「{activeAccount?.name}」暂无 {cmpWindow} 发布样本，可一键切换查看已有复盘样本的账号：</span>
                  <div className="flex flex-wrap gap-1.5">
                    {otherAccountsWithPublishes.map((a) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => setActiveAccountId(a.id)}
                        className="ks-btn-secondary py-1 px-2.5 text-[11px]"
                      >
                        切换至 {a.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {compareData.ranked_organic.length > 0 && (
                <div className="overflow-x-auto rounded-xl border border-border/75">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b bg-secondary/40 text-muted-foreground">
                      <tr>
                        <th className="p-2.5 font-medium">发布作品</th>
                        <th className="p-2.5 font-medium">播放量</th>
                        <th className="p-2.5 font-medium">每千播涨粉</th>
                        <th className="p-2.5 font-medium">当前目标值</th>
                        <th className="p-2.5 font-medium">操作</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/70">
                      {compareData.ranked_organic.map((row) => {
                        const pubObj = publishes.find((p) => p.id === row.publish_id);
                        return (
                          <tr key={row.publish_id} className="hover:bg-secondary/20 transition-colors">
                            <td className="p-2.5 font-medium text-foreground">{row.actual_title}</td>
                            <td className="p-2.5 tabular-nums">{row.computed.views ?? '未知'}</td>
                            <td className="p-2.5 tabular-nums">{row.computed.followers_per_1k_views ?? '无单条归因'}</td>
                            <td className="p-2.5 font-mono font-semibold text-primary tabular-nums">
                              {row.primary_metric_value ?? '未知'}
                            </td>
                            <td className="p-2.5 flex flex-wrap gap-1.5">
                              {pubObj && (
                                <button
                                  type="button"
                                  onClick={() => setViewingSnapshotPub(pubObj)}
                                  className="ks-btn-ghost py-1 px-2 text-[11px]"
                                  title="查看发布时冻结的不可变档案快照"
                                >
                                  <History className="w-3 h-3" /> 档案快照
                                </button>
                              )}
                              <button type="button" onClick={() => handleLoadDiagnosis(row.publish_id)} className="ks-btn-secondary py-1 px-2 text-[11px]">
                                复盘诊断
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCreateNextTask(row.publish_id)}
                                className="ks-btn-primary py-1 px-2 text-[11px]"
                              >
                                <Sparkles className="w-3 h-3" /> 建下一轮实验
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {diagnosis && (
            <div className="ks-animate-in rounded-xl border border-primary/30 bg-primary/[0.04] p-4 space-y-2.5">
              <div className="font-semibold text-sm text-foreground">复盘结构化结论（已知现象 / 替代解释 / 下一条只改什么）</div>
              <p className="leading-relaxed"><strong>已知现象：</strong>{diagnosis.known_phenomena}</p>
              <p className="leading-relaxed"><strong>替代解释：</strong>{diagnosis.alternative_explanations}</p>
              <div className="space-y-2 pt-2 border-t border-border/75">
                <label className="block font-semibold text-primary">下一条只改的一个变量（可基于诊断建议微调）：</label>
                <div className="flex flex-wrap gap-2">
                  <input
                    value={nextVarInput}
                    onChange={(e) => setNextVarInput(e.target.value)}
                    className="ks-input text-xs flex-1 min-w-[200px] bg-card"
                  />
                  <button
                    type="button"
                    onClick={() => handleCreateNextTask(diagnosis.publish_id, nextVarInput)}
                    className="ks-btn-primary text-xs shrink-0"
                  >
                    <Sparkles className="w-3.5 h-3.5" /> 按此变量建下一轮任务
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Frozen Persona Snapshot Modal */}
      {viewingSnapshotPub && (
        <div className="fixed inset-0 z-50 bg-black/45 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="ks-animate-in ks-card p-5 max-w-lg w-full space-y-3.5 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-sm flex items-center gap-2">
                <History className="w-4 h-4 text-primary" /> 发布时刻冻结的博主档案快照（不可变）
              </h3>
              <button type="button" onClick={() => setViewingSnapshotPub(null)} className="ks-btn-ghost p-1" aria-label="关闭快照">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="rounded-xl bg-secondary/45 p-3 text-muted-foreground">
              作品：《{viewingSnapshotPub.actual_title}》 · 平台：{viewingSnapshotPub.platform} · 冻结时间：{viewingSnapshotPub.persona_snapshot.snapshot_at || viewingSnapshotPub.publish_date}
            </div>
            <div className="space-y-1.5 leading-relaxed">
              <div><strong>当时账号名：</strong>{viewingSnapshotPub.persona_snapshot.name || '-'}</div>
              <div><strong>当时服务受众：</strong>{viewingSnapshotPub.persona_snapshot.target_audience || '-'}</div>
              <div><strong>当时价值承诺：</strong>{viewingSnapshotPub.persona_snapshot.value_promise || '-'}</div>
              <div><strong>当时主目标：</strong>{GOAL_LABELS[viewingSnapshotPub.persona_snapshot.primary_goal || ''] || viewingSnapshotPub.persona_snapshot.primary_goal || '-'}</div>
              <div><strong>当时出镜限制：</strong>{viewingSnapshotPub.persona_snapshot.camera_privacy_limits || '-'}</div>
              {viewingSnapshotPub.persona_snapshot.style_sliders && (
                <div>
                  <strong>当时五维权重：</strong>
                  共鸣 {viewingSnapshotPub.persona_snapshot.style_sliders.empathy ?? '-'} / 犀利 {viewingSnapshotPub.persona_snapshot.style_sliders.sharpness ?? '-'} / 荒诞 {viewingSnapshotPub.persona_snapshot.style_sliders.absurdity ?? '-'} / 思辨 {viewingSnapshotPub.persona_snapshot.style_sliders.reflection ?? '-'} / 实操 {viewingSnapshotPub.persona_snapshot.style_sliders.practicality ?? '-'}
                </div>
              )}
            </div>
            <p className="text-[11px] text-muted-foreground border-t border-border/75 pt-2.5">
              说明：该快照在登记发布时冻结落库，后续在「人设项目」修改博主档案绝不会篡改历史发布归因记录。
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

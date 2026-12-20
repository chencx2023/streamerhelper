'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  FileSpreadsheet,
  GitBranch,
  History,
  Plus,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import { useWorkspace } from '@/components/WorkspaceContext';
import { apiFetch, GOAL_LABELS } from '@/lib/api';

interface KanbanCard {
  id: string;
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

const COLUMNS: Array<{ key: KanbanCard['column_status']; label: string }> = [
  { key: 'idea', label: '灵感储备' },
  { key: 'to_shoot', label: '待拍摄' },
  { key: 'in_production', label: '制作中' },
  { key: 'published_review', label: '已发布复盘' },
];

export default function KanbanPage() {
  const { activeProjectId, activeAccountId, toast } = useWorkspace();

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

  // Drag state
  const [dragId, setDragId] = useState<string | null>(null);

  // Create Kanban card
  const [newTitle, setNewTitle] = useState('');
  const [newHypo, setNewHypo] = useState('');

  // Publish & Metrics modal/forms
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

  // Review comparator (Example 4 interactive goal + attribution reversal!)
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

  // Clear project-scoped transient UI state on project switch (strict client isolation)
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">排期看板、发布快照与对照复盘</h1>
          <p className="text-xs text-muted-foreground">
            支持拖拽与键盘按钮流转；发布时冻结档案快照；复盘按同口径自然中位数对照，一键开启下一轮单变量实验。
          </p>
        </div>

        <form onSubmit={handleCreateCard} className="flex flex-wrap items-center gap-2">
          <input value={newTitle} onChange={(e) => setNewTitle(e.target.value)} placeholder="快速新增看板选题..." className="ks-input text-xs w-52" />
          <input value={newHypo} onChange={(e) => setNewHypo(e.target.value)} placeholder="可证伪假设（可选）" className="ks-input text-xs w-48" />
          <button type="submit" disabled={!activeAccountId} className="ks-btn-primary text-xs">
            <Plus className="w-3.5 h-3.5" /> 新增任务
          </button>
        </form>
      </div>

      {/* Eval Milestone Strip */}
      {evalSummary && (
        <div className="ks-card p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2">
            <CheckCircle2 className={`w-4 h-4 ${evalSummary.zero_to_one_milestone_achieved ? 'text-emerald-600' : 'text-muted-foreground'}`} />
            <span className="font-medium">{evalSummary.milestone_note}</span>
          </div>
          <div className="flex flex-wrap gap-4 text-muted-foreground">
            <span>累计推荐：{evalSummary.total_recommendations}</span>
            <span>已采纳：{evalSummary.adopted_count}</span>
            <span>已发布：{evalSummary.published_count}</span>
            <span>平均决策耗时：{evalSummary.avg_decision_minutes !== null ? `${evalSummary.avg_decision_minutes} 分钟` : '待采集'}</span>
          </div>
        </div>
      )}

      {/* 4-Column Kanban Board */}
      <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
        {COLUMNS.map((col, colIdx) => {
          const colCards = cards.filter((c) => c.column_status === col.key);
          return (
            <div
              key={col.key}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => {
                if (dragId) {
                  void moveCard(dragId, col.key);
                  setDragId(null);
                }
              }}
              className="ks-card p-3 space-y-2.5 min-h-[260px] bg-secondary/20"
            >
              <div className="flex items-center justify-between border-b pb-2">
                <h2 className="text-sm font-semibold">{col.label}</h2>
                <span className="ks-badge bg-card border">{colCards.length}</span>
              </div>
              <div className="space-y-2">
                {colCards.map((c) => (
                  <div
                    key={c.id}
                    draggable
                    onDragStart={() => setDragId(c.id)}
                    className="rounded-md border bg-card p-2.5 shadow-sm space-y-1.5 text-xs cursor-grab"
                  >
                    <div className="font-medium text-sm leading-snug">{c.title}</div>
                    {c.hypothesis && <p className="text-muted-foreground line-clamp-2">假设：{c.hypothesis}</p>}
                    {c.changed_variable && (
                      <div className="text-[11px] text-primary flex items-center gap-1">
                        <GitBranch className="w-3 h-3 shrink-0" /> 单变量：{c.changed_variable}
                      </div>
                    )}
                    {c.control_reference && (
                      <div className="text-[11px] text-muted-foreground truncate" title={c.control_reference}>
                        {c.control_reference}
                      </div>
                    )}
                    <div className="flex items-center justify-between pt-1.5 border-t gap-1">
                      <div className="flex gap-1">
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
                        }}
                        className="ks-btn-secondary py-0.5 px-2 text-[11px]"
                      >
                        <Send className="w-3 h-3" /> 记发布
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </section>

      {/* Publish Record Modal */}
      {publishingCard && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleCreatePublish} className="ks-card p-5 max-w-md w-full space-y-3 text-xs">
            <h3 className="font-semibold text-sm">登记发布记录（自动冻结此刻档案快照）</h3>
            <input value={pubTitle} onChange={(e) => setPubTitle(e.target.value)} placeholder="实际采用的发布标题" className="ks-input text-xs" required />
            <div className="grid grid-cols-2 gap-2">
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
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setPublishingCard(null)} className="ks-btn-secondary text-xs">取消</button>
              <button type="submit" className="ks-btn-primary text-xs">确认登记发布</button>
            </div>
          </form>
        </div>
      )}

      {/* Review Comparator & Metrics Entry */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Record Metric Snapshot (Manual + CSV Batch Import) */}
        <div className="lg:col-span-4 ks-card p-4 space-y-3 text-xs h-fit">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">录入发布后多窗口指标快照</h2>
            <button
              type="button"
              onClick={() => setShowMetricCsv((v) => !v)}
              className="ks-btn-ghost py-0.5 px-2 text-[11px]"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" /> {showMetricCsv ? '手填模式' : 'CSV 批量导入'}
            </button>
          </div>
          <p className="text-[11px] text-muted-foreground">留空表示未知（与 0 严格区分）；窗口未满请取消勾选，系统标为「观察中」。</p>
          <select value={metricPubId} onChange={(e) => setMetricPubId(e.target.value)} className="ks-input text-xs">
            <option value="">选择发布记录...</option>
            {publishes.map((p) => (
              <option key={p.id} value={p.id}>{p.actual_title}</option>
            ))}
          </select>

          {showMetricCsv ? (
            <div className="space-y-2">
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
            <form onSubmit={handleSaveMetrics} className="space-y-2.5">
              <div className="grid grid-cols-2 gap-2">
                <select value={metricWindow} onChange={(e) => setMetricWindow(e.target.value as typeof metricWindow)} className="ks-input text-xs">
                  <option value="24h">24 小时窗口</option>
                  <option value="72h">72 小时窗口</option>
                  <option value="7d">7 天窗口</option>
                  <option value="30d">30 天长尾窗口</option>
                </select>
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={metricComplete} onChange={(e) => setMetricComplete(e.target.checked)} />
                  观察窗已满
                </label>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <input type="number" value={metricViews} onChange={(e) => setMetricViews(e.target.value)} placeholder="播放量" className="ks-input text-xs" />
                <input type="number" value={metricFollowers} onChange={(e) => setMetricFollowers(e.target.value)} placeholder="新增关注" className="ks-input text-xs" />
                <input type="number" value={metricSaves} onChange={(e) => setMetricSaves(e.target.value)} placeholder="收藏数" className="ks-input text-xs" />
              </div>
              <button type="submit" disabled={!metricPubId} className="ks-btn-primary w-full text-xs">保存指标快照</button>
            </form>
          )}
        </div>

        {/* Right: Dynamic Goal/Attribution Review Comparator + Diagnosis */}
        <div className="lg:col-span-8 ks-card p-4 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold flex items-center gap-1.5">
              <BarChart3 className="w-4 h-4 text-primary" /> 同口径复盘对照（切换目标/归因口径实时重算）
            </h2>
            <div className="flex flex-wrap gap-2">
              <select aria-label="复盘对比目标" value={cmpGoal} onChange={(e) => setCmpGoal(e.target.value)} className="ks-input text-xs w-36 py-1">
                {Object.entries(GOAL_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>目标：{v}</option>
                ))}
              </select>
              <select aria-label="复盘归因口径" value={cmpAttribution} onChange={(e) => setCmpAttribution(e.target.value)} className="ks-input text-xs w-44 py-1">
                <option value="">归因：按发布记录原口径</option>
                <option value="per_video">强制：单条可归因</option>
                <option value="account_level">切换：账号级日增粉(消归因)</option>
              </select>
            </div>
          </div>

          {compareData && (
            <div className="space-y-3">
              <div className="rounded bg-secondary/50 p-2.5 text-muted-foreground">
                {compareData.baseline_note}
                {compareData.winner && (
                  <span className="ml-2 text-primary font-semibold">
                    当前目标下优胜样本：《{compareData.winner.actual_title}》（{compareData.winner.primary_metric_label} = {compareData.winner.primary_metric_value}）
                  </span>
                )}
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b bg-muted/40">
                    <tr>
                      <th className="p-2">发布作品</th>
                      <th className="p-2">播放量</th>
                      <th className="p-2">每千播涨粉</th>
                      <th className="p-2">当前目标值</th>
                      <th className="p-2">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {compareData.ranked_organic.map((row) => {
                      const pubObj = publishes.find((p) => p.id === row.publish_id);
                      return (
                        <tr key={row.publish_id}>
                          <td className="p-2 font-medium">{row.actual_title}</td>
                          <td className="p-2">{row.computed.views ?? '未知'}</td>
                          <td className="p-2">{row.computed.followers_per_1k_views ?? '无单条归因'}</td>
                          <td className="p-2 font-mono font-semibold text-primary">
                            {row.primary_metric_value ?? '未知'}
                          </td>
                          <td className="p-2 flex flex-wrap gap-1.5">
                            {pubObj && (
                              <button
                                type="button"
                                onClick={() => setViewingSnapshotPub(pubObj)}
                                className="ks-btn-ghost py-0.5 px-2 text-[11px]"
                                title="查看发布时冻结的不可变档案快照"
                              >
                                <History className="w-3 h-3" /> 档案快照
                              </button>
                            )}
                            <button type="button" onClick={() => handleLoadDiagnosis(row.publish_id)} className="ks-btn-secondary py-0.5 px-2 text-[11px]">
                              复盘诊断
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCreateNextTask(row.publish_id)}
                              className="ks-btn-primary py-0.5 px-2 text-[11px]"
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
            </div>
          )}

          {diagnosis && (
            <div className="rounded-md border border-primary/30 bg-primary/5 p-3 space-y-2">
              <div className="font-semibold text-sm">复盘结构化结论（已知现象 / 替代解释 / 下一条只改什么）</div>
              <p><strong>已知现象：</strong>{diagnosis.known_phenomena}</p>
              <p><strong>替代解释：</strong>{diagnosis.alternative_explanations}</p>
              <div className="space-y-1.5 pt-1 border-t">
                <label className="block font-medium text-primary">下一条只改的一个变量（可基于诊断建议微调）：</label>
                <div className="flex flex-wrap gap-2">
                  <input
                    value={nextVarInput}
                    onChange={(e) => setNextVarInput(e.target.value)}
                    className="ks-input text-xs flex-1 min-w-[200px]"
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
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="ks-card p-5 max-w-lg w-full space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-sm flex items-center gap-1.5">
                <History className="w-4 h-4 text-primary" /> 发布时刻冻结的博主档案快照（不可变）
              </h3>
              <button type="button" onClick={() => setViewingSnapshotPub(null)} className="ks-btn-ghost p-1" aria-label="关闭快照">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="rounded bg-secondary/40 p-2.5 text-muted-foreground">
              作品：《{viewingSnapshotPub.actual_title}》 · 平台：{viewingSnapshotPub.platform} · 冻结时间：{viewingSnapshotPub.persona_snapshot.snapshot_at || viewingSnapshotPub.publish_date}
            </div>
            <div className="space-y-1.5">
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
            <p className="text-[11px] text-muted-foreground border-t pt-2">
              说明：该快照在登记发布时冻结落库，后续在「人设项目」修改博主档案绝不会篡改历史发布归因记录。
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AlertTriangle, ArrowRight, Sparkles } from 'lucide-react';
import { useWorkspace } from '@/components/WorkspaceContext';
import { apiFetch, GOAL_LABELS } from '@/lib/api';
import { AuditDebugDeck } from '@/components/home/AuditDebugDeck';
import { BriefDrawer } from '@/components/home/BriefDrawer';
import { CuratedKernelsSection } from '@/components/home/CuratedKernelsSection';
import { DecisionCard } from '@/components/home/DecisionCard';
import { DecisionControlBar } from '@/components/home/DecisionControlBar';
import { RejectReasonModal } from '@/components/home/RejectReasonModal';
import {
  BriefItem,
  DashboardData,
  DecisionBundle,
  DecisionCardData,
  DiffSummary,
  DIM_LABELS,
  FormatOption,
  REJECT_REASONS,
  ScanLogItem,
} from '@/components/home/types';

export default function HomePage() {
  const router = useRouter();
  const { activeProjectId, accounts, activeAccountId, activeAccount, setActiveAccountId, loadingContext, toast } =
    useWorkspace();

  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [bundle, setBundle] = useState<DecisionBundle | null>(null);
  const [loading, setLoading] = useState(false);

  // Live condition controls
  const [entryMode, setEntryMode] = useState<'rising_opportunity' | 'own_topic' | 'from_past_work'>('rising_opportunity');
  const [customTopic, setCustomTopic] = useState('');
  const [pastPublishId, setPastPublishId] = useState('');
  const [goal, setGoal] = useState('followers');
  const [budgetMinutes, setBudgetMinutes] = useState('60');
  const [deadlineMinutes, setDeadlineMinutes] = useState<string>('');
  const [diffSummary, setDiffSummary] = useState<DiffSummary | null>(null);

  // Per-card UI state (evidence drawer collapsed by default)
  const [expandedCardId, setExpandedCardId] = useState<string | null>(null);
  const [rejectingCard, setRejectingCard] = useState<DecisionCardData | null>(null);
  const [rejectReason, setRejectReason] = useState('no_time');
  const [formats, setFormats] = useState<FormatOption[]>([]);
  const [swapOpenCardId, setSwapOpenCardId] = useState<string | null>(null);
  const [goalOpenCardId, setGoalOpenCardId] = useState<string | null>(null);
  const [cardDiffMap, setCardDiffMap] = useState<Record<string, string[]>>({});
  const [manualCardOrder, setManualCardOrder] = useState<string[] | null>(null);

  // Brief (本期任务) state
  const [briefPanelOpen, setBriefPanelOpen] = useState(false);
  const [briefs, setBriefs] = useState<BriefItem[]>([]);
  const [activeBriefId, setActiveBriefId] = useState<string | null>(null);
  const [briefRawInput, setBriefRawInput] = useState('');
  const [briefCoreJudgment, setBriefCoreJudgment] = useState('');
  const [briefScene, setBriefScene] = useState('');
  const [briefForbidden, setBriefForbidden] = useState('');
  const [briefPlatform, setBriefPlatform] = useState('抖音');
  const [briefGoal, setBriefGoal] = useState('followers');
  const [briefGuardrail, setBriefGuardrail] = useState('unfollow_rate');
  const [briefBudget, setBriefBudget] = useState('45');
  const [briefDeadline, setBriefDeadline] = useState('');
  const [briefMode, setBriefMode] = useState('真人口播');
  const [briefLockedKind, setBriefLockedKind] = useState<'sentence' | 'evidence' | 'shot'>('sentence');
  const [briefLockedText, setBriefLockedText] = useState('');
  const [briefLockedItems, setBriefLockedItems] = useState<Array<{ kind: string; text: string }>>([]);
  const [briefConflicts, setBriefConflicts] = useState<Array<{ conflict: string; minimal_adjustment: string }>>([]);

  // Trend chart drill-down & SSE Scan progress
  const [selectedTrendTime, setSelectedTrendTime] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanLogs, setScanLogs] = useState<ScanLogItem[]>([]);

  useEffect(() => {
    setActiveBriefId(null);
    setBriefConflicts([]);
    setExpandedCardId(null);
    setSwapOpenCardId(null);
    setGoalOpenCardId(null);
    setCardDiffMap({});
    setManualCardOrder(null);
    setDiffSummary(null);
  }, [activeAccountId]);

  useEffect(() => {
    setActiveBriefId(null);
    setBriefRawInput('');
    setBriefCoreJudgment('');
    setBriefScene('');
    setBriefForbidden('');
    setBriefDeadline('');
    setBriefLockedItems([]);
    setBriefConflicts([]);
    setPastPublishId('');
    setScanLogs([]);
    setExpandedCardId(null);
    setSwapOpenCardId(null);
    setGoalOpenCardId(null);
    setCardDiffMap({});
    setManualCardOrder(null);
    setDiffSummary(null);
  }, [activeProjectId]);

  const loadDashboard = useCallback(async () => {
    if (!activeProjectId) return;
    setLoading(true);
    try {
      const qs = activeAccountId ? `?account_id=${encodeURIComponent(activeAccountId)}` : '';
      const [data, fmtList, briefList] = await Promise.all([
        apiFetch<DashboardData>(`/api/projects/${activeProjectId}/dashboard${qs}`),
        apiFetch<FormatOption[]>(`/api/projects/${activeProjectId}/vault/formats`),
        apiFetch<BriefItem[]>(`/api/projects/${activeProjectId}/briefs${qs}`),
      ]);
      setDashboard(data);
      setBundle(data.decision_bundle);
      setFormats(fmtList);
      setBriefs(briefList);
      setManualCardOrder(null);
      setCardDiffMap({});
      if (data.active_account) {
        const effGoal = data.decision_bundle?.goal || data.active_account.primary_goal || 'followers';
        const effBudget = data.decision_bundle?.budget_minutes || data.active_account.today_time_minutes || 60;
        const effDeadline =
          data.decision_bundle?.deadline_minutes !== null && data.decision_bundle?.deadline_minutes !== undefined
            ? String(data.decision_bundle.deadline_minutes)
            : '';
        setGoal(effGoal);
        setBudgetMinutes(String(effBudget));
        setDeadlineMinutes(effDeadline);
        setBriefPlatform(data.active_account.platform || '抖音');
        setBriefGoal(effGoal);
        setBriefBudget(String(effBudget));
      }
      if (data.pending_reviews?.length) {
        setPastPublishId((prev) =>
          prev && data.pending_reviews.some((p) => p.id === prev) ? prev : data.pending_reviews[0].id
        );
      } else {
        setPastPublishId('');
      }
      if (data.trend_chart?.length) {
        setSelectedTrendTime((prev) =>
          prev && data.trend_chart.some((p) => p.time === prev) ? prev : data.trend_chart[data.trend_chart.length - 1].time
        );
      } else {
        setSelectedTrendTime(null);
      }
      setDiffSummary(null);
    } catch (e) {
      toast(e instanceof Error ? e.message : '加载今日决策台失败', 'error');
    } finally {
      setLoading(false);
    }
  }, [activeProjectId, activeAccountId, toast]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const runReRecommend = async (explicitOverrides?: {
    briefId?: string | null;
    goal?: string;
    budgetMinutes?: number;
    deadlineMinutes?: string;
    platform?: string | null;
    entryMode?: 'rising_opportunity' | 'own_topic' | 'from_past_work';
    customTopic?: string;
  }) => {
    if (!activeProjectId || !activeAccountId) return;
    setLoading(true);
    try {
      const prevPrimary = bundle?.primary || bundle?.experiment || bundle?.defer;
      const useBriefId = explicitOverrides?.briefId !== undefined ? explicitOverrides.briefId : activeBriefId;
      const useGoal = explicitOverrides?.goal ?? goal;
      const rawBudget = explicitOverrides?.budgetMinutes ?? (Number(budgetMinutes) || 30);
      const useBudget = Math.max(5, Math.min(600, rawBudget));
      const useDeadline = explicitOverrides?.deadlineMinutes !== undefined ? explicitOverrides.deadlineMinutes : deadlineMinutes;
      const usePlatform = explicitOverrides?.platform ?? null;
      const useMode = explicitOverrides?.entryMode ?? entryMode;
      const useTopic = explicitOverrides?.customTopic !== undefined ? explicitOverrides.customTopic : customTopic;

      const res = await apiFetch<DecisionBundle>(`/api/projects/${activeProjectId}/decisions/recommend`, {
        method: 'POST',
        body: JSON.stringify({
          account_id: activeAccountId,
          brief_id: useBriefId || null,
          entry_mode: useMode,
          custom_topic: useTopic,
          past_publish_id: useMode === 'from_past_work' ? pastPublishId || null : null,
          override_goal: useGoal,
          override_budget_minutes: useBudget,
          override_deadline_minutes: useDeadline ? Number(useDeadline) : null,
          override_platform: usePlatform,
        }),
      });
      setBundle(res);
      setManualCardOrder(null);
      setCardDiffMap({});

      const nextPrimary = res.primary || res.experiment || res.defer;
      const diffs: Array<{ field: string; before: string; after: string }> = [];
      if ((prevPrimary?.decision || '无') !== (nextPrimary?.decision || '无')) {
        diffs.push({ field: '决策状态', before: prevPrimary?.decision || '无', after: nextPrimary?.decision || '无' });
      }
      if ((prevPrimary?.format_name || '') !== (nextPrimary?.format_name || '')) {
        diffs.push({ field: '推荐形式', before: prevPrimary?.format_name || '无', after: nextPrimary?.format_name || '无' });
      }
      if ((prevPrimary?.primary_metric || '') !== (nextPrimary?.primary_metric || '')) {
        diffs.push({ field: '主指标', before: prevPrimary?.primary_metric || '无', after: nextPrimary?.primary_metric || '无' });
      }
      if (prevPrimary?.cost_minutes !== nextPrimary?.cost_minutes) {
        diffs.push({
          field: '预计耗时',
          before: prevPrimary ? `${prevPrimary.cost_minutes} 分钟` : '无',
          after: nextPrimary ? `${nextPrimary.cost_minutes} 分钟` : '无',
        });
      }
      setDiffSummary({
        changed_condition: `目标=${GOAL_LABELS[useGoal] || useGoal}，预算=${useBudget}分钟${useDeadline ? `，截止=${useDeadline}分钟` : ''}${useBriefId ? '，已挂载本期任务 Brief' : ''}`,
        diffs,
      });
      toast('已按新条件重排并保存推荐方案', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '重排失败', 'error');
    } finally {
      setLoading(false);
    }
  };

  const extractBriefFromRaw = () => {
    const raw = briefRawInput.trim();
    if (!raw) {
      toast('请先输入一段本期任务自由描述', 'error');
      return;
    }
    const dlMatch = raw.match(/截止[^\d]*(\d+)\s*分钟|只剩\s*(\d+)\s*分钟/);
    if (dlMatch) setBriefDeadline(dlMatch[1] || dlMatch[2] || '');
    const explicitBudgetMatch = raw.match(/(?:预算|投入|工时|只有)[^\d]*(\d+)\s*分钟/);
    const fallbackBudgetMatch = !dlMatch ? raw.match(/(\d+)\s*分钟/) : null;
    const pickedBudget = explicitBudgetMatch?.[1] || fallbackBudgetMatch?.[1];
    if (pickedBudget) setBriefBudget(String(Math.max(5, Math.min(600, Number(pickedBudget)))));
    if (raw.includes('涨粉')) setBriefGoal('followers');
    else if (raw.includes('收藏') || raw.includes('教程')) setBriefGoal('saves');
    else if (raw.includes('工具') || raw.includes('计算器')) setBriefGoal('tool_use');
    else if (raw.includes('讨论') || raw.includes('评论')) setBriefGoal('discussion');
    else if (raw.includes('咨询') || raw.includes('成交')) setBriefGoal('conversion');
    else if (raw.includes('曝光') || raw.includes('破圈')) setBriefGoal('reach');
    if (raw.includes('小红书')) setBriefPlatform('小红书');
    else if (raw.includes('B站') || raw.includes('b站')) setBriefPlatform('B站');
    else if (raw.includes('抖音')) setBriefPlatform('抖音');
    if (raw.includes('录屏') || raw.includes('不出镜') || raw.includes('纸笔')) setBriefMode('手部纸笔/录屏演示');
    setBriefCoreJudgment(raw.slice(0, 100));
    if (!briefScene) setBriefScene(raw.slice(0, 60));
    toast('已从自由描述提取可编辑任务摘要，请核对后保存', 'info');
  };

  const handleSaveBrief = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || !activeAccountId) return;
    const resolvedBriefBudget = Math.max(5, Math.min(600, Number(briefBudget) || 30));
    try {
      const res = await apiFetch<{
        id: string;
        version: number;
        conflicts: Array<{ conflict: string; minimal_adjustment: string }>;
      }>(`/api/projects/${activeProjectId}/briefs`, {
        method: 'POST',
        body: JSON.stringify({
          account_id: activeAccountId,
          raw_input: briefRawInput,
          primary_goal: briefGoal,
          guardrail_metric: briefGuardrail,
          core_judgment: briefCoreJudgment,
          required_scene: briefScene,
          forbidden_zones: briefForbidden,
          platform: briefPlatform,
          budget_minutes: resolvedBriefBudget,
          deadline_minutes: briefDeadline ? Number(briefDeadline) : null,
          production_mode: briefMode,
          locked_items: briefLockedItems,
        }),
      });
      setActiveBriefId(res.id);
      setBriefConflicts(res.conflicts || []);
      setGoal(briefGoal);
      setBudgetMinutes(String(resolvedBriefBudget));
      setBriefBudget(String(resolvedBriefBudget));
      setDeadlineMinutes(briefDeadline);
      const updatedBriefs = await apiFetch<BriefItem[]>(
        `/api/projects/${activeProjectId}/briefs?account_id=${encodeURIComponent(activeAccountId)}`
      );
      setBriefs(updatedBriefs);
      toast(
        res.conflicts?.length
          ? `本期任务 v${res.version} 已保存，检测到 ${res.conflicts.length} 项硬性限制冲突！`
          : `本期任务 v${res.version} 已保存并触发决策重排`,
        res.conflicts?.length ? 'info' : 'success'
      );
      await runReRecommend({
        briefId: res.id,
        goal: briefGoal,
        budgetMinutes: resolvedBriefBudget,
        deadlineMinutes: briefDeadline,
        platform: briefPlatform,
      });
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存本期任务失败', 'error');
    }
  };

  const ensurePersistedRecId = async (card: DecisionCardData): Promise<{ recId: string; currentBundle: DecisionBundle | null }> => {
    if (!card.id.startsWith('rec_preview_') || !activeProjectId || !activeAccountId) {
      return { recId: card.id, currentBundle: bundle };
    }
    const persisted = await apiFetch<DecisionBundle>(`/api/projects/${activeProjectId}/decisions/recommend`, {
      method: 'POST',
      body: JSON.stringify({
        account_id: activeAccountId,
        brief_id: activeBriefId || null,
        entry_mode: entryMode,
        custom_topic: customTopic,
        past_publish_id: entryMode === 'from_past_work' ? pastPublishId || null : null,
        override_goal: goal,
        override_budget_minutes: Math.max(5, Math.min(600, Number(budgetMinutes) || 30)),
        override_deadline_minutes: deadlineMinutes ? Number(deadlineMinutes) : null,
      }),
    });
    setBundle(persisted);
    const matched = persisted[card.decision];
    return { recId: matched ? matched.id : card.id, currentBundle: persisted };
  };

  const updateCardInBundle = (
    baseBundle: DecisionBundle | null,
    targetId: string,
    updatedRec: DecisionCardData
  ): DecisionBundle | null => {
    if (!baseBundle) return null;
    const next = { ...baseBundle };
    (['primary', 'backup', 'experiment', 'defer'] as const).forEach((slot) => {
      if (next[slot]?.id === targetId) {
        next[slot] = {
          ...next[slot]!,
          ...updatedRec,
          format_name: updatedRec.card_payload?.how_to_shoot?.format_name || next[slot]!.format_name,
        };
      }
    });
    return next;
  };

  const handleSwapFormat = async (card: DecisionCardData, newFormatId: string) => {
    if (!activeProjectId || !activeAccountId || !newFormatId) return;
    try {
      const { recId, currentBundle } = await ensurePersistedRecId(card);
      const oldFmtName = card.format_name || card.card_payload.how_to_shoot.format_name;
      const oldCost = card.cost_minutes;
      const res = await apiFetch<{
        diff: { format_name?: string; cost_minutes?: { before: number; after: number } };
        recommendation: DecisionCardData;
      }>(`/api/projects/${activeProjectId}/decisions/${recId}/feedback`, {
        method: 'POST',
        body: JSON.stringify({ action: 'swap_format', new_format_id: newFormatId }),
      });
      setBundle(updateCardInBundle(currentBundle, recId, res.recommendation));
      setSwapOpenCardId(null);
      const diffMsg = `换拍法：${oldFmtName} → ${res.diff.format_name || newFormatId}；耗时 ${oldCost} 分钟 → ${res.diff.cost_minutes?.after ?? res.recommendation.cost_minutes} 分钟（原因：按用户指定形式切换制作成本与呈现节奏）`;
      setCardDiffMap((prev) => ({ ...prev, [recId]: [diffMsg, ...(prev[recId] || []).slice(0, 2)] }));
      toast('已切换拍法并记录改动前后差异', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '换拍法失败', 'error');
    }
  };

  const handleAdjustGoal = async (card: DecisionCardData, newGoal: string) => {
    if (!activeProjectId || !activeAccountId || !newGoal) return;
    try {
      const { recId, currentBundle } = await ensurePersistedRecId(card);
      const oldMetric = card.primary_metric;
      const oldWindow = card.window;
      const res = await apiFetch<{
        diff: { primary_metric?: { before: string; after: string }; window?: { before: string; after: string } };
        recommendation: DecisionCardData;
      }>(`/api/projects/${activeProjectId}/decisions/${recId}/feedback`, {
        method: 'POST',
        body: JSON.stringify({ action: 'adjust_goal', new_goal: newGoal }),
      });
      setBundle(updateCardInBundle(currentBundle, recId, res.recommendation));
      setGoalOpenCardId(null);
      const diffMsg = `调目标为「${GOAL_LABELS[newGoal] || newGoal}」：主指标 ${oldMetric} → ${res.diff.primary_metric?.after || res.recommendation.primary_metric}；窗口 ${oldWindow} → ${res.diff.window?.after || res.recommendation.window}（原因：考核口径随目标切换）`;
      setCardDiffMap((prev) => ({ ...prev, [recId]: [diffMsg, ...(prev[recId] || []).slice(0, 2)] }));
      toast('已调整该方案目标与考核指标', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '调目标失败', 'error');
    }
  };

  const handleScoreOverride = async (card: DecisionCardData, dimKey: string, newScore: number) => {
    if (!activeProjectId || !activeAccountId) return;
    try {
      const { recId, currentBundle } = await ensurePersistedRecId(card);
      const oldScore = card.score_breakdown.dimensions[dimKey]?.score;
      const res = await apiFetch<{ recommendation: DecisionCardData }>(
        `/api/projects/${activeProjectId}/decisions/${recId}/feedback`,
        {
          method: 'POST',
          body: JSON.stringify({
            action: 'score_override',
            score_overrides: { [dimKey]: newScore },
            note: `将「${DIM_LABELS[dimKey] || dimKey}」由 ${oldScore ?? '未知'} 校准为 ${newScore}/2`,
          }),
        }
      );
      const updatedBundle = updateCardInBundle(currentBundle, recId, res.recommendation);
      setBundle(updatedBundle);
      setExpandedCardId(recId);
      if (updatedBundle) {
        const list = [updatedBundle.primary, updatedBundle.backup, updatedBundle.experiment, updatedBundle.defer].filter(
          (c): c is DecisionCardData => Boolean(c)
        );
        const corePair = (c: DecisionCardData) =>
          (c.score_breakdown.dimensions?.goal_alignment?.score ?? 0) +
          (c.score_breakdown.dimensions?.creator_evidence?.score ?? 0);
        const avgKnown = (c: DecisionCardData) =>
          (c.score_breakdown.known_score || 0) / Math.max(c.score_breakdown.coverage_count || 1, 1);
        const sorted = [...list].sort((a, b) => {
          if (a.decision === 'defer' && b.decision !== 'defer') return 1;
          if (b.decision === 'defer' && a.decision !== 'defer') return -1;
          if (corePair(b) !== corePair(a)) return corePair(b) - corePair(a);
          if (Math.abs(avgKnown(b) - avgKnown(a)) > 1e-6) return avgKnown(b) - avgKnown(a);
          if ((b.score_breakdown.coverage_count || 0) !== (a.score_breakdown.coverage_count || 0)) {
            return (b.score_breakdown.coverage_count || 0) - (a.score_breakdown.coverage_count || 0);
          }
          return (a.cost_minutes || 0) - (b.cost_minutes || 0);
        });
        setManualCardOrder(sorted.map((c) => c.id));
      }
      const diffMsg = `人工纠正评分：${DIM_LABELS[dimKey] || dimKey} ${oldScore ?? '未知'} → ${newScore}/2，总已知分现为 ${res.recommendation.score_breakdown.known_score}/${res.recommendation.score_breakdown.max_known_score}（已按新分值重排）`;
      setCardDiffMap((prev) => ({ ...prev, [recId]: [diffMsg, ...(prev[recId] || []).slice(0, 2)] }));
      toast('已校准分项评分并按新分值重排', 'success');
    } catch (e) {
      toast(e instanceof Error ? e.message : '校准评分失败', 'error');
    }
  };

  const handleAdopt = async (card: DecisionCardData, goStudio = false) => {
    if (!activeProjectId || !activeAccountId) return;
    try {
      const { recId } = await ensurePersistedRecId(card);
      await apiFetch(`/api/projects/${activeProjectId}/decisions/${recId}/feedback`, {
        method: 'POST',
        body: JSON.stringify({ action: 'adopt' }),
      });
      toast('已采纳并自动加入看板「待拍摄」列', 'success');
      if (goStudio) {
        router.push(`/studio?recId=${encodeURIComponent(recId)}`);
      } else {
        void loadDashboard();
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : '采纳失败', 'error');
    }
  };

  const handleDeferOrReject = async (card: DecisionCardData, action: 'defer' | 'reject', reason = '') => {
    if (!activeProjectId || !activeAccountId) return;
    try {
      const { recId, currentBundle } = await ensurePersistedRecId(card);
      const res = await apiFetch<{ recommendation: DecisionCardData }>(
        `/api/projects/${activeProjectId}/decisions/${recId}/feedback`,
        {
          method: 'POST',
          body: JSON.stringify({ action, reject_reason: reason }),
        }
      );
      if (res.recommendation) {
        setBundle(updateCardInBundle(currentBundle, recId, res.recommendation));
      }
      const reasonLabel = REJECT_REASONS.find((r) => r.code === reason)?.label || reason;
      const msg =
        action === 'defer'
          ? '人工标记为暂缓建议（偏好反馈与发布表现分开存储）'
          : `已标记不感兴趣（原因：${reasonLabel || '未指定'}，偏好反馈单独入库）`;
      setCardDiffMap((prev) => ({ ...prev, [recId]: [msg, ...(prev[recId] || []).slice(0, 2)] }));
      setRejectingCard(null);
      toast(action === 'defer' ? '已标记暂缓（偏好反馈已单独入库）' : '已记录不感兴趣原因（偏好反馈已单独入库）', 'info');
    } catch (e) {
      toast(e instanceof Error ? e.message : '操作失败', 'error');
    }
  };

  const handleManualScan = async () => {
    if (!activeProjectId) return;
    setScanning(true);
    setScanLogs([]);
    try {
      const resp = await apiFetch<{ job_id: string; stream_url: string; created_new?: boolean }>(
        `/api/projects/${activeProjectId}/radar/scan`,
        {
          method: 'POST',
          body: JSON.stringify({ force_offline: dashboard?.offline_mode || false }),
        }
      );
      if (resp.created_new === false) {
        toast('10 分钟内已触发过同批巡检，正在同步该批最新快照', 'info');
      }
      const es = new EventSource(resp.stream_url);
      es.addEventListener('source_status', (ev) => {
        try {
          const item = JSON.parse((ev as MessageEvent).data);
          setScanLogs((prev) => [...prev, item]);
        } catch {
          // ignore
        }
      });
      es.addEventListener('done', () => {
        es.close();
        setScanning(false);
        toast('逐源扫描完成，已刷新仪表盘', 'success');
        void loadDashboard();
      });
      es.addEventListener('error', async () => {
        es.close();
        try {
          const job = await apiFetch<{ status: string; error_message?: string }>(
            `/api/projects/${activeProjectId}/tasks/${resp.job_id}`
          );
          if (job.status === 'failed') {
            toast(`巡检任务异常：${job.error_message || '请检查数据源状态'}`, 'error');
          } else if (job.status === 'completed') {
            toast('逐源扫描完成，已刷新仪表盘', 'success');
          } else {
            toast('实时进度流已断开，巡检仍在后台继续，可稍后刷新查看', 'info');
          }
        } catch {
          toast('实时进度连接中断，已尝试刷新最新数据', 'info');
        } finally {
          setScanning(false);
          void loadDashboard();
        }
      });
    } catch (e) {
      setScanning(false);
      toast(e instanceof Error ? e.message : '触发扫描失败', 'error');
    }
  };

  const handleUseCuratedTopic = (title: string) => {
    setEntryMode('own_topic');
    setCustomTopic(title);
    void runReRecommend({ entryMode: 'own_topic', customTopic: title });
  };

  if (loadingContext) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-24 rounded-lg bg-muted" />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="h-72 rounded-lg bg-muted" />
          <div className="h-72 rounded-lg bg-muted" />
          <div className="h-72 rounded-lg bg-muted" />
        </div>
      </div>
    );
  }

  if (!activeAccount) {
    return (
      <div className="ks-card p-8 text-center max-w-xl mx-auto mt-8 space-y-4">
        <Sparkles className="w-10 h-10 text-primary mx-auto" />
        <h1 className="text-xl font-semibold">三分钟开启你的第一条可检验选题</h1>
        <p className="text-sm text-muted-foreground">
          当前项目还没有博主账号。即使没有历史作品、没有模型密钥、断网离线，回答首次 5 个问题（或填写最近三次别人找你帮什么忙）即可立刻开始。
        </p>
        <Link href="/personas" className="ks-btn-primary">
          创建博主账号与首次 5 问 <ArrowRight className="w-4 h-4" />
        </Link>
      </div>
    );
  }

  const rawCards: DecisionCardData[] = [
    bundle?.primary,
    bundle?.backup,
    bundle?.experiment,
    bundle?.defer,
  ].filter((c): c is DecisionCardData => Boolean(c));

  const cardsToShow: DecisionCardData[] = manualCardOrder
    ? [
        ...manualCardOrder
          .map((id) => rawCards.find((c) => c.id === id))
          .filter((c): c is DecisionCardData => Boolean(c)),
        ...rawCards.filter((c) => !manualCardOrder.includes(c.id)),
      ]
    : rawCards;

  return (
    <div className="space-y-5">
      {/* Top 3-Step Primary Decision Control Bar */}
      <DecisionControlBar
        activeAccount={activeAccount}
        accounts={accounts}
        onSelectAccount={setActiveAccountId}
        dashboard={dashboard}
        entryMode={entryMode}
        setEntryMode={setEntryMode}
        customTopic={customTopic}
        setCustomTopic={setCustomTopic}
        pastPublishId={pastPublishId}
        setPastPublishId={setPastPublishId}
        goal={goal}
        setGoal={setGoal}
        budgetMinutes={budgetMinutes}
        setBudgetMinutes={setBudgetMinutes}
        deadlineMinutes={deadlineMinutes}
        setDeadlineMinutes={setDeadlineMinutes}
        loading={loading}
        onReRecommend={() => void runReRecommend()}
        briefPanelOpen={briefPanelOpen}
        activeBriefId={activeBriefId}
        onToggleBriefPanel={() => setBriefPanelOpen((v) => !v)}
        scanning={scanning}
        onManualScan={() => void handleManualScan()}
        diffSummary={diffSummary}
        scanLogs={scanLogs}
      >
        {briefPanelOpen && (
          <BriefDrawer
            briefs={briefs}
            activeBriefId={activeBriefId}
            setActiveBriefId={setActiveBriefId}
            briefRawInput={briefRawInput}
            setBriefRawInput={setBriefRawInput}
            briefCoreJudgment={briefCoreJudgment}
            setBriefCoreJudgment={setBriefCoreJudgment}
            briefScene={briefScene}
            setBriefScene={setBriefScene}
            briefForbidden={briefForbidden}
            setBriefForbidden={setBriefForbidden}
            briefPlatform={briefPlatform}
            setBriefPlatform={setBriefPlatform}
            briefGoal={briefGoal}
            setBriefGoal={setBriefGoal}
            briefGuardrail={briefGuardrail}
            setBriefGuardrail={setBriefGuardrail}
            briefBudget={briefBudget}
            setBriefBudget={setBriefBudget}
            briefDeadline={briefDeadline}
            setBriefDeadline={setBriefDeadline}
            briefMode={briefMode}
            setBriefMode={setBriefMode}
            briefLockedKind={briefLockedKind}
            setBriefLockedKind={setBriefLockedKind}
            briefLockedText={briefLockedText}
            setBriefLockedText={setBriefLockedText}
            briefLockedItems={briefLockedItems}
            setBriefLockedItems={setBriefLockedItems}
            briefConflicts={briefConflicts}
            setBriefConflicts={setBriefConflicts}
            onExtractRaw={extractBriefFromRaw}
            onSaveBrief={(e) => void handleSaveBrief(e)}
            onClose={() => setBriefPanelOpen(false)}
            onUnbindBrief={() => {
              setActiveBriefId(null);
              setBriefConflicts([]);
              toast('已解除当前 Brief 绑定', 'info');
            }}
          />
        )}
      </DecisionControlBar>

      {/* Missing Evidence Checklist */}
      {bundle?.missing_evidence_checklist && bundle.missing_evidence_checklist.length > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50/70 dark:bg-amber-950/30 dark:border-amber-800 p-4 text-sm space-y-1.5">
          <div className="font-semibold flex items-center gap-1.5 text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4" />
            信号不足或约束冲突（不强行凑满推荐卡片）
          </div>
          <ul className="list-disc pl-5 text-xs space-y-1 text-amber-900/90 dark:text-amber-100">
            {bundle.missing_evidence_checklist.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Primary Decision Cards (Adaptive grid eliminates empty column voids) */}
      <section
        className={`grid gap-4 ${
          cardsToShow.length === 1
            ? 'grid-cols-1 max-w-2xl'
            : cardsToShow.length === 2
            ? 'grid-cols-1 lg:grid-cols-2'
            : 'grid-cols-1 lg:grid-cols-2 xl:grid-cols-3'
        }`}
      >
        {cardsToShow.map((card) => (
          <DecisionCard
            key={card.id}
            card={card}
            isExpanded={expandedCardId === card.id}
            swapOpen={swapOpenCardId === card.id}
            goalOpen={goalOpenCardId === card.id}
            formats={formats}
            cardDiffs={cardDiffMap[card.id]}
            onToggleExpand={() => setExpandedCardId(expandedCardId === card.id ? null : card.id)}
            onToggleSwap={() => {
              setGoalOpenCardId(null);
              setSwapOpenCardId(swapOpenCardId === card.id ? null : card.id);
            }}
            onToggleGoal={() => {
              setSwapOpenCardId(null);
              setGoalOpenCardId(goalOpenCardId === card.id ? null : card.id);
            }}
            onSwapFormat={(fid) => void handleSwapFormat(card, fid)}
            onAdjustGoal={(ng) => void handleAdjustGoal(card, ng)}
            onScoreOverride={(dim, val) => void handleScoreOverride(card, dim, val)}
            onAdopt={(goStudio) => void handleAdopt(card, goStudio)}
            onDefer={() => void handleDeferOrReject(card, 'defer')}
            onOpenReject={() => setRejectingCard(card)}
          />
        ))}
      </section>

      {/* Curated High-Resonance Kernels */}
      {dashboard && (
        <CuratedKernelsSection
          offlineMode={dashboard.offline_mode}
          items={dashboard.curated_six}
          onUseTopic={handleUseCuratedTopic}
        />
      )}

      {/* Collapsed-by-default Audit & System Debug Deck */}
      {dashboard && (
        <AuditDebugDeck
          dashboard={dashboard}
          selectedTrendTime={selectedTrendTime}
          setSelectedTrendTime={setSelectedTrendTime}
        />
      )}

      {/* Reject Reason Modal */}
      {rejectingCard && (
        <RejectReasonModal
          rejectReason={rejectReason}
          setRejectReason={setRejectReason}
          onCancel={() => setRejectingCard(null)}
          onConfirm={() => void handleDeferOrReject(rejectingCard, 'reject', rejectReason)}
        />
      )}
    </div>
  );
}

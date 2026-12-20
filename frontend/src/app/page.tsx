'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Clock,
  Eye,
  Flame,
  Lock,
  PauseCircle,
  Plus,
  RefreshCw,
  Repeat,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  Target,
  ThumbsDown,
  X,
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
import { useWorkspace } from '@/components/WorkspaceContext';
import { apiFetch, DECISION_LABELS, GOAL_LABELS } from '@/lib/api';

interface DecisionCardData {
  id: string;
  decision: 'primary' | 'backup' | 'experiment' | 'defer';
  audience_job: string;
  format_name?: string;
  cost_minutes: number;
  scratch_minutes?: number;
  primary_metric: string;
  guardrail: string;
  window: string;
  next_test: string;
  reasons: string[];
  counterevidence: string[];
  source_ids: string[];
  asset_ids: string[];
  status?: string;
  card_payload: {
    what_to_shoot: { title: string; target_audience: string; concrete_scene: string; takeaway: string };
    why_now: {
      source_refs: string[];
      observed_at: string;
      trend_statement: string;
      heat_vs_demand_vs_inference: { heat: string; demand: string; supply_gap: string; author_inference: string };
      sample_boundary: string;
      counterexample: string;
      abandon_timeliness_rule: string;
    };
    why_you: {
      confirmed_assets: string[];
      what_others_miss: string;
      evidence_gathering_method: string;
    };
    how_to_shoot: {
      first_frame: string;
      hook_3s: string;
      mid_evidence: string;
      end_payoff: string;
      format_name: string;
      platform: string;
      estimated_duration_sec: number;
      prep_and_shoot_minutes: number;
      min_materials: string;
      first_step: string;
      alt_format_tradeoff: string;
    };
    what_to_learn: {
      primary_metric: string;
      guardrail_metric: string;
      window: string;
      baseline_comparison: string;
      failure_signal: string;
      next_single_variable: string;
      why_watch_next: string;
    };
  };
  score_breakdown: {
    dimensions: Record<string, { score: number | null; basis: string }>;
    known_score: number;
    max_known_score: number;
    coverage_count: number;
    unknown_fields: string[];
    external_demand_strength: string;
    trend_status: string;
    note: string;
  };
  feasibility: {
    passed: boolean;
    blockers: string[];
    adaptations: string[];
    must_correct_content: boolean;
  };
  reverse_check: {
    most_likely_failure: string;
    falsifying_evidence: string;
    half_time_validation: string;
  };
}

interface DecisionBundle {
  goal: string;
  goal_label?: string;
  budget_minutes: number;
  deadline_minutes: number | null;
  primary: DecisionCardData | null;
  backup: DecisionCardData | null;
  experiment: DecisionCardData | null;
  defer: DecisionCardData | null;
  missing_evidence_checklist: string[];
}

interface TrendSampleItem {
  signal_id: string;
  title: string;
  platform: string;
  source_board: string;
  rank: number | null;
  board_length: number | null;
  state: string;
  observed_at: string;
}

interface TrendPointItem {
  time: string;
  snapshot_count: number;
  avg_relative_pos: number | null;
  platforms_covered: number;
  coverage_annotation?: string;
  samples?: TrendSampleItem[];
}

interface FormatOption {
  id: string;
  name: string;
  default_cost_minutes: number;
}

interface BriefItem {
  id: string;
  version: number;
  raw_input: string;
  primary_goal: string;
  guardrail_metric: string;
  core_judgment: string;
  required_scene: string;
  forbidden_zones: string;
  platform: string;
  budget_minutes: number;
  deadline_minutes: number | null;
  production_mode: string;
  locked_items: Array<{ kind: string; text: string }>;
  conflicts: Array<{ conflict: string; minimal_adjustment: string }>;
  created_at: string;
}

interface DashboardData {
  offline_mode: boolean;
  active_account: {
    id: string;
    name: string;
    platform: string;
    primary_goal: string;
    today_time_minutes: number;
    camera_privacy_limits: string;
  } | null;
  decision_bundle: DecisionBundle | null;
  schedule: Array<{ episode: number; week: number; pair: string; topic: string; variable: string }>;
  pending_reviews: Array<{ id: string; actual_title: string; platform: string; primary_goal: string; publish_date: string }>;
  source_statuses: Array<{
    id: string;
    display_name: string;
    platform: string;
    board_type: string;
    status: string;
    last_success_at: string | null;
    last_failure_reason: string;
  }>;
  stats: {
    raw_today: number;
    dedup_today: number;
    usable_today: number;
    kernel_count: number;
    asset_count: number;
    to_shoot_count: number;
  };
  curated_six: Array<{
    id: string;
    title: string;
    platforms: string[];
    lifecycle: string;
    trend_status: string;
    evidence_count: number;
    is_example: boolean;
  }>;
  trend_chart: TrendPointItem[];
}

const DIM_LABELS: Record<string, string> = {
  problem_specificity: '受众问题具体度',
  goal_alignment: '本期目标匹配',
  creator_evidence: '个人证据说服力',
  format_payoff: '形式兑现力',
  series_potential: '连载潜力',
};

const REJECT_REASONS = [
  { code: 'no_time', label: '没时间' },
  { code: 'no_asset', label: '没素材' },
  { code: 'not_me', label: '不像我' },
  { code: 'already_done', label: '已经做过' },
  { code: 'wrong_audience', label: '受众不对' },
  { code: 'distrust_evidence', label: '不相信证据' },
];

export default function HomePage() {
  const router = useRouter();
  const { activeProjectId, activeAccountId, activeAccount, loadingContext, toast } = useWorkspace();

  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [bundle, setBundle] = useState<DecisionBundle | null>(null);
  const [loading, setLoading] = useState(false);

  // Live condition controls
  const [entryMode, setEntryMode] = useState<'rising_opportunity' | 'own_topic' | 'from_past_work'>('rising_opportunity');
  const [customTopic, setCustomTopic] = useState('');
  const [pastPublishId, setPastPublishId] = useState('');
  const [goal, setGoal] = useState('followers');
  const [budgetMinutes, setBudgetMinutes] = useState(60);
  const [deadlineMinutes, setDeadlineMinutes] = useState<string>('');
  const [diffSummary, setDiffSummary] = useState<{
    changed_condition: string;
    diffs: Array<{ field: string; before: string; after: string }>;
  } | null>(null);

  // Expanded evidence drawer & reject modal
  const [expandedCardId, setExpandedCardId] = useState<string | null>(null);
  const [rejectingCard, setRejectingCard] = useState<DecisionCardData | null>(null);
  const [rejectReason, setRejectReason] = useState('no_time');

  // Format swap, goal adjust, score override & per-card diff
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
  const [briefBudget, setBriefBudget] = useState(45);
  const [briefDeadline, setBriefDeadline] = useState('');
  const [briefMode, setBriefMode] = useState('真人口播');
  const [briefLockedKind, setBriefLockedKind] = useState<'sentence' | 'evidence' | 'shot'>('sentence');
  const [briefLockedText, setBriefLockedText] = useState('');
  const [briefLockedItems, setBriefLockedItems] = useState<Array<{ kind: string; text: string }>>([]);
  const [briefConflicts, setBriefConflicts] = useState<Array<{ conflict: string; minimal_adjustment: string }>>([]);

  // Trend chart drill-down
  const [selectedTrendTime, setSelectedTrendTime] = useState<string | null>(null);

  // SSE Scan progress
  const [scanning, setScanning] = useState(false);
  const [scanLogs, setScanLogs] = useState<Array<{ source_id: string; display_name?: string; status: string; error?: string; usable_count?: number }>>([]);

  // Clear project-scoped transient UI state whenever active project changes (strict client isolation)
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
        setGoal(data.active_account.primary_goal || 'followers');
        setBudgetMinutes(data.active_account.today_time_minutes || 60);
        setBriefPlatform(data.active_account.platform || '抖音');
        setBriefGoal(data.active_account.primary_goal || 'followers');
        setBriefBudget(data.active_account.today_time_minutes || 45);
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
  }) => {
    if (!activeProjectId || !activeAccountId) return;
    setLoading(true);
    try {
      const prevPrimary = bundle?.primary || bundle?.experiment || bundle?.defer;
      const useBriefId = explicitOverrides?.briefId !== undefined ? explicitOverrides.briefId : activeBriefId;
      const useGoal = explicitOverrides?.goal ?? goal;
      const useBudget = explicitOverrides?.budgetMinutes ?? budgetMinutes;
      const useDeadline = explicitOverrides?.deadlineMinutes !== undefined ? explicitOverrides.deadlineMinutes : deadlineMinutes;
      const usePlatform = explicitOverrides?.platform ?? null;
      const res = await apiFetch<DecisionBundle>(`/api/projects/${activeProjectId}/decisions/recommend`, {
        method: 'POST',
        body: JSON.stringify({
          account_id: activeAccountId,
          brief_id: useBriefId || null,
          entry_mode: entryMode,
          custom_topic: customTopic,
          past_publish_id: entryMode === 'from_past_work' ? pastPublishId || null : null,
          override_goal: useGoal,
          override_budget_minutes: useBudget,
          override_deadline_minutes: useDeadline ? Number(useDeadline) : null,
          override_platform: usePlatform,
        }),
      });
      setBundle(res);
      setManualCardOrder(null);
      setCardDiffMap({});

      // Compute visible before/after diff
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
    if (pickedBudget) setBriefBudget(Math.max(5, Math.min(600, Number(pickedBudget))));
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
          budget_minutes: briefBudget,
          deadline_minutes: briefDeadline ? Number(briefDeadline) : null,
          production_mode: briefMode,
          locked_items: briefLockedItems,
        }),
      });
      setActiveBriefId(res.id);
      setBriefConflicts(res.conflicts || []);
      setGoal(briefGoal);
      setBudgetMinutes(briefBudget);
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
        budgetMinutes: briefBudget,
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
        override_budget_minutes: budgetMinutes,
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
      const res = await apiFetch<{
        recommendation: DecisionCardData;
      }>(`/api/projects/${activeProjectId}/decisions/${recId}/feedback`, {
        method: 'POST',
        body: JSON.stringify({
          action: 'score_override',
          score_overrides: { [dimKey]: newScore },
          note: `将「${DIM_LABELS[dimKey] || dimKey}」由 ${oldScore ?? '未知'} 校准为 ${newScore}/2`,
        }),
      });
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
      const resp = await apiFetch<{ job_id: string; stream_url: string }>(
        `/api/projects/${activeProjectId}/radar/scan`,
        {
          method: 'POST',
          body: JSON.stringify({
            force_offline: dashboard?.offline_mode || false,
          }),
        }
      );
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
      es.addEventListener('error', () => {
        es.close();
        setScanning(false);
        void loadDashboard();
      });
    } catch (e) {
      setScanning(false);
      toast(e instanceof Error ? e.message : '触发扫描失败', 'error');
    }
  };

  if (loadingContext) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-20 rounded-lg bg-muted" />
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

  const activeTrendPoint: TrendPointItem | null =
    dashboard?.trend_chart?.find((p) => p.time === selectedTrendTime) ||
    (dashboard?.trend_chart?.length ? dashboard.trend_chart[dashboard.trend_chart.length - 1] : null);

  return (
    <div className="space-y-6">
      {/* Top Decision Control Header */}
      <section className="ks-card p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-lg font-semibold flex items-center gap-2">
              今日创作决策台
              <span className="ks-badge bg-secondary text-secondary-foreground">
                {activeAccount.name} · {activeAccount.platform}
              </span>
            </h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              先过硬约束门禁（工时/截止/素材授权/出镜隐私），再做可解释分项排序，绝不把适配度写成爆火概率。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setBriefPanelOpen((v) => !v)}
              className={`ks-btn text-xs ${briefPanelOpen || activeBriefId ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200 border border-indigo-300 dark:border-indigo-800' : 'bg-secondary text-secondary-foreground'}`}
            >
              <ClipboardList className="w-3.5 h-3.5" />
              {activeBriefId ? '本期任务 Brief（已生效）' : '本期任务 Brief'}
            </button>
            <button
              type="button"
              onClick={handleManualScan}
              disabled={scanning}
              className="ks-btn-secondary text-xs"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
              {scanning ? '逐源扫描中...' : '手动巡检数据源'}
            </button>
            <Link href="/studio" className="ks-btn-primary text-xs">
              进入创作台 <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>

        {/* 3 Entry Modes + Live Constraint Controls */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 pt-2 border-t">
          <div className="md:col-span-3">
            <label className="block text-[11px] text-muted-foreground mb-1">从哪里开始</label>
            <select
              value={entryMode}
              onChange={(e) => setEntryMode(e.target.value as typeof entryMode)}
              className="ks-input text-xs"
            >
              <option value="rising_opportunity">1. 找正在升温的机会 / 已有素材</option>
              <option value="own_topic">2. 带着自己的主题找拍法</option>
              <option value="from_past_work">3. 用一条旧作品决定下一期</option>
            </select>
          </div>

          <div className="md:col-span-3">
            {entryMode === 'from_past_work' ? (
              <>
                <label className="block text-[11px] text-muted-foreground mb-1">选择用于决定下一期的旧作品</label>
                <select
                  value={pastPublishId}
                  onChange={(e) => setPastPublishId(e.target.value)}
                  className="ks-input text-xs"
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
                <label className="block text-[11px] text-muted-foreground mb-1">
                  {entryMode === 'own_topic' ? '输入你今天想拍的主题' : '可选：补充聚焦关键词'}
                </label>
                <input
                  type="text"
                  value={customTopic}
                  onChange={(e) => setCustomTopic(e.target.value)}
                  placeholder="例如：两个 offer 差多少钱 / 同一客户多次填表去重"
                  className="ks-input text-xs"
                />
              </>
            )}
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] text-muted-foreground mb-1">本期主目标</label>
            <select value={goal} onChange={(e) => setGoal(e.target.value)} className="ks-input text-xs">
              {Object.entries(GOAL_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-1">
            <label className="block text-[11px] text-muted-foreground mb-1">工时(分)</label>
            <input
              type="number"
              min={5}
              max={600}
              value={budgetMinutes}
              onChange={(e) => setBudgetMinutes(Number(e.target.value) || 30)}
              className="ks-input text-xs"
            />
          </div>

          <div className="md:col-span-1">
            <label className="block text-[11px] text-muted-foreground mb-1">截止(分)</label>
            <input
              type="number"
              min={5}
              placeholder="不限"
              value={deadlineMinutes}
              onChange={(e) => setDeadlineMinutes(e.target.value)}
              className="ks-input text-xs"
            />
          </div>

          <div className="md:col-span-2 flex items-end">
            <button type="button" onClick={() => runReRecommend()} disabled={loading} className="ks-btn-primary w-full text-xs">
              {loading ? '计算中...' : '按当前条件重排'}
            </button>
          </div>
        </div>

        {/* Collapsible Brief (本期任务) Drawer */}
        {briefPanelOpen && (
          <form onSubmit={handleSaveBrief} className="rounded-lg border bg-secondary/25 p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold text-sm flex items-center gap-1.5">
                <ClipboardList className="w-4 h-4 text-primary" /> 本期任务（Brief）· 自由描述提取、硬约束冲突检测与内容锁定
              </div>
              <div className="flex items-center gap-2">
                {briefs.length > 0 && (
                  <select
                    aria-label="切换历史本期任务"
                    value={activeBriefId || ''}
                    onChange={(e) => {
                      const bid = e.target.value || null;
                      setActiveBriefId(bid);
                      const found = briefs.find((b) => b.id === bid);
                      if (found) {
                        setBriefRawInput(found.raw_input);
                        setBriefCoreJudgment(found.core_judgment);
                        setBriefScene(found.required_scene);
                        setBriefForbidden(found.forbidden_zones);
                        setBriefPlatform(found.platform);
                        setBriefGoal(found.primary_goal);
                        setBriefGuardrail(found.guardrail_metric);
                        setBriefBudget(found.budget_minutes);
                        setBriefDeadline(found.deadline_minutes ? String(found.deadline_minutes) : '');
                        setBriefMode(found.production_mode);
                        setBriefLockedItems(found.locked_items || []);
                        setBriefConflicts(found.conflicts || []);
                      }
                    }}
                    className="ks-input text-xs py-1 w-48"
                  >
                    <option value="">新建本期任务...</option>
                    {briefs.map((b) => (
                      <option key={b.id} value={b.id}>
                        v{b.version} · {b.core_judgment.slice(0, 18) || b.platform}
                      </option>
                    ))}
                  </select>
                )}
                <button type="button" onClick={() => setBriefPanelOpen(false)} className="ks-btn-ghost p-1" aria-label="收起本期任务">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[11px] text-muted-foreground">自由描述本期想法（支持自然语言提取工时/目标/平台）</label>
                <button type="button" onClick={extractBriefFromRaw} className="ks-btn-secondary py-1 px-2 text-[11px]">
                  提取可改摘要
                </button>
              </div>
              <textarea
                rows={2}
                value={briefRawInput}
                onChange={(e) => setBriefRawInput(e.target.value)}
                placeholder="例如：今天只有 40 分钟，想在抖音发一条涨粉视频，帮手握两个 offer 的读者算清通勤真实时薪，不要讲空洞职场鸡汤..."
                className="ks-input text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              <div>
                <label className="text-[11px] text-muted-foreground">必选主目标</label>
                <select value={briefGoal} onChange={(e) => setBriefGoal(e.target.value)} className="ks-input text-xs">
                  {Object.entries(GOAL_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-[11px] text-muted-foreground">可选护栏指标</label>
                <select value={briefGuardrail} onChange={(e) => setBriefGuardrail(e.target.value)} className="ks-input text-xs">
                  <option value="unfollow_rate">取关率</option>
                  <option value="negative_feedback">负面反馈/踩雷</option>
                  <option value="target_audience_ratio">目标人群占比</option>
                  <option value="cost_minutes">制作工时不超支</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] text-muted-foreground">目标平台</label>
                <select value={briefPlatform} onChange={(e) => setBriefPlatform(e.target.value)} className="ks-input text-xs">
                  <option value="抖音">抖音</option>
                  <option value="小红书">小红书</option>
                  <option value="B站">B站</option>
                  <option value="视频号">视频号</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] text-muted-foreground">制作方式</label>
                <select value={briefMode} onChange={(e) => setBriefMode(e.target.value)} className="ks-input text-xs">
                  <option value="真人口播">真人口播</option>
                  <option value="手部纸笔/录屏演示">手部纸笔/录屏演示</option>
                  <option value="图文页序">图文页序</option>
                  <option value="互动工具演示">互动工具演示</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
              <div className="lg:col-span-2">
                <label className="text-[11px] text-muted-foreground">想讲的核心判断（可编辑摘要）</label>
                <input value={briefCoreJudgment} onChange={(e) => setBriefCoreJudgment(e.target.value)} placeholder="一句话核心判断" className="ks-input text-xs" />
              </div>
              <div>
                <label className="text-[11px] text-muted-foreground">必用具体场景</label>
                <input value={briefScene} onChange={(e) => setBriefScene(e.target.value)} placeholder="如：明早回复两份 offer" className="ks-input text-xs" />
              </div>
              <div>
                <label className="text-[11px] text-muted-foreground">禁区/禁词（逗号分隔）</label>
                <input value={briefForbidden} onChange={(e) => setBriefForbidden(e.target.value)} placeholder="如：鸡汤, 编造亲历" className="ks-input text-xs" />
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <div>
                  <label className="text-[11px] text-muted-foreground">工时(分)</label>
                  <input type="number" min={5} value={briefBudget} onChange={(e) => setBriefBudget(Number(e.target.value) || 30)} className="ks-input text-xs" />
                </div>
                <div>
                  <label className="text-[11px] text-muted-foreground">截止(分)</label>
                  <input type="number" min={1} placeholder="不限" value={briefDeadline} onChange={(e) => setBriefDeadline(e.target.value)} className="ks-input text-xs" />
                </div>
              </div>
            </div>

            {/* Locked items (原话 / 证据 / 镜头) */}
            <div className="rounded border bg-card p-2.5 space-y-2">
              <div className="font-medium flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5 text-primary" /> 锁定本期不可改项（原话 / 证据 / 镜头）
              </div>
              <div className="flex flex-wrap gap-2">
                <select
                  value={briefLockedKind}
                  onChange={(e) => setBriefLockedKind(e.target.value as typeof briefLockedKind)}
                  className="ks-input text-xs w-32"
                >
                  <option value="sentence">锁定一句原话</option>
                  <option value="evidence">锁定关键证据</option>
                  <option value="shot">锁定必拍镜头</option>
                </select>
                <input
                  value={briefLockedText}
                  onChange={(e) => setBriefLockedText(e.target.value)}
                  placeholder="输入要锁定的原话、证据或镜头描述..."
                  className="ks-input text-xs flex-1 min-w-[200px]"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!briefLockedText.trim()) return;
                    setBriefLockedItems((prev) => [...prev, { kind: briefLockedKind, text: briefLockedText.trim() }]);
                    setBriefLockedText('');
                  }}
                  className="ks-btn-secondary text-xs"
                >
                  <Plus className="w-3.5 h-3.5" /> 添加锁定
                </button>
              </div>
              {briefLockedItems.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {briefLockedItems.map((it, idx) => (
                    <span key={idx} className="ks-badge bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200 gap-1">
                      🔒 [{it.kind === 'sentence' ? '原话' : it.kind === 'evidence' ? '证据' : '镜头'}] {it.text}
                      <button
                        type="button"
                        onClick={() => setBriefLockedItems((prev) => prev.filter((_, i) => i !== idx))}
                        className="ml-1 hover:text-rose-600"
                        aria-label="移除锁定"
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {briefConflicts.length > 0 && (
              <div className="rounded border border-rose-300 bg-rose-50 dark:bg-rose-950/40 dark:border-rose-800 p-3 space-y-1.5">
                <div className="font-semibold text-rose-800 dark:text-rose-200 flex items-center gap-1.5">
                  <ShieldAlert className="w-4 h-4" /> 检测到硬性限制冲突与最小调整方案：
                </div>
                {briefConflicts.map((cf, idx) => (
                  <div key={idx} className="text-xs space-y-0.5">
                    <div className="text-rose-700 dark:text-rose-300">• 冲突：{cf.conflict}</div>
                    <div className="text-foreground">→ 最小调整：{cf.minimal_adjustment}</div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end gap-2">
              {activeBriefId && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveBriefId(null);
                    setBriefConflicts([]);
                    toast('已解除当前 Brief 绑定', 'info');
                  }}
                  className="ks-btn-ghost text-xs"
                >
                  解除绑定
                </button>
              )}
              <button type="submit" className="ks-btn-primary text-xs">
                保存本期任务并按此重排
              </button>
            </div>
          </form>
        )}

        {/* Live Before/After Diff Banner */}
        {diffSummary && (
          <div className="rounded-md bg-secondary/70 border p-3 text-xs space-y-1.5">
            <div className="font-medium text-foreground">
              条件变动对比（{diffSummary.changed_condition}）：
            </div>
            {diffSummary.diffs.length === 0 ? (
              <div className="text-muted-foreground">当前条件下首选结构未变化，建议尝试切换目标（如涨粉↔工具使用）或压缩工时至 20 分钟观察约束反转。</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {diffSummary.diffs.map((d, i) => (
                  <div key={i} className="rounded bg-card border px-2.5 py-1.5">
                    <span className="text-muted-foreground">{d.field}：</span>
                    <span className="line-through text-muted-foreground mr-1">{d.before}</span>
                    <span className="font-semibold text-primary">→ {d.after}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* SSE Live Scan Progress */}
        {scanLogs.length > 0 && (
          <div className="rounded-md border bg-muted/40 p-3 text-xs space-y-1">
            <div className="font-medium">本次逐源巡检进度（SSE 实时流）：</div>
            <div className="flex flex-wrap gap-2">
              {scanLogs.map((l, idx) => (
                <span
                  key={idx}
                  className={`ks-badge ${
                    l.status === 'ok'
                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
                      : l.status === 'offline'
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200'
                  }`}
                  title={l.error || ''}
                >
                  {l.display_name || l.source_id}: {l.status === 'ok' ? `可用 ${l.usable_count ?? 0}` : l.status}
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Missing Evidence Checklist (when no feasible primary) */}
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

      {/* Main Decision Cards */}
      <section className="grid grid-cols-1 xl:grid-cols-3 gap-4">
        {cardsToShow.map((card) => {
          const meta = DECISION_LABELS[card.decision] || DECISION_LABELS.backup;
          const isExpanded = expandedCardId === card.id;
          const cp = card.card_payload;
          return (
            <article key={card.id} className={`ks-card p-4 flex flex-col justify-between gap-4 ${card.status === 'rejected' ? 'opacity-65 border-rose-300' : ''}`}>
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`ks-badge ${meta.color}`}>{meta.label}</span>
                    {card.status === 'rejected' && (
                      <span className="ks-badge bg-rose-600 text-white">已标不感兴趣</span>
                    )}
                    <span className="ks-badge bg-secondary text-secondary-foreground">
                      {card.format_name || cp.how_to_shoot.format_name}
                    </span>
                    <span className="ks-badge bg-muted text-muted-foreground gap-1">
                      <Clock className="w-3 h-3" />
                      {card.cost_minutes} 分钟
                    </span>
                  </div>
                  <div className="text-right text-[11px] text-muted-foreground shrink-0">
                    已知项 {card.score_breakdown.known_score}/{card.score_breakdown.max_known_score}
                    {card.score_breakdown.unknown_fields.length > 0 && (
                      <div className="text-amber-600 dark:text-amber-400">
                        未知 {card.score_breakdown.unknown_fields.length} 项
                      </div>
                    )}
                  </div>
                </div>

                {card.feasibility.must_correct_content && (
                  <div className="rounded bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 px-2.5 py-1.5 text-xs text-rose-800 dark:text-rose-200 flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    新证据与原判断冲突：即使赶得上发布，也必须先更正内容结论！
                  </div>
                )}

                <div>
                  <h2 className="text-base font-semibold leading-snug">{cp.what_to_shoot.title}</h2>
                  <p className="text-xs text-muted-foreground mt-1">
                    <strong>具体场景：</strong>
                    {cp.what_to_shoot.concrete_scene}
                  </p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    <strong>观众带走：</strong>
                    {cp.what_to_shoot.takeaway}
                  </p>
                </div>

                {/* Quick 5-part Highlights */}
                <div className="space-y-2 text-xs border-t pt-2.5">
                  <div>
                    <span className="font-semibold text-foreground">首帧与前三秒：</span>
                    <span className="text-muted-foreground">{cp.how_to_shoot.hook_3s}</span>
                  </div>
                  <div>
                    <span className="font-semibold text-foreground">第一步动作：</span>
                    <span className="text-muted-foreground">{cp.how_to_shoot.first_step}</span>
                  </div>
                  <div>
                    <span className="font-semibold text-foreground">外部信号状态：</span>
                    <span className="text-muted-foreground">{cp.why_now.trend_statement}</span>
                  </div>
                  <div>
                    <span className="font-semibold text-foreground">发完看什么：</span>
                    <span className="text-primary font-medium">{card.primary_metric}</span>
                    <span className="text-muted-foreground">（窗口 {card.window}｜护栏：{card.guardrail}）</span>
                  </div>
                </div>

                {/* Feasibility blockers if deferred */}
                {!card.feasibility.passed && card.feasibility.blockers.length > 0 && (
                  <div className="rounded bg-rose-50/70 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 p-2.5 text-xs space-y-1">
                    <div className="font-semibold text-rose-800 dark:text-rose-200">暂缓原因与改法：</div>
                    {card.feasibility.blockers.map((b, i) => (
                      <p key={i} className="text-rose-700 dark:text-rose-300">• {b}</p>
                    ))}
                    {card.feasibility.adaptations.map((a, i) => (
                      <p key={i} className="text-foreground">→ {a}</p>
                    ))}
                  </div>
                )}

                {/* Per-Card Before/After Diff Banner (from swap_format / adjust_goal / score_override) */}
                {cardDiffMap[card.id]?.length ? (
                  <div className="rounded bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 p-2 text-[11px] space-y-1">
                    <div className="font-semibold text-indigo-800 dark:text-indigo-200">改动前后差异与原因：</div>
                    {cardDiffMap[card.id].map((line, i) => (
                      <div key={i} className="text-foreground">• {line}</div>
                    ))}
                  </div>
                ) : null}

                {/* Expandable Full Evidence, 0-2 Scores & Reverse Check */}
                {isExpanded && (
                  <div className="space-y-3 border-t pt-3 text-xs">
                    <div>
                      <div className="font-semibold mb-1">为什么是你（禁止编造亲历）</div>
                      {cp.why_you.confirmed_assets.length > 0 ? (
                        <ul className="list-disc pl-4 space-y-0.5 text-muted-foreground">
                          {cp.why_you.confirmed_assets.map((line, i) => (
                            <li key={i}>{line}</li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-amber-700 dark:text-amber-300">{cp.why_you.evidence_gathering_method}</p>
                      )}
                      <p className="text-muted-foreground mt-1">{cp.why_you.what_others_miss}</p>
                    </div>

                    <div>
                      <div className="font-semibold mb-1">为什么是现在（热度 / 需求 / 推断分列）</div>
                      <p className="text-muted-foreground">• 热度：{cp.why_now.heat_vs_demand_vs_inference.heat}</p>
                      <p className="text-muted-foreground">• 需求：{cp.why_now.heat_vs_demand_vs_inference.demand}</p>
                      <p className="text-muted-foreground">• 供给缺口：{cp.why_now.heat_vs_demand_vs_inference.supply_gap}</p>
                      <p className="text-muted-foreground">• 放弃时效条件：{cp.why_now.abandon_timeliness_rule}</p>
                    </div>

                    <div>
                      <div className="font-semibold mb-1 flex items-center justify-between">
                        <span>分项适配评估（0~2 分，未知单列）</span>
                        <span className="text-[10px] font-normal text-muted-foreground flex items-center gap-1">
                          <SlidersHorizontal className="w-3 h-3" /> 点分值可人工纠正并重排
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        {Object.entries(card.score_breakdown.dimensions).map(([k, v]) => (
                          <div key={k} className="bg-secondary/40 rounded px-2 py-1.5 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium shrink-0">{DIM_LABELS[k] || k}</span>
                              <div className="flex items-center gap-1 shrink-0">
                                {[0, 1, 2].map((val) => (
                                  <button
                                    key={val}
                                    type="button"
                                    onClick={() => handleScoreOverride(card, k, val)}
                                    className={`px-1.5 py-0.5 rounded font-mono text-[10px] border transition-colors ${
                                      v.score === val
                                        ? 'bg-primary text-primary-foreground border-primary'
                                        : 'bg-card hover:bg-accent text-muted-foreground'
                                    }`}
                                    title={`人工纠正「${DIM_LABELS[k] || k}」为 ${val}/2 并重排`}
                                  >
                                    {val}
                                  </button>
                                ))}
                                <span className="font-mono font-semibold text-[11px] ml-1 w-8 text-right">
                                  {v.score === null ? '未知' : `${v.score}/2`}
                                </span>
                              </div>
                            </div>
                            <div className="text-[11px] text-muted-foreground">{v.basis}</div>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="rounded bg-muted/60 p-2.5 space-y-1">
                      <div className="font-semibold">反向检查</div>
                      <p className="text-muted-foreground">• 最可能失败：{card.reverse_check.most_likely_failure}</p>
                      <p className="text-muted-foreground">• 推翻证据：{card.reverse_check.falsifying_evidence}</p>
                      <p className="text-muted-foreground">• 半成本验证：{card.reverse_check.half_time_validation}</p>
                    </div>
                  </div>
                )}

                {/* Inline Swap Format / Adjust Goal Panel */}
                {swapOpenCardId === card.id && (
                  <div className="rounded border bg-secondary/40 p-2.5 text-xs space-y-1.5">
                    <div className="font-medium flex items-center justify-between">
                      <span>切换该方案表达形式（实时更新耗时与对比）</span>
                      <button type="button" onClick={() => setSwapOpenCardId(null)} className="text-muted-foreground hover:text-foreground">×</button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {formats.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => handleSwapFormat(card, f.id)}
                          className="px-2 py-1 rounded border bg-card hover:bg-primary hover:text-primary-foreground text-[11px] transition-colors"
                        >
                          {f.name} ({f.default_cost_minutes}分)
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {goalOpenCardId === card.id && (
                  <div className="rounded border bg-secondary/40 p-2.5 text-xs space-y-1.5">
                    <div className="font-medium flex items-center justify-between">
                      <span>调整该方案主目标（同步切换考核口径与窗口）</span>
                      <button type="button" onClick={() => setGoalOpenCardId(null)} className="text-muted-foreground hover:text-foreground">×</button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {Object.entries(GOAL_LABELS).map(([k, v]) => (
                        <button
                          key={k}
                          type="button"
                          onClick={() => handleAdjustGoal(card, k)}
                          className="px-2 py-1 rounded border bg-card hover:bg-primary hover:text-primary-foreground text-[11px] transition-colors"
                        >
                          {v}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Card Action Bar */}
              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t">
                {card.decision !== 'defer' && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleAdopt(card, true)}
                      className="ks-btn-primary text-xs flex-1"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> 采纳并去创作台
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAdopt(card, false)}
                      className="ks-btn-secondary text-xs"
                    >
                      仅进看板
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setGoalOpenCardId(null);
                    setSwapOpenCardId(swapOpenCardId === card.id ? null : card.id);
                  }}
                  className="ks-btn-ghost text-xs"
                >
                  <Repeat className="w-3.5 h-3.5" /> 换拍法
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSwapOpenCardId(null);
                    setGoalOpenCardId(goalOpenCardId === card.id ? null : card.id);
                  }}
                  className="ks-btn-ghost text-xs"
                >
                  <Target className="w-3.5 h-3.5" /> 调目标
                </button>
                <button
                  type="button"
                  onClick={() => setExpandedCardId(isExpanded ? null : card.id)}
                  className="ks-btn-ghost text-xs"
                >
                  <Eye className="w-3.5 h-3.5" /> {isExpanded ? '收起证据' : '查看证据'}
                </button>
                <button
                  type="button"
                  onClick={() => handleDeferOrReject(card, 'defer')}
                  className="ks-btn-ghost text-xs"
                  title="暂缓"
                >
                  <PauseCircle className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setRejectingCard(card)}
                  className="ks-btn-ghost text-xs"
                  title="不感兴趣"
                >
                  <ThumbsDown className="w-3.5 h-3.5" />
                </button>
              </div>
            </article>
          );
        })}
      </section>

      {/* Reject Reason Modal */}
      {rejectingCard && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="ks-card p-5 max-w-md w-full space-y-4">
            <h3 className="font-semibold text-sm">记录不感兴趣原因（与发布表现分开存储）</h3>
            <div className="grid grid-cols-2 gap-2">
              {REJECT_REASONS.map((r) => (
                <button
                  key={r.code}
                  type="button"
                  onClick={() => setRejectReason(r.code)}
                  className={`px-3 py-2 rounded-md border text-xs text-left ${
                    rejectReason === r.code ? 'border-primary bg-primary/10 text-primary font-medium' : 'hover:bg-accent'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRejectingCard(null)} className="ks-btn-secondary text-xs">
                取消
              </button>
              <button
                type="button"
                onClick={() => handleDeferOrReject(rejectingCard, 'reject', rejectReason)}
                className="ks-btn-primary text-xs"
              >
                确认记录
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Stats Strip */}
      {dashboard && (
        <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { label: '今日原始线索', value: dashboard.stats.raw_today },
            { label: '今日去重后', value: dashboard.stats.dedup_today },
            { label: '今日可用数', value: dashboard.stats.usable_today },
            { label: '个人有效素材', value: dashboard.stats.asset_count },
            { label: '常青母题数', value: dashboard.stats.kernel_count },
            { label: '看板待拍摄', value: dashboard.stats.to_shoot_count },
          ].map((st) => (
            <div key={st.label} className="ks-card p-3">
              <div className="text-xs text-muted-foreground">{st.label}</div>
              <div className="text-xl font-semibold mt-1">{st.value}</div>
            </div>
          ))}
        </section>
      )}

      {/* Lower Deck: Source Health + Curated 6 + Trend Chart + Schedule + Pending Reviews */}
      {dashboard && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Curated 6 & Trend Chart */}
          <div className="lg:col-span-7 space-y-4">
            <div className="ks-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold flex items-center gap-1.5">
                  <Flame className="w-4 h-4 text-primary" />
                  {dashboard.offline_mode ? '离线本地精选线索（已隐藏实时热榜）' : '精选六条线索'}
                </h2>
                <Link href="/radar" className="text-xs text-primary hover:underline">
                  进入机会雷达 →
                </Link>
              </div>
              {dashboard.curated_six.length === 0 ? (
                <p className="text-xs text-muted-foreground py-4 text-center">
                  {dashboard.offline_mode
                    ? '离线模式下不展示实时热榜。你可以在「机会雷达」粘贴受众提问或直接用个人素材决策。'
                    : '暂无入库线索，点击上方「手动巡检数据源」或在「机会雷达」导入。'}
                </p>
              ) : (
                <div className="divide-y">
                  {dashboard.curated_six.map((item) => (
                    <div key={item.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-medium truncate">
                          {item.is_example && <span className="text-indigo-600 dark:text-indigo-400 mr-1">[示例]</span>}
                          {item.title}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          来源：{item.platforms.join(' / ')} · 证据 {item.evidence_count} 份 · 趋势：{item.trend_status}
                        </div>
                      </div>
                      <Link href={`/radar?cluster=${item.id}`} className="ks-btn-ghost text-xs shrink-0">
                        拆解
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="ks-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">观测快照覆盖趋势（真实采样时间轴 · 点击下钻样本）</h2>
                <span className="text-[11px] text-muted-foreground">标注快照数与平台覆盖变化</span>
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
                        <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                        <XAxis dataKey="time" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Line type="monotone" dataKey="snapshot_count" name="观测快照数" stroke="#6366f1" strokeWidth={2} activeDot={{ r: 6 }} />
                        <Line type="monotone" dataKey="platforms_covered" name="覆盖平台数" stroke="#10b981" strokeWidth={2} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>

                  {/* Clickable time bucket pills for reliable mouse & keyboard drill-down */}
                  <div className="flex flex-wrap gap-1.5">
                    {dashboard.trend_chart.map((pt) => (
                      <button
                        key={pt.time}
                        type="button"
                        onClick={() => setSelectedTrendTime(pt.time)}
                        className={`px-2 py-0.5 rounded-full text-[11px] border transition-colors ${
                          activeTrendPoint?.time === pt.time
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-secondary/50 hover:bg-accent'
                        }`}
                      >
                        {pt.time} ({pt.snapshot_count}条/{pt.platforms_covered}平台)
                      </button>
                    ))}
                  </div>

                  {/* Drill-down real observation samples panel */}
                  {activeTrendPoint && (
                    <div className="rounded-md border bg-secondary/30 p-3 space-y-2 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold">
                          时间窗「{activeTrendPoint.time}」真实观测样本（{activeTrendPoint.samples?.length ?? 0} 条预览）
                        </span>
                        <span className="ks-badge bg-card border text-[11px]">
                          {activeTrendPoint.coverage_annotation || `覆盖 ${activeTrendPoint.platforms_covered} 个平台`}
                        </span>
                      </div>
                      {activeTrendPoint.samples && activeTrendPoint.samples.length > 0 ? (
                        <div className="divide-y max-h-40 overflow-y-auto">
                          {activeTrendPoint.samples.map((sm, idx) => (
                            <div key={`${sm.signal_id}_${idx}`} className="py-1.5 flex items-center justify-between gap-2">
                              <span className="truncate font-medium">{sm.title}</span>
                              <span className="text-[11px] text-muted-foreground shrink-0">
                                {sm.platform}/{sm.source_board} · {sm.rank ? `第${sm.rank}名` : '无榜位'} · {sm.state === 'on_board' ? '在榜' : sm.state === 'off_board' ? '出榜' : '采集失败'}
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
          </div>

          {/* Right Column: Schedule, Pending Reviews, Source Health */}
          <div className="lg:col-span-5 space-y-4">
            <div className="ks-card p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">首轮 6 条起号排期</h2>
                <Link href="/personas" className="text-xs text-primary hover:underline">
                  生成/调整排期 →
                </Link>
              </div>
              {dashboard.schedule.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  尚未生成栏目假设与 6 条排期，可前往「人设项目」一键基于真实素材生成。
                </p>
              ) : (
                <div className="space-y-1.5 text-xs">
                  {dashboard.schedule.slice(0, 6).map((ep) => (
                    <div key={ep.episode} className="flex items-center justify-between gap-2 bg-secondary/40 rounded px-2.5 py-1.5">
                      <span className="font-medium">
                        第{ep.episode}期（W{ep.week} · {ep.pair}）{ep.topic}
                      </span>
                      <span className="text-[11px] text-muted-foreground shrink-0">{ep.variable}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="ks-card p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">近期发布与待复盘</h2>
                <Link href="/kanban" className="text-xs text-primary hover:underline">
                  去复盘看板 →
                </Link>
              </div>
              {dashboard.pending_reviews.length === 0 ? (
                <p className="text-xs text-muted-foreground">暂无发布记录。零作品用户的第一个里程碑是完成一条有明确目标的真实发布。</p>
              ) : (
                <div className="space-y-1.5 text-xs">
                  {dashboard.pending_reviews.map((p) => (
                    <div key={p.id} className="flex items-center justify-between bg-secondary/40 rounded px-2.5 py-1.5">
                      <span className="truncate font-medium">{p.actual_title}</span>
                      <span className="text-[11px] text-muted-foreground shrink-0">
                        {p.platform} · {GOAL_LABELS[p.primary_goal] || p.primary_goal}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="ks-card p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">分来源健康状态</h2>
                <Link href="/settings" className="text-xs text-primary hover:underline">
                  管理数据源 →
                </Link>
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-xs">
                {dashboard.source_statuses.map((s) => (
                  <div
                    key={s.id}
                    className="rounded border px-2 py-1.5 flex items-center justify-between gap-1"
                    title={s.last_failure_reason || s.display_name}
                  >
                    <span className="truncate">{s.display_name}</span>
                    <span
                      className={`ks-badge shrink-0 ${
                        s.status === 'ready'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200'
                          : s.status === 'failed'
                          ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200'
                          : s.status === 'offline'
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-muted text-muted-foreground'
                      }`}
                    >
                      {s.status === 'ready' ? '已刷新' : s.status === 'failed' ? '失败' : s.status === 'offline' ? '离线' : '待巡检'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}

'use client';

import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowRight,
  Bell,
  ExternalLink,
  FilePlus2,
  GitMerge,
  Globe,
  Layers,
  Loader2,
  MessageSquare,
  Plus,
  Radar as RadarIcon,
  RefreshCw,
  RotateCcw,
  Rss,
  Scale,
  Scissors,
  Search,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import { DraftGenerationProgress } from '@/components/DraftGenerationProgress';
import { useWorkspace } from '@/components/WorkspaceContext';
import {
  apiFetch,
  cleanExamplePrefix,
  COMPETITION_LABELS,
  LIFECYCLE_LABELS,
  SOURCE_TYPE_LABELS,
  TREND_LABELS,
} from '@/lib/api';
import { generateDraftWithProgress } from '@/lib/draftStream';

interface ClusterItem {
  id: string;
  title: string;
  entities: string[];
  platforms: string[];
  propagation_trail?: Array<{ kind?: string; source_title?: string; merged_at?: string }>;
  lifecycle: string;
  trend_status: string;
  evidence_count: number;
  snapshot_count: number;
  amateur_friendly: boolean;
  celebrity_downweighted: boolean;
  manual_locked?: boolean;
  is_example: boolean;
  l1: {
    event_summary?: string;
    surface_meme?: string;
    half_life?: string;
    verified_facts?: string[];
    title_only_inferences?: string[];
    remaining_window_note?: string;
  };
  l2: {
    conflict_type?: string;
    old_norm_vs_new_consensus?: string;
    audience_wants?: string;
    blocked_by?: string;
    cost_if_wrong?: string;
  };
  l3: {
    demand_type?: string;
    kernel_name?: string;
    evergreen_emotion_motif?: string;
    life_insight?: string;
    psych_mechanism?: string;
    three_scenarios?: string[];
  };
  counterexamples: string[];
  unknowns: string[];
  signals: Array<{
    id: string;
    raw_title?: string;
    raw_excerpt?: string;
    platform: string;
    source_board: string;
    aggregator_channel: string;
    rank: number | null;
    board_length: number | null;
    relative_position: number | null;
    metric_name: string;
    metric_value: number | null;
    canonical_url: string;
    observed_at: string;
  }>;
}

interface QuestionItem {
  id: string;
  question_text: string;
  source_type: string;
  source_scope: string;
  platform: string;
  hit_count: number;
  total_sample_size: number;
  dedup_method: string;
  comment_analysis_warning: string;
}

interface BenchmarkItem {
  id: string;
  author_handle: string;
  platform: string;
  format_type: string;
  title: string;
  views: number | null;
  saves: number | null;
  gives_verifiable_answer: string;
  comparable_count: number;
  baseline_median_views: number | null;
  baseline_multiplier: number | null;
  flags: string[];
}

interface SubscriptionItem {
  subscription_id: string;
  name: string;
  problem_keyword: string;
  platform: string;
  triggered: boolean;
  independent_authors_found: number;
  outperforming_benchmarks: number;
  scratch_minutes: number;
  reuse_minutes: number;
  pending_evidence_slots: string[];
  recommendation: string;
}

function RadarPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const clusterParam = searchParams.get('cluster');
  const { activeProjectId, activeAccountId, activeAccount, toast } = useWorkspace();

  const [tab, setTab] = useState<'clusters' | 'questions' | 'benchmarks' | 'subscriptions' | 'ingest'>('clusters');
  const [clusters, setClusters] = useState<ClusterItem[]>([]);
  const [selectedCluster, setSelectedCluster] = useState<ClusterItem | null>(null);
  const [questions, setQuestions] = useState<QuestionItem[]>([]);
  const [benchmarks, setBenchmarks] = useState<BenchmarkItem[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionItem[]>([]);
  const [audits, setAudits] = useState<Array<{ id: string; keyword: string; competition_level: string; summary: string; sampling_bias_note: string }>>([]);

  // Filters
  const [platformFilter, setPlatformFilter] = useState('全部');
  const [lifecycleFilter, setLifecycleFilter] = useState('all');
  const [evidenceFilter, setEvidenceFilter] = useState('all');
  const [amateurOnly, setAmateurOnly] = useState(false);
  const [clusterSearch, setClusterSearch] = useState('');

  // Cluster merge / split / AI reanalyze controls
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [splitSignalIds, setSplitSignalIds] = useState<string[]>([]);
  const [splitTitle, setSplitTitle] = useState('');
  const [reanalyzingId, setReanalyzingId] = useState<string | null>(null);
  const [sendingToStudio, setSendingToStudio] = useState(false);
  const [sendingStage, setSendingStage] = useState('');
  const [sendingStep, setSendingStep] = useState('');
  const [sendingTopic, setSendingTopic] = useState('');
  const draftAbortRef = useRef<AbortController | null>(null);

  // Formats for subscription selector
  const [formats, setFormats] = useState<Array<{ id: string; name: string }>>([]);

  // New Subscription Form
  const [subName, setSubName] = useState('');
  const [subKeyword, setSubKeyword] = useState('');
  const [subPlatform, setSubPlatform] = useState('全平台');
  const [subFormatId, setSubFormatId] = useState('');
  const [subScratchMins, setSubScratchMins] = useState(120);
  const [subReuseMins, setSubReuseMins] = useState(25);
  const [subPendingSlots, setSubPendingSlots] = useState('最新案例开头, 实测数据对比');

  // Batch CSV/JSON Ingest
  const [batchFormat, setBatchFormat] = useState<'csv' | 'json'>('csv');
  const [batchContent, setBatchContent] = useState('title,platform,excerpt\n跳槽谈薪怎么算隐性成本,小红书,通勤和加班时间如何折算\n表格去重怎么防止误删最新记录,B站,运营日常数据清洗');

  // Ingest forms
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteContent, setPasteContent] = useState('');
  const [urlInput, setUrlInput] = useState('');
  const [rssInput, setRssInput] = useState('');
  const [questionText, setQuestionText] = useState('');
  const [questionSource, setQuestionSource] = useState<'comment' | 'qa' | 'search' | 'dm' | 'support' | 'title_only'>('comment');
  const [bmkAuthor, setBmkAuthor] = useState('@对标作者');
  const [bmkTitle, setBmkTitle] = useState('');
  const [bmkViews, setBmkViews] = useState('12000');
  const [bmkVerifiable, setBmkVerifiable] = useState<'yes' | 'no' | 'unknown'>('no');
  const [bmkTag, setBmkTag] = useState('通勤');
  const [auditKeyword, setAuditKeyword] = useState('通勤');

  const [scanning, setScanning] = useState(false);

  useEffect(() => {
    draftAbortRef.current?.abort();
    draftAbortRef.current = null;
    setSendingToStudio(false);
    setSendingStage('');
    setSendingStep('');
    setSendingTopic('');
    setMergeTargetId('');
    setSplitSignalIds([]);
    setSplitTitle('');
    setSelectedCluster(null);
  }, [activeProjectId]);

  useEffect(() => {
    return () => {
      draftAbortRef.current?.abort();
    };
  }, []);

  const loadAll = useCallback(async () => {
    if (!activeProjectId) return;
    try {
      const qs = new URLSearchParams();
      if (platformFilter !== '全部') qs.set('platform', platformFilter);
      if (lifecycleFilter !== 'all') qs.set('lifecycle', lifecycleFilter);
      if (evidenceFilter !== 'all') qs.set('evidence_strength', evidenceFilter);
      if (amateurOnly) qs.set('amateur_only', 'true');
      const [cls, qlist, blist, slist, alist, flist] = await Promise.all([
        apiFetch<ClusterItem[]>(`/api/projects/${activeProjectId}/radar/clusters?${qs.toString()}`),
        apiFetch<QuestionItem[]>(`/api/projects/${activeProjectId}/radar/questions`),
        apiFetch<BenchmarkItem[]>(`/api/projects/${activeProjectId}/radar/benchmarks`),
        apiFetch<SubscriptionItem[]>(`/api/projects/${activeProjectId}/radar/subscriptions`),
        apiFetch<Array<{ id: string; keyword: string; competition_level: string; summary: string; sampling_bias_note: string }>>(
          `/api/projects/${activeProjectId}/radar/supply-audits`
        ),
        apiFetch<Array<{ id: string; name: string }>>(`/api/projects/${activeProjectId}/vault/formats`),
      ]);
      setClusters(cls);
      setSelectedCluster((prev) => {
        if (clusterParam) {
          const fromParam = cls.find((c) => c.id === clusterParam);
          if (fromParam) return fromParam;
        }
        return cls.find((c) => c.id === prev?.id) || cls[0] || null;
      });
      setSplitSignalIds([]);
      setQuestions(qlist);
      setBenchmarks(blist);
      setSubscriptions(slist);
      setAudits(alist);
      setFormats(flist);
    } catch (e) {
      toast(e instanceof Error ? e.message : '加载机会雷达失败', 'error');
    }
  }, [activeProjectId, platformFilter, lifecycleFilter, evidenceFilter, amateurOnly, clusterParam, toast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleScan = async () => {
    if (!activeProjectId) return;
    setScanning(true);
    try {
      const res = await apiFetch<{ job_id: string; stream_url: string; created_new?: boolean }>(`/api/projects/${activeProjectId}/radar/scan`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (res.created_new === false) {
        toast('10 分钟内已完成同批巡检，正在同步快照', 'info');
      }
      const es = new EventSource(res.stream_url);
      es.addEventListener('done', () => {
        es.close();
        setScanning(false);
        toast('公开热点源巡检完成', 'success');
        void loadAll();
      });
      es.addEventListener('error', async () => {
        es.close();
        try {
          const job = await apiFetch<{ status: string; error_message?: string }>(
            `/api/projects/${activeProjectId}/tasks/${res.job_id}`
          );
          if (job.status === 'failed') {
            toast(`巡检异常：${job.error_message || '请前往系统设置检查数据源'}`, 'error');
          } else if (job.status === 'completed') {
            toast('公开热点源巡检完成', 'success');
          } else {
            toast('实时连接波动，巡检仍在后台执行，请稍后刷新查看', 'info');
          }
        } catch {
          toast('实时连接中断，已尝试同步最新列表', 'info');
        } finally {
          setScanning(false);
          void loadAll();
        }
      });
    } catch (e) {
      setScanning(false);
      toast(e instanceof Error ? e.message : '扫描失败', 'error');
    }
  };

  const handleReanalyzeCluster = async (clusterId: string) => {
    if (!activeProjectId) return;
    setReanalyzingId(clusterId);
    try {
      const res = await apiFetch<{ generation_mode: string; fallback_scope?: string }>(
        `/api/projects/${activeProjectId}/radar/clusters/${clusterId}/reanalyze`,
        { method: 'POST' }
      );
      toast(
        res.generation_mode === 'local_rules'
          ? `已完成拆解（本地规则${res.fallback_scope ? `：${res.fallback_scope}` : ''}）`
          : `已完成 AI 深度三层剥洋葱拆解（${res.generation_mode}）`,
        'success'
      );
      await loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'AI 拆解失败', 'error');
    } finally {
      setReanalyzingId(null);
    }
  };

  const handleManualPaste = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || !pasteTitle.trim()) return;
    try {
      await apiFetch(`/api/projects/${activeProjectId}/radar/ingest/manual`, {
        method: 'POST',
        body: JSON.stringify({ title: pasteTitle, content: pasteContent }),
      });
      setPasteTitle('');
      setPasteContent('');
      toast('已入库并完成三层剥洋葱拆解', 'success');
      setTab('clusters');
      void loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : '投喂失败', 'error');
    }
  };

  const handleUrlIngest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || !urlInput.trim()) return;
    try {
      await apiFetch(`/api/projects/${activeProjectId}/radar/ingest/url`, {
        method: 'POST',
        body: JSON.stringify({ url: urlInput }),
      });
      setUrlInput('');
      toast('公开链接抓取并拆解成功', 'success');
      setTab('clusters');
      void loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : '链接抓取被拦截或失败', 'error');
    }
  };

  const handleRssIngest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || !rssInput.trim()) return;
    try {
      await apiFetch(`/api/projects/${activeProjectId}/radar/ingest/rss`, {
        method: 'POST',
        body: JSON.stringify({ url: rssInput }),
      });
      setRssInput('');
      toast('RSS 订阅已入库', 'success');
      setTab('clusters');
      void loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : 'RSS 解析失败', 'error');
    }
  };

  const handleAddQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || !questionText.trim()) return;
    try {
      const res = await apiFetch<{ created_clusters: number; merged_duplicates: number }>(
        `/api/projects/${activeProjectId}/radar/questions`,
        {
          method: 'POST',
          body: JSON.stringify([{ question_text: questionText, source_type: questionSource, source_scope: '手动录入受众原话' }]),
        }
      );
      setQuestionText('');
      toast(`入库完成：新建 ${res.created_clusters} 组，去重归并 ${res.merged_duplicates} 条`, 'success');
      void loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : '添加失败', 'error');
    }
  };

  const handleAddBenchmark = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || !bmkTitle.trim()) return;
    try {
      await apiFetch(`/api/projects/${activeProjectId}/radar/benchmarks`, {
        method: 'POST',
        body: JSON.stringify({
          author_handle: bmkAuthor,
          title: bmkTitle,
          views: Number(bmkViews) || 0,
          gives_verifiable_answer: bmkVerifiable,
          topic_tag: bmkTag,
        }),
      });
      setBmkTitle('');
      toast('已添加垂类作品样本', 'success');
      void loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : '添加失败', 'error');
    }
  };

  const handleSupplyAudit = async () => {
    if (!activeProjectId || !auditKeyword.trim()) return;
    try {
      await apiFetch(`/api/projects/${activeProjectId}/radar/supply-audit`, {
        method: 'POST',
        body: JSON.stringify({ keyword: auditKeyword }),
      });
      toast('已完成样本内供给缺口抽样统计', 'success');
      void loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : '抽样失败', 'error');
    }
  };

  const handleBatchIngest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || !batchContent.trim()) return;
    try {
      const res = await apiFetch<{ raw_count?: number; usable_count?: number }>(
        `/api/projects/${activeProjectId}/radar/ingest/batch`,
        {
          method: 'POST',
          body: JSON.stringify({ format: batchFormat, content: batchContent }),
        }
      );
      toast(`批量导入完成：解析 ${res.raw_count ?? 0} 条，可用 ${res.usable_count ?? 0} 条`, 'success');
      setTab('clusters');
      void loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : '批量导入失败', 'error');
    }
  };

  const handleMergeCluster = async () => {
    if (!activeProjectId || !selectedCluster || !mergeTargetId) return;
    try {
      await apiFetch(`/api/projects/${activeProjectId}/radar/clusters/merge`, {
        method: 'POST',
        body: JSON.stringify({ source_cluster_id: selectedCluster.id, target_cluster_id: mergeTargetId }),
      });
      setMergeTargetId('');
      toast('已人工合并事件簇并锁定（支持随时撤销）', 'success');
      void loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : '合并失败', 'error');
    }
  };

  const handleUndoMerge = async (clusterId: string) => {
    if (!activeProjectId) return;
    try {
      const res = await apiFetch<{ restored_signals: number }>(
        `/api/projects/${activeProjectId}/radar/clusters/${clusterId}/merge/undo`,
        { method: 'POST' }
      );
      toast(`已撤销上次合并，还原 ${res.restored_signals} 条线索为独立事件簇`, 'success');
      void loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : '撤销合并失败', 'error');
    }
  };

  const handleSplitCluster = async () => {
    if (!activeProjectId || !selectedCluster || splitSignalIds.length === 0) return;
    try {
      await apiFetch(`/api/projects/${activeProjectId}/radar/clusters/${selectedCluster.id}/split`, {
        method: 'POST',
        body: JSON.stringify({ signal_ids: splitSignalIds, new_title: splitTitle.trim() || null }),
      });
      setSplitSignalIds([]);
      setSplitTitle('');
      toast('已人工拆分为独立事件簇并锁定', 'success');
      void loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : '拆分失败', 'error');
    }
  };

  const handleRestoreWeight = async (clusterId: string) => {
    if (!activeProjectId) return;
    try {
      await apiFetch(`/api/projects/${activeProjectId}/radar/clusters/${clusterId}/restore-weight`, {
        method: 'PATCH',
      });
      toast('已手动恢复该事件簇权重并锁定', 'success');
      void loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : '恢复降权失败', 'error');
    }
  };

  const handleCreateSubscription = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || !subName.trim() || !subKeyword.trim()) return;
    try {
      await apiFetch(`/api/projects/${activeProjectId}/radar/subscriptions`, {
        method: 'POST',
        body: JSON.stringify({
          name: subName,
          problem_keyword: subKeyword,
          platform: subPlatform,
          format_id: subFormatId || null,
          scratch_minutes: subScratchMins,
          reuse_minutes: subReuseMins,
          pending_evidence_slots: subPendingSlots
            .split(/[,，\n]/)
            .map((s) => s.trim())
            .filter(Boolean),
        }),
      });
      setSubName('');
      setSubKeyword('');
      toast('已新建「受众问题 × 平台 × 形式」订阅规则', 'success');
      void loadAll();
    } catch (err) {
      toast(err instanceof Error ? err.message : '创建订阅失败', 'error');
    }
  };

  const sendToStudio = async (topicTitle: string) => {
    if (!activeProjectId || !activeAccountId) {
      toast('请先选择或创建一个账号', 'error');
      return;
    }
    if (sendingToStudio) return;
    const cleanTopic = cleanExamplePrefix(topicTitle);
    const controller = new AbortController();
    draftAbortRef.current = controller;
    setSendingToStudio(true);
    setSendingTopic(cleanTopic);
    setSendingStep('init');
    setSendingStage('正在初始化生成任务并融合博主五维风格...');
    try {
      const { draftId, fallbackScope } = await generateDraftWithProgress({
        projectId: activeProjectId,
        body: {
          account_id: activeAccountId,
          custom_topic: cleanTopic,
          platform: activeAccount?.platform || '抖音',
        },
        initialStage: '正在初始化生成任务并融合博主五维风格...',
        onStage: (message, meta) => {
          if (controller.signal.aborted || draftAbortRef.current !== controller) return;
          setSendingStage(message);
          if (meta?.stage) setSendingStep(meta.stage);
        },
        signal: controller.signal,
      });
      if (controller.signal.aborted || draftAbortRef.current !== controller) return;
      if (fallbackScope) {
        toast(`真模型调用未成功（${fallbackScope}），已由本地规则生成可用制作包`, 'info');
      } else {
        toast('已送往创作台生成初始制作包', 'success');
      }
      router.push(`/studio?draftId=${encodeURIComponent(draftId)}`);
    } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return;
      toast(e instanceof Error ? e.message : '跳转创作台失败', 'error');
    } finally {
      if (draftAbortRef.current === controller) {
        draftAbortRef.current = null;
        setSendingToStudio(false);
        setSendingStage('');
        setSendingStep('');
        setSendingTopic('');
      }
    }
  };

  const filteredClusters = clusterSearch.trim()
    ? clusters.filter((cl) => {
        const q = clusterSearch.trim().toLowerCase();
        return (
          cl.title.toLowerCase().includes(q) ||
          (cl.l3?.kernel_name || '').toLowerCase().includes(q) ||
          (cl.l1?.surface_meme || '').toLowerCase().includes(q) ||
          cl.platforms.some((p) => p.toLowerCase().includes(q))
        );
      })
    : clusters;

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <RadarIcon className="w-4 h-4" />
            </span>
            <h1 className="ks-section-title">机会雷达 · 四类线索与三层剥洋葱</h1>
          </div>
          <p className="ks-section-desc pl-10">
            榜单、垂类样本、观众原话与自有投喂分列溯源；同源同榜严格去重，一键完成三层剥洋葱拆解。
          </p>
        </div>
        <button type="button" onClick={handleScan} disabled={scanning} className="ks-btn-primary text-xs">
          <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
          {scanning ? '巡检中...' : '刷新公开热点源'}
        </button>
      </div>

      {/* Segmented Tabs */}
      <div className="ks-tab-bar">
        {[
          { id: 'clusters', label: `事件簇与三层拆解 (${clusters.length})`, icon: Layers },
          { id: 'questions', label: `观众提问 (${questions.length})`, icon: MessageSquare },
          { id: 'benchmarks', label: `垂类样本与供给缺口 (${benchmarks.length})`, icon: Scale },
          { id: 'subscriptions', label: `订阅与提前准备 (${subscriptions.length})`, icon: Bell },
          { id: 'ingest', label: '手动投喂 / 链接 / RSS', icon: FilePlus2 },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              className={tab === t.id ? 'ks-tab-active' : 'ks-tab-idle'}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {sendingToStudio && sendingStage && (
        <div className="sticky top-16 z-20">
          <DraftGenerationProgress
            stage={sendingStage}
            step={sendingStep}
            topic={sendingTopic}
            testId="radar-draft-progress"
          />
        </div>
      )}

      {/* Tab 1: Event Clusters + Right Three-Layer Inspector */}
      {tab === 'clusters' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 space-y-3.5">
            {/* Compact Filter Bar */}
            <div className="ks-card p-3.5 space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                {['全部', 'B站', '微博', '抖音', '百度', '知乎', '豆瓣', '小红书', '手动投喂'].map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPlatformFilter(p)}
                    className={`px-2.5 py-1 rounded-lg text-xs transition-colors ${
                      platformFilter === p
                        ? 'bg-primary text-primary-foreground font-medium shadow-sm'
                        : 'bg-secondary/60 text-muted-foreground hover:text-foreground hover:bg-secondary'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/70 text-xs">
                <div className="relative flex-1 min-w-[160px]">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                  <input
                    value={clusterSearch}
                    onChange={(e) => setClusterSearch(e.target.value)}
                    placeholder="按关键词过滤事件簇或母题..."
                    className="ks-input pl-8 text-xs py-1 h-8"
                  />
                </div>
                <select
                  aria-label="按生命周期过滤"
                  value={lifecycleFilter}
                  onChange={(e) => setLifecycleFilter(e.target.value)}
                  className="ks-input text-xs w-32 py-1.5 h-8"
                >
                  <option value="all">全部生命周期</option>
                  <option value="new">新入榜</option>
                  <option value="rising">上升</option>
                  <option value="flat">持续/持平</option>
                  <option value="falling">回落</option>
                  <option value="evergreen">常青</option>
                  <option value="unknown">未知</option>
                </select>
                <select
                  aria-label="按证据强弱过滤"
                  value={evidenceFilter}
                  onChange={(e) => setEvidenceFilter(e.target.value)}
                  className="ks-input text-xs w-40 py-1.5 h-8"
                >
                  <option value="all">全部证据强弱</option>
                  <option value="strong">强证据（独立证据≥2）</option>
                  <option value="weak">弱证据/待补证（≤1）</option>
                </select>
                <label className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground cursor-pointer select-none shrink-0">
                  <input type="checkbox" checked={amateurOnly} onChange={(e) => setAmateurOnly(e.target.checked)} className="rounded accent-primary" />
                  仅看素人可拍
                </label>
              </div>
            </div>

            {filteredClusters.length === 0 ? (
              <div className="ks-card p-10 text-center text-xs text-muted-foreground space-y-2">
                <p>暂无符合筛选条件的事件簇。</p>
                <p>可清除筛选词、点击「手动投喂 / 链接 / RSS」录入线索，或点击右上角刷新公开热点源。</p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {filteredClusters.map((cl) => {
                  const trend = TREND_LABELS[cl.trend_status] || TREND_LABELS.unknown;
                  const active = selectedCluster?.id === cl.id;
                  const cleanTitle = cleanExamplePrefix(cl.title);
                  const hasHotComments = cl.signals.some((s) => (s.raw_excerpt || '').includes('[高赞热评]'));
                  return (
                    <div
                      key={cl.id}
                      onClick={() => setSelectedCluster(cl)}
                      className={`ks-card p-4 cursor-pointer transition-all duration-150 ${
                        active
                          ? 'border-primary ring-1 ring-primary/30 bg-card shadow-md'
                          : 'hover:border-foreground/20 hover:bg-card/90'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {cl.is_example && (
                              <span className="ks-badge bg-secondary text-muted-foreground border border-border/80 text-[10px]">
                                示例
                              </span>
                            )}
                            {hasHotComments && (
                              <span className="ks-badge bg-primary/10 text-primary border border-primary/20 text-[10px]">
                                含热评
                              </span>
                            )}
                            <span className="font-semibold text-[14px] text-foreground leading-snug">
                              {cleanTitle}
                            </span>
                          </div>
                          {cl.l3?.kernel_name && (
                            <div className="text-xs text-muted-foreground truncate">
                              内核：{cl.l3.kernel_name}
                            </div>
                          )}
                        </div>
                        <span className={`ks-badge shrink-0 ${trend.cls}`}>{trend.label}</span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 mt-2.5 text-[11px] text-muted-foreground tabular-nums">
                        <span className="font-medium text-foreground/75">{cl.platforms.join(' / ')}</span>
                        <span>· 证据 {cl.evidence_count}</span>
                        <span>· 快照 {cl.snapshot_count}</span>
                        <span>· {LIFECYCLE_LABELS[cl.lifecycle] || cl.lifecycle}</span>
                        {cl.celebrity_downweighted && (
                          <span className="text-amber-700 dark:text-amber-400">· 已降权(名人/赛事)</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right Panel: Three-Layer Onion & Lineage Inspector */}
          <div className="lg:col-span-5">
            {selectedCluster ? (
              <div className="ks-card p-5 space-y-4 lg:sticky lg:top-20 lg:max-h-[calc(100vh-6rem)] lg:overflow-y-auto">
                <div className="space-y-3">
                  <h2 className="font-semibold text-[15px] leading-snug text-foreground">
                    {cleanExamplePrefix(selectedCluster.title)}
                  </h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => sendToStudio(selectedCluster.title)}
                      disabled={sendingToStudio}
                      className="ks-btn-primary text-xs flex-1"
                    >
                      {sendingToStudio ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" /> 正在生成制作包...
                        </>
                      ) : (
                        <>
                          送往创作台 <ArrowRight className="w-3.5 h-3.5" />
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReanalyzeCluster(selectedCluster.id)}
                      disabled={reanalyzingId === selectedCluster.id}
                      className="ks-btn-secondary text-xs"
                      title="调用当前配置的真大模型重新执行三层剥洋葱拆解"
                    >
                      <Sparkles className={`w-3.5 h-3.5 text-primary ${reanalyzingId === selectedCluster.id ? 'animate-spin' : ''}`} />
                      {reanalyzingId === selectedCluster.id ? 'AI 拆解中...' : 'AI 深度拆解'}
                    </button>
                  </div>
                </div>

                {/* Stepped L1 / L2 / L3 Deck */}
                <div className="space-y-3 text-xs">
                  {/* L1 */}
                  <div className="rounded-xl border border-border/80 bg-secondary/30 border-l-[3px] border-l-stone-400 p-3.5 space-y-1.5">
                    <div className="font-semibold text-foreground flex items-center justify-between gap-2">
                      <span>L1 表层事件（区分事实与推断）</span>
                      {selectedCluster.l1.half_life && (
                        <span className="ks-badge bg-card border border-border text-[10px] font-normal">
                          半衰期：{selectedCluster.l1.half_life.slice(0, 18)}
                        </span>
                      )}
                    </div>
                    {selectedCluster.l1.surface_meme && (
                      <div className="rounded-lg bg-card border border-border/70 px-2.5 py-1.5 text-foreground font-medium">
                        表层梗 / 槽点：{selectedCluster.l1.surface_meme}
                      </div>
                    )}
                    <p className="text-foreground/85 leading-relaxed">{selectedCluster.l1.event_summary}</p>
                    {(selectedCluster.l1.verified_facts || []).map((f, i) => (
                      <p key={i} className="text-muted-foreground leading-relaxed">✓ {f}</p>
                    ))}
                    {(selectedCluster.l1.title_only_inferences || []).map((inf, i) => (
                      <p key={i} className="text-amber-700 dark:text-amber-300 leading-relaxed">? {inf}</p>
                    ))}
                  </div>

                  {/* L2 */}
                  <div className="rounded-xl border border-border/80 bg-secondary/30 border-l-[3px] border-l-amber-500 p-3.5 space-y-1.5">
                    <div className="font-semibold text-foreground">
                      L2 具体矛盾 · {selectedCluster.l2.conflict_type}
                    </div>
                    {selectedCluster.l2.old_norm_vs_new_consensus && (
                      <div className="rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/60 px-2.5 py-1.5 text-amber-950 dark:text-amber-200">
                        <strong>旧规训 vs 新共识：</strong>{selectedCluster.l2.old_norm_vs_new_consensus}
                      </div>
                    )}
                    <p className="leading-relaxed"><strong className="text-foreground">想要：</strong><span className="text-muted-foreground">{selectedCluster.l2.audience_wants}</span></p>
                    <p className="leading-relaxed"><strong className="text-foreground">卡点：</strong><span className="text-muted-foreground">{selectedCluster.l2.blocked_by}</span></p>
                    <p className="leading-relaxed"><strong className="text-foreground">代价：</strong><span className="text-muted-foreground">{selectedCluster.l2.cost_if_wrong}</span></p>
                  </div>

                  {/* L3 */}
                  <div className="rounded-xl border border-primary/25 bg-primary/[0.04] border-l-[3px] border-l-primary p-3.5 space-y-1.5">
                    <div className="font-semibold text-primary">
                      L3 长期母题 · {selectedCluster.l3.demand_type}（{selectedCluster.l3.kernel_name}）
                    </div>
                    {selectedCluster.l3.evergreen_emotion_motif && (
                      <div className="text-[11px] font-medium text-foreground">
                        常青情绪母题：{selectedCluster.l3.evergreen_emotion_motif}
                      </div>
                    )}
                    <p className="text-foreground leading-relaxed">{selectedCluster.l3.life_insight}</p>
                    {selectedCluster.l3.three_scenarios && selectedCluster.l3.three_scenarios.length > 0 && (
                      <div className="text-muted-foreground pt-1 leading-relaxed">
                        <span className="font-medium text-foreground/80">延伸场景：</span>
                        {selectedCluster.l3.three_scenarios.join(' ｜ ')}
                      </div>
                    )}
                  </div>

                  {/* Counterexamples & Unknowns */}
                  <div className="rounded-xl border border-border/75 p-3 space-y-1">
                    <div className="font-semibold text-foreground">反例与待核验项</div>
                    {selectedCluster.counterexamples.map((c, i) => (
                      <p key={i} className="text-muted-foreground leading-relaxed">• {c}</p>
                    ))}
                    {selectedCluster.unknowns.map((u, i) => (
                      <p key={i} className="text-amber-700 dark:text-amber-300 leading-relaxed">• [未知] {u}</p>
                    ))}
                  </div>

                  {/* Lineage & Cluster Management */}
                  <div className="border-t border-border/80 pt-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-semibold text-foreground">原始溯源记录 ({selectedCluster.signals.length})</div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {selectedCluster.manual_locked && (
                          <span className="ks-badge bg-primary/10 text-primary border border-primary/20">
                            人工已锁定
                          </span>
                        )}
                        {selectedCluster.celebrity_downweighted && (
                          <button
                            type="button"
                            onClick={() => handleRestoreWeight(selectedCluster.id)}
                            className="ks-btn-secondary py-1 px-2 text-[11px]"
                          >
                            <ShieldCheck className="w-3 h-3" /> 恢复降权
                          </button>
                        )}
                        {(selectedCluster.propagation_trail || []).some((tr) => tr.kind === 'manual_merge') && (
                          <button
                            type="button"
                            onClick={() => handleUndoMerge(selectedCluster.id)}
                            className="ks-btn-secondary py-1 px-2 text-[11px]"
                          >
                            <RotateCcw className="w-3 h-3" /> 撤销上次合并
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      {selectedCluster.signals.map((s) => (
                        <div key={s.id} className="rounded-lg bg-secondary/45 px-2.5 py-2 space-y-1 text-[11px]">
                          <div className="flex items-center justify-between gap-2">
                            <label className="flex items-center gap-1.5 min-w-0 cursor-pointer">
                              {selectedCluster.signals.length >= 2 && (
                                <input
                                  type="checkbox"
                                  checked={splitSignalIds.includes(s.id)}
                                  onChange={(e) =>
                                    setSplitSignalIds((prev) =>
                                      e.target.checked ? [...prev, s.id] : prev.filter((id) => id !== s.id)
                                    )
                                  }
                                />
                              )}
                              <span className="truncate font-medium" title={s.raw_title || ''}>
                                [{s.platform}/{s.source_board}] {s.raw_title ? `${s.raw_title} · ` : ''}名次:{s.rank ?? '无'}
                              </span>
                            </label>
                            {s.canonical_url && (
                              <a href={s.canonical_url} target="_blank" rel="noreferrer" className="text-primary inline-flex items-center gap-0.5 shrink-0 hover:underline">
                                原链 <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                          {s.raw_excerpt && (
                            <p className="text-[10px] text-muted-foreground line-clamp-2 pl-1">
                              {s.raw_excerpt}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>

                    {selectedCluster.signals.length >= 2 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        <input
                          value={splitTitle}
                          onChange={(e) => setSplitTitle(e.target.value)}
                          placeholder="拆分后的新事件簇标题（可选）"
                          className="ks-input text-[11px] flex-1 min-w-[140px] py-1.5 h-8"
                        />
                        <button
                          type="button"
                          disabled={splitSignalIds.length === 0}
                          onClick={handleSplitCluster}
                          className="ks-btn-secondary py-1 px-2.5 text-[11px] h-8"
                        >
                          <Scissors className="w-3 h-3" /> 拆分选中({splitSignalIds.length})
                        </button>
                      </div>
                    )}

                    {clusters.length >= 2 && (
                      <div className="flex flex-wrap gap-1.5 pt-2 border-t border-border/70">
                        <select
                          aria-label="选择合并目标事件簇"
                          value={mergeTargetId}
                          onChange={(e) => setMergeTargetId(e.target.value)}
                          className="ks-input text-[11px] flex-1 min-w-[150px] py-1 h-8"
                        >
                          <option value="">选择要并入的目标事件簇...</option>
                          {clusters
                            .filter((c) => c.id !== selectedCluster.id)
                            .map((c) => (
                              <option key={c.id} value={c.id}>
                                {cleanExamplePrefix(c.title).slice(0, 32)}
                              </option>
                            ))}
                        </select>
                        <button
                          type="button"
                          disabled={!mergeTargetId}
                          onClick={handleMergeCluster}
                          className="ks-btn-secondary py-1 px-2.5 text-[11px] h-8"
                        >
                          <GitMerge className="w-3 h-3" /> 合并到目标簇
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="ks-card p-10 text-xs text-muted-foreground text-center">
                点击左侧任意事件簇查看三层剥洋葱拆解
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 2: Audience Questions */}
      {tab === 'questions' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form onSubmit={handleAddQuestion} className="lg:col-span-4 ks-card p-5 space-y-3 h-fit">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-primary" /> 录入观众真实提问 / 评论原话
            </h2>
            <textarea
              rows={3}
              value={questionText}
              onChange={(e) => setQuestionText(e.target.value)}
              placeholder="粘贴一条真实提问、私信或客服原话..."
              className="ks-input text-xs"
            />
            <select
              value={questionSource}
              onChange={(e) => setQuestionSource(e.target.value as typeof questionSource)}
              className="ks-input text-xs"
            >
              <option value="comment">评论区原话</option>
              <option value="qa">问答/搜索词</option>
              <option value="dm">私信摘要</option>
              <option value="support">客服/咨询记录</option>
              <option value="title_only">仅标题（不声称分析评论区）</option>
            </select>
            <button type="submit" className="ks-btn-primary w-full text-xs">
              入库并自动去重聚合
            </button>
          </form>
          <div className="lg:col-span-8 space-y-2.5">
            {questions.map((q) => (
              <div key={q.id} className="ks-card p-4 flex items-start justify-between gap-3 text-xs">
                <div className="space-y-1.5">
                  <div className="font-semibold text-sm text-foreground">{q.question_text}</div>
                  <div className="text-muted-foreground tabular-nums">
                    来源：{q.source_scope}（{SOURCE_TYPE_LABELS[q.source_type] || q.source_type}）· 命中 {q.hit_count} / 样本总量 {q.total_sample_size} · {q.dedup_method}
                  </div>
                  {q.comment_analysis_warning && <div className="text-amber-700 dark:text-amber-400">{q.comment_analysis_warning}</div>}
                </div>
                <button type="button" disabled={sendingToStudio} onClick={() => sendToStudio(q.question_text)} className="ks-btn-secondary text-xs shrink-0">
                  {sendingToStudio ? '生成中...' : '去创作'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab 3: Benchmarks & Supply Gap Audit */}
      {tab === 'benchmarks' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <form onSubmit={handleAddBenchmark} className="ks-card p-5 space-y-3 text-xs">
              <h2 className="text-sm font-semibold">录入垂类作品样本（保留普通与失败样本）</h2>
              <div className="grid grid-cols-2 gap-2.5">
                <input value={bmkAuthor} onChange={(e) => setBmkAuthor(e.target.value)} placeholder="作者标识" className="ks-input text-xs" />
                <input value={bmkTag} onChange={(e) => setBmkTag(e.target.value)} placeholder="主题词（如 通勤）" className="ks-input text-xs" />
              </div>
              <input value={bmkTitle} onChange={(e) => setBmkTitle(e.target.value)} placeholder="作品标题" className="ks-input text-xs" />
              <div className="grid grid-cols-2 gap-2.5">
                <input value={bmkViews} onChange={(e) => setBmkViews(e.target.value)} placeholder="播放量" type="number" className="ks-input text-xs tabular-nums" />
                <select value={bmkVerifiable} onChange={(e) => setBmkVerifiable(e.target.value as typeof bmkVerifiable)} className="ks-input text-xs">
                  <option value="no">泛泛焦虑/未给具体答案</option>
                  <option value="yes">给出了可验证具体方法</option>
                  <option value="unknown">无法判断</option>
                </select>
              </div>
              <button type="submit" className="ks-btn-primary text-xs">录入样本</button>
            </form>

            <div className="ks-card p-5 space-y-3 text-xs">
              <h2 className="text-sm font-semibold">样本内供给缺口抽样统计</h2>
              <div className="flex gap-2">
                <input value={auditKeyword} onChange={(e) => setAuditKeyword(e.target.value)} placeholder="输入关键词抽样供给" className="ks-input text-xs" />
                <button type="button" onClick={handleSupplyAudit} className="ks-btn-primary text-xs shrink-0">计算缺口</button>
              </div>
              <div className="space-y-2 max-h-44 overflow-y-auto">
                {audits.map((a) => (
                  <div key={a.id} className="rounded-lg bg-secondary/45 p-3 space-y-0.5">
                    <div className="font-semibold">
                      关键词「{a.keyword}」· 竞争度：{COMPETITION_LABELS[a.competition_level] || a.competition_level}
                    </div>
                    <div className="text-muted-foreground leading-relaxed">{a.summary}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="ks-card overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="border-b bg-secondary/40 text-muted-foreground">
                <tr>
                  <th className="p-3 font-medium">作者 / 平台</th>
                  <th className="p-3 font-medium">作品标题</th>
                  <th className="p-3 font-medium">播放量</th>
                  <th className="p-3 font-medium">可比中位倍数</th>
                  <th className="p-3 font-medium">可验证答案</th>
                  <th className="p-3 font-medium">边界标记</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {benchmarks.map((b) => (
                  <tr key={b.id} className="hover:bg-secondary/20 transition-colors">
                    <td className="p-3">{b.author_handle} ({b.platform})</td>
                    <td className="p-3 font-medium">{b.title}</td>
                    <td className="p-3 tabular-nums">{b.views ?? '未知'}</td>
                    <td className="p-3 tabular-nums">{b.baseline_multiplier ? `${b.baseline_multiplier}x (n=${b.comparable_count})` : '基线不足'}</td>
                    <td className="p-3">{b.gives_verifiable_answer === 'yes' ? '有方法' : b.gives_verifiable_answer === 'no' ? '泛情绪' : '未知'}</td>
                    <td className="p-3 text-amber-700 dark:text-amber-300">{b.flags.join('；') || '正常'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 4: Watch Subscriptions & Prepped Assets */}
      {tab === 'subscriptions' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form onSubmit={handleCreateSubscription} className="lg:col-span-5 ks-card p-5 space-y-3 text-xs h-fit">
            <h2 className="text-sm font-semibold flex items-center gap-2">
              <Plus className="w-4 h-4 text-primary" /> 新建「受众问题 × 平台 × 形式」订阅
            </h2>
            <input value={subName} onChange={(e) => setSubName(e.target.value)} placeholder="订阅名称（如：秋招 offer 真实时薪追踪）" className="ks-input text-xs" required />
            <div className="grid grid-cols-2 gap-2.5">
              <input value={subKeyword} onChange={(e) => setSubKeyword(e.target.value)} placeholder="问题关键词（如 通勤）" className="ks-input text-xs" required />
              <select value={subPlatform} onChange={(e) => setSubPlatform(e.target.value)} className="ks-input text-xs">
                <option value="全平台">全平台</option>
                <option value="抖音">抖音</option>
                <option value="小红书">小红书</option>
                <option value="B站">B站</option>
              </select>
            </div>
            <select value={subFormatId} onChange={(e) => setSubFormatId(e.target.value)} className="ks-input text-xs">
              <option value="">不限定内容形式</option>
              {formats.map((f) => (
                <option key={f.id} value={f.id}>{f.name}</option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-muted-foreground mb-1">从头制作(分)</label>
                <input type="number" min={5} value={subScratchMins} onChange={(e) => setSubScratchMins(Number(e.target.value) || 60)} className="ks-input text-xs tabular-nums" />
              </div>
              <div>
                <label className="block text-[11px] text-muted-foreground mb-1">复用底材(分)</label>
                <input type="number" min={5} value={subReuseMins} onChange={(e) => setSubReuseMins(Number(e.target.value) || 20)} className="ks-input text-xs tabular-nums" />
              </div>
            </div>
            <input
              value={subPendingSlots}
              onChange={(e) => setSubPendingSlots(e.target.value)}
              placeholder="需等新证据的槽位（逗号分隔）"
              className="ks-input text-xs"
            />
            <button type="submit" className="ks-btn-primary w-full text-xs">保存订阅规则</button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {subscriptions.length === 0 ? (
              <div className="ks-card p-8 text-xs text-muted-foreground text-center">暂无「受众问题 × 平台 × 形式」订阅。</div>
            ) : (
              subscriptions.map((sub) => (
                <div key={sub.subscription_id} className="ks-card p-4 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm">{sub.name}</span>
                    <span
                      className={`ks-badge border ${
                        sub.triggered
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800'
                          : 'bg-secondary text-muted-foreground border-border'
                      }`}
                    >
                      {sub.triggered ? '已触发待核验' : '持续观察中'}
                    </span>
                  </div>
                  <p className="text-muted-foreground leading-relaxed">{sub.recommendation}</p>
                  <div className="flex flex-wrap gap-3 text-[11px] pt-1 border-t border-border/60 tabular-nums">
                    <span>关键词：{sub.problem_keyword}</span>
                    <span>平台：{sub.platform}</span>
                    <span>从头做：{sub.scratch_minutes} 分钟</span>
                    <span className="text-primary font-semibold">复用底材：{sub.reuse_minutes} 分钟</span>
                    <span>待补证：{sub.pending_evidence_slots.join(' / ') || '无'}</span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* Tab 5: Manual Paste / Public URL / RSS / Batch CSV & JSON */}
      {tab === 'ingest' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <form onSubmit={handleManualPaste} className="ks-card p-5 space-y-3">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <FilePlus2 className="w-4 h-4 text-primary" /> 手动粘贴正文 / 授权素材
              </h2>
              <input value={pasteTitle} onChange={(e) => setPasteTitle(e.target.value)} placeholder="标题或核心问题" className="ks-input text-xs" required />
              <textarea rows={4} value={pasteContent} onChange={(e) => setPasteContent(e.target.value)} placeholder="粘贴正文、讨论原话或笔记内容..." className="ks-input text-xs" />
              <button type="submit" className="ks-btn-primary w-full text-xs">保存并三层拆解</button>
            </form>

            <form onSubmit={handleUrlIngest} className="ks-card p-5 space-y-3 flex flex-col justify-between">
              <div className="space-y-2.5">
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  <Globe className="w-4 h-4 text-primary" /> 公开 HTTP(S) 链接投喂
                </h2>
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  内置 SSRF 安全拦截，自动过滤内网与恶意重定向，安全提取公开正文并执行三层剥洋葱拆解。
                </p>
                <input value={urlInput} onChange={(e) => setUrlInput(e.target.value)} placeholder="https://example.com/article" className="ks-input text-xs" required />
              </div>
              <button type="submit" className="ks-btn-secondary w-full text-xs">安全读取并拆解</button>
            </form>

            <form onSubmit={handleRssIngest} className="ks-card p-5 space-y-3 flex flex-col justify-between">
              <div className="space-y-2.5">
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  <Rss className="w-4 h-4 text-primary" /> 公开 RSS / Atom 订阅导入
                </h2>
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  支持公开博客、行业周报与讨论组订阅源，批量解析条目并自动去重归类。
                </p>
                <input value={rssInput} onChange={(e) => setRssInput(e.target.value)} placeholder="https://example.com/feed.xml" className="ks-input text-xs" required />
              </div>
              <button type="submit" className="ks-btn-secondary w-full text-xs">导入 RSS 条目</button>
            </form>
          </div>

          <form onSubmit={handleBatchIngest} className="ks-card p-5 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold flex items-center gap-2">
                <Upload className="w-4 h-4 text-primary" /> CSV / JSON 批量线索导入
              </h2>
              <div className="ks-tab-bar">
                <button
                  type="button"
                  onClick={() => {
                    setBatchFormat('csv');
                    setBatchContent('title,platform,excerpt\n跳槽谈薪怎么算隐性成本,小红书,通勤和加班时间如何折算\n表格去重怎么防止误删最新记录,B站,运营日常数据清洗');
                  }}
                  className={batchFormat === 'csv' ? 'ks-tab-active' : 'ks-tab-idle'}
                >
                  CSV 格式
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBatchFormat('json');
                    setBatchContent('[{"title":"新手租房避坑清单怎么拍","platform":"小红书","excerpt":"看房现场3个必测细节"}]');
                  }}
                  className={batchFormat === 'json' ? 'ks-tab-active' : 'ks-tab-idle'}
                >
                  JSON 格式
                </button>
              </div>
            </div>
            <textarea
              rows={4}
              value={batchContent}
              onChange={(e) => setBatchContent(e.target.value)}
              className="ks-input font-mono text-[11px]"
              placeholder={batchFormat === 'csv' ? 'title,platform,excerpt' : '[{"title":"...","platform":"小红书"}]'}
            />
            <button type="submit" className="ks-btn-primary text-xs">
              批量导入并完成三层拆解
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

export default function RadarPage() {
  return (
    <Suspense fallback={<div className="p-8 text-xs text-muted-foreground">正在加载机会雷达...</div>}>
      <RadarPageInner />
    </Suspense>
  );
}

'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BookOpen,
  Bookmark,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Eye,
  Heart,
  Kanban,
  Loader2,
  MessageCircle,
  Palette,
  Play,
  Plus,
  Rocket,
  Sparkles,
  Trash2,
  TrendingUp,
  Tv,
  UserPlus,
  X,
} from 'lucide-react';
import { useWorkspace } from '@/components/WorkspaceContext';
import { useCopilot } from '@/components/CopilotContext';
import { apiFetch } from '@/lib/api';
import {
  CanvasGraphDetail,
  FunnelDiagnosis,
  PLATFORM_OPTIONS,
  PlatformCode,
  cnToPlatformCode,
  getPlatformBadgeStyle,
} from '@/lib/v3Types';

interface KanbanCard {
  id: string;
  title: string;
  column_status: 'idea' | 'to_shoot' | 'in_production' | 'published_review';
  platform: string;
  cover_color?: string;
  canvas_graph_id?: string | null;
  scheduled_date?: string;
  notes?: string;
  changed_variable?: string;
  publish_count: number;
}

interface PublishSnapshotItem {
  window_label: string;
  status?: string;
  impressions?: number | null;
  views: number | null;
  likes?: number | null;
  comments?: number | null;
  completion_rate?: number | null;
  retention_3s_rate?: number | null;
  new_followers?: number | null;
  saves?: number | null;
  followers_per_1k_views: number | null;
  saves_per_1k_views: number | null;
}

interface PublishItem {
  id: string;
  kanban_item_id?: string | null;
  actual_title: string;
  platform: string;
  publish_date: string;
  snapshots: PublishSnapshotItem[];
}

const THREE_STATES: Array<{
  key: 'ideation' | 'ready' | 'published';
  title: string;
  subtitle: string;
  dot: string;
  targetStatus: KanbanCard['column_status'];
}> = [
  { key: 'ideation', title: '构思中', subtitle: '先记灵感与切口', dot: 'bg-violet-500', targetStatus: 'idea' },
  { key: 'ready', title: '准备拍', subtitle: '分镜就绪待开拍', dot: 'bg-amber-500', targetStatus: 'to_shoot' },
  { key: 'published', title: '已发布', subtitle: '填 4 指标做推流复盘', dot: 'bg-emerald-500', targetStatus: 'published_review' },
];

const COVER_COLORS: Record<string, { label: string; bar: string; dot: string; soft: string }> = {
  violet: { label: '紫罗兰', bar: 'from-violet-500 to-indigo-500', dot: 'bg-violet-500', soft: 'bg-violet-500/12 text-violet-700 dark:text-violet-300' },
  rose: { label: '小红书红', bar: 'from-rose-500 to-pink-500', dot: 'bg-rose-500', soft: 'bg-rose-500/12 text-rose-700 dark:text-rose-300' },
  sky: { label: 'B站蓝', bar: 'from-sky-500 to-cyan-500', dot: 'bg-sky-500', soft: 'bg-sky-500/12 text-sky-700 dark:text-sky-300' },
  emerald: { label: '爆款绿', bar: 'from-emerald-500 to-teal-500', dot: 'bg-emerald-500', soft: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300' },
  amber: { label: '灵感橙', bar: 'from-amber-500 to-orange-500', dot: 'bg-amber-500', soft: 'bg-amber-500/12 text-amber-700 dark:text-amber-300' },
};

function defaultCoverColorForPlatform(platform: string, explicit?: string): string {
  if (explicit && COVER_COLORS[explicit]) return explicit;
  if (platform.includes('小红书')) return 'rose';
  if (platform.includes('B站') || platform.toLowerCase().includes('bilibili')) return 'sky';
  return 'violet';
}

function PlatformIcon({ platform, className = 'w-3 h-3' }: { platform: string; className?: string }) {
  if (platform.includes('小红书')) return <BookOpen className={className} />;
  if (platform.includes('B站') || platform.toLowerCase().includes('bilibili')) return <Tv className={className} />;
  return <Clapperboard className={className} />;
}

function formatCompactNum(v: number | null | undefined): string {
  if (v === null || v === undefined) return '-';
  if (v >= 10000) return `${(v / 10000).toFixed(1)}w`;
  return v.toLocaleString();
}

function parseOptionalInt(val: string): number | null {
  const s = val.trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

function parseOptionalFloat(val: string): number | null {
  const s = val.trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 ? Math.min(100, Number(n.toFixed(1))) : null;
}

function getMonthGrid(year: number, monthIdx: number): Array<{ dateStr: string; day: number; inMonth: boolean }> {
  const firstDay = new Date(year, monthIdx, 1);
  // Monday = 0 ... Sunday = 6
  const startOffset = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(year, monthIdx + 1, 0).getDate();
  const prevMonthDays = new Date(year, monthIdx, 0).getDate();

  const cells: Array<{ dateStr: string; day: number; inMonth: boolean }> = [];
  for (let i = startOffset - 1; i >= 0; i--) {
    const d = prevMonthDays - i;
    const dt = new Date(year, monthIdx - 1, d);
    cells.push({
      dateStr: `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`,
      day: d,
      inMonth: false,
    });
  }
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push({
      dateStr: `${year}-${String(monthIdx + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      day: d,
      inMonth: true,
    });
  }
  while (cells.length < 35 || cells.length % 7 !== 0) {
    const idx = cells.length - (startOffset + daysInMonth) + 1;
    const dt = new Date(year, monthIdx + 1, idx);
    cells.push({
      dateStr: `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`,
      day: dt.getDate(),
      inMonth: false,
    });
  }
  return cells;
}

export default function CalendarPage() {
  const router = useRouter();
  const { activeProjectId, activeAccountId, activeAccount, refreshCanvases, toast } = useWorkspace();
  const { isOpen: copilotOpen, sendMessage, bindCanvas, openCopilot } = useCopilot();

  const [viewMode, setViewMode] = useState<'board' | 'month'>('board');
  const [cards, setCards] = useState<KanbanCard[]>([]);
  const [publishes, setPublishes] = useState<PublishItem[]>([]);
  const [loading, setLoading] = useState(false);

  // Quick Add state
  const [newTitle, setNewTitle] = useState('');
  const [newPlatform, setNewPlatform] = useState('抖音');
  const [newDate, setNewDate] = useState(() => new Date().toISOString().slice(0, 10));

  // Monthly calendar navigation
  const [calMonth, setCalMonth] = useState(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  });

  // Review / Funnel Drawer state
  const [activeCard, setActiveCard] = useState<KanbanCard | null>(null);
  const [activePublishId, setActivePublishId] = useState<string | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editColor, setEditColor] = useState('violet');
  const [windowLabel, setWindowLabel] = useState<'24h' | '72h' | '7d'>('72h');
  const [viewsInput, setViewsInput] = useState('');
  const [impressionsInput, setImpressionsInput] = useState('');
  const [completionInput, setCompletionInput] = useState('');
  const [likesInput, setLikesInput] = useState('');
  const [commentsInput, setCommentsInput] = useState('');
  const [followersInput, setFollowersInput] = useState('');
  const [savesInput, setSavesInput] = useState('');
  const [savingMetrics, setSavingMetrics] = useState(false);

  // Funnel Diagnosis & Next Canvas state
  const [diagnosis, setDiagnosis] = useState<FunnelDiagnosis | null>(null);
  const [loadingDiag, setLoadingDiag] = useState(false);
  const [nextOptFocus, setNextOptFocus] = useState('');
  const [nextCanvasPlatform, setNextCanvasPlatform] = useState<PlatformCode>('douyin');
  const [creatingNextCanvas, setCreatingNextCanvas] = useState(false);

  const loadData = useCallback(async () => {
    if (!activeProjectId) return;
    setLoading(true);
    try {
      const [k, p] = await Promise.all([
        apiFetch<KanbanCard[]>(`/api/projects/${activeProjectId}/kanban`),
        apiFetch<PublishItem[]>(`/api/projects/${activeProjectId}/publishes`),
      ]);
      setCards(k);
      setPublishes(p);
    } catch {
      setCards([]);
      setPublishes([]);
    } finally {
      setLoading(false);
    }
  }, [activeProjectId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const findMatchedPublish = useCallback(
    (card: KanbanCard): PublishItem | undefined =>
      publishes.find((p) => p.kanban_item_id === card.id || p.actual_title === card.title),
    [publishes]
  );

  const loadFunnelDiagnosis = useCallback(
    async (publishId: string, win?: string) => {
      if (!activeProjectId) return;
      setLoadingDiag(true);
      try {
        const qs = win ? `?window_label=${encodeURIComponent(win)}` : '';
        const diag = await apiFetch<FunnelDiagnosis>(
          `/api/projects/${activeProjectId}/review/${publishId}/funnel-diagnosis${qs}`
        );
        setDiagnosis(diag);
        setNextOptFocus(diag.next_single_change || '');
      } catch {
        setDiagnosis(null);
      } finally {
        setLoadingDiag(false);
      }
    },
    [activeProjectId]
  );

  const openReviewDrawer = (card: KanbanCard) => {
    setActiveCard(card);
    setEditDate(card.scheduled_date || new Date().toISOString().slice(0, 10));
    setEditColor(defaultCoverColorForPlatform(card.platform, card.cover_color));
    setNextCanvasPlatform(cnToPlatformCode(card.platform));

    const pub = findMatchedPublish(card);
    setActivePublishId(pub?.id || null);
    const snap = pub?.snapshots?.find((s) => s.window_label === '72h') || pub?.snapshots?.[pub.snapshots.length - 1];

    setWindowLabel((snap?.window_label as '24h' | '72h' | '7d') || '72h');
    setViewsInput(snap?.views !== null && snap?.views !== undefined ? String(snap.views) : '');
    setImpressionsInput(snap?.impressions !== null && snap?.impressions !== undefined ? String(snap.impressions) : '');
    setCompletionInput(snap?.completion_rate !== null && snap?.completion_rate !== undefined ? String(snap.completion_rate) : '');
    setLikesInput(snap?.likes !== null && snap?.likes !== undefined ? String(snap.likes) : '');
    setCommentsInput(snap?.comments !== null && snap?.comments !== undefined ? String(snap.comments) : '');
    setFollowersInput(snap?.new_followers !== null && snap?.new_followers !== undefined ? String(snap.new_followers) : '');
    setSavesInput(snap?.saves !== null && snap?.saves !== undefined ? String(snap.saves) : '');
    setDiagnosis(null);
    setNextOptFocus('');

    if (pub?.id) {
      void loadFunnelDiagnosis(pub.id, snap?.window_label);
    }
  };

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || !activeAccountId || !newTitle.trim()) return;
    try {
      await apiFetch(`/api/projects/${activeProjectId}/kanban`, {
        method: 'POST',
        body: JSON.stringify({
          account_id: activeAccountId,
          title: newTitle.trim(),
          platform: newPlatform,
          cover_color: defaultCoverColorForPlatform(newPlatform),
          scheduled_date: newDate,
          column_status: 'idea',
        }),
      });
      setNewTitle('');
      toast('已加入发布日历', 'success');
      void loadData();
    } catch (err) {
      toast(err instanceof Error ? err.message : '添加失败', 'error');
    }
  };

  const moveStatus = async (cardId: string, nextStatus: KanbanCard['column_status']) => {
    if (!activeProjectId) return;
    try {
      await apiFetch(`/api/projects/${activeProjectId}/kanban/${cardId}/move`, {
        method: 'PATCH',
        body: JSON.stringify({ column_status: nextStatus, position: 0 }),
      });
      void loadData();
    } catch (err) {
      toast(err instanceof Error ? err.message : '移动失败', 'error');
    }
  };

  const updateCardMeta = async (cardId: string, patch: { scheduled_date?: string; cover_color?: string; column_status?: KanbanCard['column_status'] }) => {
    if (!activeProjectId) return;
    try {
      await apiFetch(`/api/projects/${activeProjectId}/kanban/${cardId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setCards((prev) => prev.map((c) => (c.id === cardId ? { ...c, ...patch } : c)));
      setActiveCard((prev) => (prev && prev.id === cardId ? { ...prev, ...patch } : prev));
    } catch (err) {
      toast(err instanceof Error ? err.message : '更新排期失败', 'error');
    }
  };

  const deleteCard = async (cardId: string) => {
    if (!activeProjectId) return;
    try {
      await apiFetch(`/api/projects/${activeProjectId}/kanban/${cardId}`, { method: 'DELETE' });
      if (activeCard?.id === cardId) setActiveCard(null);
      void loadData();
    } catch (err) {
      toast(err instanceof Error ? err.message : '删除失败', 'error');
    }
  };

  const handleSaveMetricsAndDiagnose = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || !activeCard || savingMetrics) return;
    setSavingMetrics(true);
    try {
      const res = await apiFetch<{ publish_id: string; diagnosis: FunnelDiagnosis }>(
        `/api/projects/${activeProjectId}/kanban/${activeCard.id}/quick-publish`,
        {
          method: 'POST',
          body: JSON.stringify({
            window_label: windowLabel,
            impressions: parseOptionalInt(impressionsInput),
            views: parseOptionalInt(viewsInput),
            completion_rate: parseOptionalFloat(completionInput),
            likes: parseOptionalInt(likesInput),
            comments: parseOptionalInt(commentsInput),
            new_followers: parseOptionalInt(followersInput),
            saves: parseOptionalInt(savesInput),
            actual_title: activeCard.title,
            platform: activeCard.platform,
          }),
        }
      );
      setActivePublishId(res.publish_id);
      setDiagnosis(res.diagnosis);
      setNextOptFocus(res.diagnosis.next_single_change || '');
      setActiveCard((prev) => (prev ? { ...prev, column_status: 'published_review' } : prev));
      toast('发布数据已保存，4 层推流漏斗诊断已生成', 'success');
      void loadData();
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存数据失败', 'error');
    } finally {
      setSavingMetrics(false);
    }
  };

  const handleAskAiFunnelDiagnosis = () => {
    if (!activeCard) return;
    openCopilot();
    if (diagnosis?.ai_prompt) {
      void sendMessage(diagnosis.ai_prompt, {
        platform: cnToPlatformCode(activeCard.platform),
        skill: 'compliance-and-review',
      });
      return;
    }
    const metricBits = [
      viewsInput ? `播放 ${viewsInput}` : '',
      completionInput ? `完播率 ${completionInput}%` : '',
      likesInput ? `点赞 ${likesInput}` : '',
      commentsInput ? `评论 ${commentsInput}` : '',
      followersInput ? `涨粉 ${followersInput}` : '',
      savesInput ? `收藏 ${savesInput}` : '',
    ].filter(Boolean);
    const summary = metricBits.length > 0 ? metricBits.join('，') : '刚刚发布，准备观察 24h~72h 数据';
    void sendMessage(
      `请帮我对${activeCard.platform || activeAccount?.platform || '抖音'}作品《${activeCard.title}》（数据：${summary}）做一次大白话阶梯推流复盘：严格按「曝光点击 → 前3秒完播 → 情绪互动 → 转粉留存」4 层漏斗指出最卡脖子的那一环、原因是什么，以及下一期只改哪 1 个变量。`,
      {
        platform: cnToPlatformCode(activeCard.platform),
        skill: 'compliance-and-review',
      }
    );
  };

  const handleCreateNextCanvas = async (autoAskAi: boolean) => {
    if (!activeProjectId || !activePublishId || creatingNextCanvas) return;
    const focus = nextOptFocus.trim() || diagnosis?.next_single_change || '优化前 3 秒钩子与封面点击率';
    setCreatingNextCanvas(true);
    try {
      const res = await apiFetch<{
        canvas: CanvasGraphDetail;
        kanban_item_id: string | null;
        starter_prompt: string;
      }>(`/api/projects/${activeProjectId}/review/${activePublishId}/next-canvas`, {
        method: 'POST',
        body: JSON.stringify({
          optimization_focus: focus,
          title: diagnosis?.suggested_next_title || `【下期优化】${activeCard?.title.slice(0, 22) || '复拍'}`,
          platform: nextCanvasPlatform,
          create_calendar_card: true,
        }),
      });
      await refreshCanvases();
      bindCanvas(res.canvas);
      setActiveCard(null);
      toast('已按优化方向创建下期画布起点，并同步写入发布日历', 'success');
      router.push(`/canvas?id=${encodeURIComponent(res.canvas.id)}`);
      if (autoAskAi) {
        openCopilot();
        void sendMessage(res.starter_prompt, {
          graphId: res.canvas.id,
          platform: nextCanvasPlatform,
          skill: 'storyboard-director',
        });
      }
    } catch (err) {
      toast(err instanceof Error ? err.message : '创建下期画布失败', 'error');
    } finally {
      setCreatingNextCanvas(false);
    }
  };

  const bucketCards = useMemo(
    () => ({
      ideation: cards.filter((c) => c.column_status === 'idea'),
      ready: cards.filter((c) => c.column_status === 'to_shoot' || c.column_status === 'in_production'),
      published: cards.filter((c) => c.column_status === 'published_review'),
    }),
    [cards]
  );

  // Monthly calendar map
  const todayStr = new Date().toISOString().slice(0, 10);
  const monthCells = useMemo(() => getMonthGrid(calMonth.year, calMonth.month), [calMonth]);
  const cardsByDate = useMemo(() => {
    const map: Record<string, KanbanCard[]> = {};
    for (const c of cards) {
      const pub = findMatchedPublish(c);
      const rawDate = (c.scheduled_date || pub?.publish_date || '').slice(0, 10);
      if (rawDate) {
        map[rawDate] = map[rawDate] ? [...map[rawDate], c] : [c];
      }
    }
    return map;
  }, [cards, findMatchedPublish]);

  const layerStatusStyle = (status: string) => {
    if (status === 'strong') return { badge: 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border-emerald-500/25', label: '表现亮眼', bar: 'bg-emerald-500 w-full' };
    if (status === 'ok') return { badge: 'bg-sky-500/12 text-sky-700 dark:text-sky-300 border-sky-500/25', label: '健康及格', bar: 'bg-sky-500 w-3/4' };
    if (status === 'weak') return { badge: 'bg-rose-500/12 text-rose-700 dark:text-rose-300 border-rose-500/30', label: '卡点偏弱', bar: 'bg-rose-500 w-2/5' };
    return { badge: 'bg-secondary text-muted-foreground border-border', label: '待补数据', bar: 'bg-muted-foreground/25 w-1/5' };
  };

  return (
    <div className="space-y-6 pb-10">
      {/* Header + View Toggle + Quick Add */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold tracking-tight text-foreground flex items-center gap-2">
            <CalendarDays className="w-5 h-5 text-primary" /> 发布日历 & 推流复盘
          </h1>
          <p className="text-xs text-muted-foreground">
            构思中 → 准备拍 → 已发布；填入 4 组关键数据，AI 按 4 层阶梯推流漏斗帮你定位卡点并一键建下期画布。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="ks-tab-bar">
            <button
              type="button"
              onClick={() => setViewMode('board')}
              data-testid="calendar-view-board"
              className={viewMode === 'board' ? 'ks-tab-active' : 'ks-tab-idle'}
            >
              <Kanban className="w-3.5 h-3.5" /> 三态看板
            </button>
            <button
              type="button"
              onClick={() => setViewMode('month')}
              data-testid="calendar-view-month"
              className={viewMode === 'month' ? 'ks-tab-active' : 'ks-tab-idle'}
            >
              <CalendarDays className="w-3.5 h-3.5" /> 月历视图
            </button>
          </div>
        </div>
      </div>

      {/* Compact Quick-Add Schedule Bar */}
      <form onSubmit={handleQuickAdd} className="ks-card p-3 flex flex-wrap items-center gap-2">
        <select
          value={newPlatform}
          onChange={(e) => setNewPlatform(e.target.value)}
          className="ks-input py-1.5 text-xs w-24"
          aria-label="选择平台"
        >
          <option value="抖音">抖音</option>
          <option value="小红书">小红书</option>
          <option value="B站">B站</option>
        </select>
        <input
          value={newTitle}
          onChange={(e) => setNewTitle(e.target.value)}
          data-testid="calendar-quick-add-input"
          placeholder="快速记一条要拍的作品选题..."
          className="ks-input py-1.5 text-xs flex-1 min-w-[180px]"
        />
        <input
          type="date"
          value={newDate}
          onChange={(e) => setNewDate(e.target.value)}
          aria-label="预计发布日期"
          className="ks-input py-1.5 text-xs w-36"
        />
        <button
          type="submit"
          disabled={!activeAccountId || !newTitle.trim()}
          data-testid="calendar-quick-add-btn"
          className="ks-btn-primary py-1.5 px-4 text-xs shrink-0"
        >
          <Plus className="w-3.5 h-3.5" /> 加入排期
        </button>
      </form>

      {/* VIEW 1: Clean 3-State Board (构思中 → 准备拍 → 已发布) */}
      {viewMode === 'board' ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {THREE_STATES.map((col, idx) => {
            const list = bucketCards[col.key];
            return (
              <div
                key={col.key}
                data-testid={`calendar-col-${col.key}`}
                className="rounded-2xl border border-border/80 bg-secondary/25 p-3.5 space-y-3 min-h-[380px]"
              >
                <div className="flex items-center justify-between px-1 pb-2 border-b border-border/70">
                  <div>
                    <div className="text-xs font-semibold text-foreground flex items-center gap-2">
                      <span className={`w-2 h-2 rounded-full ${col.dot}`} />
                      {col.title}
                    </div>
                    <div className="text-[10.5px] text-muted-foreground pl-4">{col.subtitle}</div>
                  </div>
                  <span className="ks-badge bg-card border border-border/80 text-[11px] tabular-nums">{list.length}</span>
                </div>

                <div className="space-y-3">
                  {loading && list.length === 0 ? (
                    <div className="h-28 rounded-xl bg-secondary/50 animate-pulse" />
                  ) : list.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-border/80 py-12 text-center text-xs text-muted-foreground/80">
                      暂无作品
                    </div>
                  ) : (
                    list.map((c) => {
                      const matchedPub = findMatchedPublish(c);
                      const latestSnap =
                        matchedPub?.snapshots?.find((s) => s.window_label === '72h') ||
                        matchedPub?.snapshots?.[matchedPub.snapshots.length - 1];
                      const colorKey = defaultCoverColorForPlatform(c.platform, c.cover_color);
                      const colorSpec = COVER_COLORS[colorKey] || COVER_COLORS.violet;

                      return (
                        <div
                          key={c.id}
                          data-testid={`calendar-card-${c.id}`}
                          className="ks-card overflow-hidden hover:border-primary/40 transition-all"
                        >
                          {/* Sleek Cover Color Strip */}
                          <div className={`h-1.5 w-full bg-gradient-to-r ${colorSpec.bar}`} />

                          <div className="p-3.5 space-y-2.5">
                            <div className="flex items-start justify-between gap-2">
                              <h3 className="text-[13px] font-semibold text-foreground leading-snug">{c.title}</h3>
                              <button
                                type="button"
                                onClick={() => void deleteCard(c.id)}
                                className="text-muted-foreground/45 hover:text-rose-500 p-0.5 shrink-0"
                                aria-label={`删除 ${c.title}`}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            {/* Platform + Date + Linked Canvas Row */}
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex items-center gap-1 ks-badge border py-0 text-[10px] ${getPlatformBadgeStyle(c.platform)}`}
                              >
                                <PlatformIcon platform={c.platform} className="w-2.5 h-2.5" />
                                {c.platform}
                              </span>
                              {(c.scheduled_date || matchedPub?.publish_date) && (
                                <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground tabular-nums">
                                  <CalendarDays className="w-3 h-3 opacity-70" />
                                  {(c.scheduled_date || matchedPub?.publish_date || '').slice(0, 10)}
                                </span>
                              )}
                              {c.canvas_graph_id && (
                                <Link
                                  href={`/canvas?id=${encodeURIComponent(c.canvas_graph_id)}`}
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-primary/10 text-primary text-[10px] font-medium hover:bg-primary/15 transition-colors"
                                >
                                  <Palette className="w-2.5 h-2.5" /> 画布
                                </Link>
                              )}
                            </div>

                            {/* Key Result Metrics Strip (when published) */}
                            {latestSnap && latestSnap.views !== null && (
                              <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-secondary/45 border border-border/60 p-2 text-[10.5px] tabular-nums">
                                <div className="flex items-center gap-1 text-foreground/90">
                                  <Eye className="w-3 h-3 text-sky-500 shrink-0" />
                                  <span>播 {formatCompactNum(latestSnap.views)}</span>
                                </div>
                                <div className="flex items-center gap-1 text-foreground/90">
                                  {latestSnap.completion_rate !== null && latestSnap.completion_rate !== undefined ? (
                                    <>
                                      <Play className="w-3 h-3 text-amber-500 shrink-0" />
                                      <span>完播 {latestSnap.completion_rate}%</span>
                                    </>
                                  ) : (
                                    <>
                                      <Heart className="w-3 h-3 text-rose-500 shrink-0" />
                                      <span>赞 {formatCompactNum(latestSnap.likes)}</span>
                                    </>
                                  )}
                                </div>
                                <div className="flex items-center gap-1 text-muted-foreground">
                                  <MessageCircle className="w-3 h-3 text-violet-500 shrink-0" />
                                  <span>评 {formatCompactNum(latestSnap.comments)}</span>
                                </div>
                                <div className="flex items-center gap-1 text-muted-foreground">
                                  <UserPlus className="w-3 h-3 text-emerald-500 shrink-0" />
                                  <span>
                                    粉 +{formatCompactNum(latestSnap.new_followers)} · 藏 {formatCompactNum(latestSnap.saves)}
                                  </span>
                                </div>
                              </div>
                            )}

                            {/* Action Row */}
                            <div className="pt-2 border-t border-border/65 flex items-center justify-between gap-2">
                              {idx < THREE_STATES.length - 1 ? (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (THREE_STATES[idx + 1].targetStatus === 'published_review') {
                                      openReviewDrawer(c);
                                    } else {
                                      void moveStatus(c.id, THREE_STATES[idx + 1].targetStatus);
                                    }
                                  }}
                                  className="ks-btn-ghost py-1 px-2 text-[11px]"
                                >
                                  {idx === 0 ? '移到准备拍' : '已发·填数据'} <ArrowRight className="w-3 h-3" />
                                </button>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                                  <CheckCircle2 className="w-3.5 h-3.5" /> 已发布
                                </span>
                              )}

                              <button
                                type="button"
                                onClick={() => openReviewDrawer(c)}
                                data-testid={`calendar-review-btn-${c.id}`}
                                className="ks-btn-soft py-1 px-2.5 text-[11px] rounded-lg"
                              >
                                <BarChart3 className="w-3 h-3" /> {col.key === 'published' ? '推流复盘' : '详情 / 填数据'}
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* VIEW 2: Monthly Calendar Grid */
        <div className="ks-card overflow-hidden" data-testid="calendar-month-grid">
          <div className="px-4 py-3 border-b border-border/75 flex items-center justify-between">
            <div className="text-sm font-semibold text-foreground tabular-nums">
              {calMonth.year} 年 {calMonth.month + 1} 月
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setCalMonth((prev) =>
                    prev.month === 0 ? { year: prev.year - 1, month: 11 } : { year: prev.year, month: prev.month - 1 }
                  )
                }
                className="ks-btn-ghost p-1.5 rounded-lg"
                aria-label="上一个月"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const d = new Date();
                  setCalMonth({ year: d.getFullYear(), month: d.getMonth() });
                }}
                className="ks-btn-secondary py-1 px-2.5 text-xs rounded-lg"
              >
                今天
              </button>
              <button
                type="button"
                onClick={() =>
                  setCalMonth((prev) =>
                    prev.month === 11 ? { year: prev.year + 1, month: 0 } : { year: prev.year, month: prev.month + 1 }
                  )
                }
                className="ks-btn-ghost p-1.5 rounded-lg"
                aria-label="下一个月"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 border-b border-border/70 bg-secondary/35 text-center text-[11px] font-medium text-muted-foreground">
            {['周一', '周二', '周三', '周四', '周五', '周六', '周日'].map((d) => (
              <div key={d} className="py-2">
                {d}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 divide-x divide-y divide-border/60">
            {monthCells.map((cell) => {
              const dayItems = cardsByDate[cell.dateStr] || [];
              const isToday = cell.dateStr === todayStr;
              return (
                <div
                  key={cell.dateStr}
                  className={`min-h-[104px] p-1.5 flex flex-col gap-1 transition-colors ${
                    cell.inMonth ? 'bg-card/50' : 'bg-secondary/20 opacity-55'
                  }`}
                >
                  <div className="flex items-center justify-between px-1">
                    <span
                      className={`text-[11px] tabular-nums w-5 h-5 rounded-full flex items-center justify-center ${
                        isToday ? 'bg-primary text-primary-foreground font-semibold' : 'text-muted-foreground'
                      }`}
                    >
                      {cell.day}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setNewDate(cell.dateStr);
                        toast(`已将上方排期日期设为 ${cell.dateStr}`, 'info');
                      }}
                      className="opacity-0 hover:opacity-100 focus:opacity-100 text-muted-foreground hover:text-primary p-0.5 rounded"
                      title={`安排到 ${cell.dateStr}`}
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>

                  <div className="space-y-1 flex-1 overflow-y-auto max-h-[82px]">
                    {dayItems.map((item) => {
                      const colSpec = COVER_COLORS[defaultCoverColorForPlatform(item.platform, item.cover_color)] || COVER_COLORS.violet;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => openReviewDrawer(item)}
                          className={`w-full text-left px-1.5 py-1 rounded-lg text-[10.5px] leading-tight truncate flex items-center gap-1 hover:brightness-95 transition ${colSpec.soft}`}
                        >
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${colSpec.dot}`} />
                          <span className="truncate font-medium">{item.title}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 4-Metric Input & 4-Layer Step-Push Funnel Review Modal (coexists side-by-side with Right AI Copilot!) */}
      {activeCard && (
        <div
          className={`fixed inset-0 z-40 flex items-center justify-center lg:justify-end bg-black/45 backdrop-blur-[2px] transition-[padding] duration-200 ${
            copilotOpen ? 'lg:pr-[348px] xl:pr-[376px]' : ''
          }`}
          onClick={() => setActiveCard(null)}
        >
          <div
            role="dialog"
            aria-label="作品数据与推流漏斗复盘"
            data-testid="calendar-review-modal"
            onClick={(e) => e.stopPropagation()}
            className="ks-animate-in h-full w-full max-w-[540px] bg-card border-l border-border shadow-2xl flex flex-col overflow-hidden"
          >
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-border/80 flex items-start justify-between gap-3 shrink-0">
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`inline-flex items-center gap-1 ks-badge border py-0 text-[10px] ${getPlatformBadgeStyle(activeCard.platform)}`}>
                    <PlatformIcon platform={activeCard.platform} className="w-2.5 h-2.5" />
                    {activeCard.platform}
                  </span>
                  <div className="flex items-center gap-1 pl-1">
                    {Object.entries(COVER_COLORS).map(([ck, spec]) => (
                      <button
                        key={ck}
                        type="button"
                        onClick={() => {
                          setEditColor(ck);
                          void updateCardMeta(activeCard.id, { cover_color: ck });
                        }}
                        title={`封面色标：${spec.label}`}
                        className={`w-3.5 h-3.5 rounded-full ${spec.dot} transition-transform ${
                          editColor === ck ? 'ring-2 ring-offset-2 ring-primary scale-110' : 'opacity-65 hover:opacity-100'
                        }`}
                      />
                    ))}
                  </div>
                </div>
                <h2 className="text-base font-semibold text-foreground leading-snug">{activeCard.title}</h2>
              </div>

              <button
                type="button"
                onClick={() => setActiveCard(null)}
                className="ks-btn-ghost p-1.5 rounded-lg shrink-0"
                aria-label="关闭复盘面板"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-5 space-y-5">
              {/* Schedule Date + Status + Canvas Jump */}
              <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl bg-secondary/35 border border-border/70 p-3 text-xs">
                <div className="flex items-center gap-2">
                  <span className="text-muted-foreground">发布日</span>
                  <input
                    type="date"
                    value={editDate}
                    onChange={(e) => {
                      setEditDate(e.target.value);
                      void updateCardMeta(activeCard.id, { scheduled_date: e.target.value });
                    }}
                    className="ks-input py-1 px-2 text-xs w-36"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  {THREE_STATES.map((st) => {
                    const active =
                      st.key === 'ideation'
                        ? activeCard.column_status === 'idea'
                        : st.key === 'ready'
                        ? activeCard.column_status === 'to_shoot' || activeCard.column_status === 'in_production'
                        : activeCard.column_status === 'published_review';
                    return (
                      <button
                        key={st.key}
                        type="button"
                        onClick={() => void updateCardMeta(activeCard.id, { column_status: st.targetStatus })}
                        className={`px-2 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                          active ? 'bg-primary text-primary-foreground' : 'bg-card border border-border text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {st.title}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Section A: Simple 4-Metric Input Form */}
              <form onSubmit={handleSaveMetricsAndDiagnose} className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                    <Activity className="w-3.5 h-3.5 text-primary" /> 填入发布后的 4 组关键数据
                  </span>
                  <div className="inline-flex rounded-lg border border-border/80 bg-secondary/40 p-0.5 text-[10.5px]">
                    {(['24h', '72h', '7d'] as const).map((w) => (
                      <button
                        key={w}
                        type="button"
                        onClick={() => setWindowLabel(w)}
                        className={`px-2 py-0.5 rounded-md font-medium ${
                          windowLabel === w ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground'
                        }`}
                      >
                        {w}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 text-xs">
                  <label className="space-y-1">
                    <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                      <Eye className="w-3 h-3 text-sky-500" /> 播放量（核心）
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={viewsInput}
                      onChange={(e) => setViewsInput(e.target.value)}
                      data-testid="metric-input-views"
                      placeholder="例如 2800"
                      className="ks-input py-1.5 text-xs tabular-nums"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                      <TrendingUp className="w-3 h-3 text-indigo-500" /> 曝光量（可选）
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={impressionsInput}
                      onChange={(e) => setImpressionsInput(e.target.value)}
                      placeholder="例如 18000"
                      className="ks-input py-1.5 text-xs tabular-nums"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                      <Play className="w-3 h-3 text-amber-500" /> 完播率 (%)
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.1"
                      value={completionInput}
                      onChange={(e) => setCompletionInput(e.target.value)}
                      data-testid="metric-input-completion"
                      placeholder="例如 22.5"
                      className="ks-input py-1.5 text-xs tabular-nums"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                      <Heart className="w-3 h-3 text-rose-500" /> 点赞数
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={likesInput}
                      onChange={(e) => setLikesInput(e.target.value)}
                      data-testid="metric-input-likes"
                      placeholder="例如 120"
                      className="ks-input py-1.5 text-xs tabular-nums"
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-[11px] text-muted-foreground flex items-center gap-1">
                      <MessageCircle className="w-3 h-3 text-violet-500" /> 评论数
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={commentsInput}
                      onChange={(e) => setCommentsInput(e.target.value)}
                      data-testid="metric-input-comments"
                      placeholder="例如 18"
                      className="ks-input py-1.5 text-xs tabular-nums"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-1.5">
                    <label className="space-y-1">
                      <span className="text-[11px] text-muted-foreground flex items-center gap-0.5">
                        <UserPlus className="w-3 h-3 text-emerald-500" /> 涨粉
                      </span>
                      <input
                        type="number"
                        min={0}
                        value={followersInput}
                        onChange={(e) => setFollowersInput(e.target.value)}
                        data-testid="metric-input-followers"
                        placeholder="例如 15"
                        className="ks-input py-1.5 text-xs tabular-nums"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-[11px] text-muted-foreground flex items-center gap-0.5">
                        <Bookmark className="w-3 h-3 text-amber-500" /> 收藏
                      </span>
                      <input
                        type="number"
                        min={0}
                        value={savesInput}
                        onChange={(e) => setSavesInput(e.target.value)}
                        data-testid="metric-input-saves"
                        placeholder="例如 42"
                        className="ks-input py-1.5 text-xs tabular-nums"
                      />
                    </label>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="submit"
                    disabled={savingMetrics}
                    data-testid="save-metrics-diagnose-btn"
                    className="ks-btn-primary text-xs py-2 px-4 flex-1"
                  >
                    {savingMetrics ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BarChart3 className="w-3.5 h-3.5" />}
                    保存数据 & 生成 4 层漏斗
                  </button>
                  <button
                    type="button"
                    onClick={handleAskAiFunnelDiagnosis}
                    data-testid="calendar-ask-ai-diagnose-btn"
                    className="ks-btn-soft text-xs py-2 px-3.5"
                  >
                    <Sparkles className="w-3.5 h-3.5" /> 让 AI 帮我做推流诊断
                  </button>
                </div>
              </form>

              {/* Section B: 4-Layer Step-Push Funnel Visualization */}
              {loadingDiag ? (
                <div className="py-8 flex items-center justify-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="w-4 h-4 animate-spin text-primary" /> 正在计算 4 层阶梯推流漏斗...
                </div>
              ) : diagnosis ? (
                <div className="space-y-3.5 pt-2 border-t border-border/75" data-testid="funnel-diagnosis-card">
                  {/* Bottleneck Summary Banner */}
                  <div
                    className={`rounded-2xl border p-3.5 space-y-1.5 ${
                      diagnosis.bottleneck_key === 'healthy'
                        ? 'border-emerald-500/30 bg-emerald-500/[0.06]'
                        : diagnosis.bottleneck_key === 'missing'
                        ? 'border-border bg-secondary/40'
                        : 'border-rose-500/30 bg-rose-500/[0.06]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                      {diagnosis.bottleneck_key === 'healthy' ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0" />
                      )}
                      <span>{diagnosis.bottleneck_title}</span>
                    </div>
                    <p className="text-xs text-muted-foreground leading-relaxed">{diagnosis.plain_reason}</p>
                  </div>

                  {/* 4 Step Funnel Bars */}
                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold text-muted-foreground">
                      4 层阶梯推流漏斗（曝光点击 → 前3秒完播 → 情绪互动 → 转粉留存）
                    </div>
                    {diagnosis.layers.map((ly) => {
                      const st = layerStatusStyle(ly.status);
                      return (
                        <div
                          key={ly.key}
                          className="rounded-xl border border-border/75 bg-secondary/25 p-3 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="w-5 h-5 rounded-full bg-card border border-border text-[10.5px] font-semibold flex items-center justify-center tabular-nums">
                                {ly.step}
                              </span>
                              <span className="text-xs font-semibold text-foreground">{ly.name}</span>
                              <span className={`ks-badge border py-0 text-[10px] ${st.badge}`}>{st.label}</span>
                            </div>
                            <span className="text-[11px] font-medium text-foreground/90 tabular-nums">
                              {ly.metric_display}
                            </span>
                          </div>
                          <div className="h-1.5 w-full rounded-full bg-secondary overflow-hidden">
                            <div className={`h-full rounded-full transition-all duration-300 ${st.bar}`} />
                          </div>
                          <p className="text-[11px] text-muted-foreground leading-relaxed">{ly.verdict}</p>
                        </div>
                      );
                    })}
                  </div>

                  {/* Section C: One-Click Create Next Canvas Starting Point */}
                  {activePublishId && (
                    <div className="rounded-2xl border border-primary/25 bg-primary/[0.05] p-4 space-y-3">
                      <div className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                        <Rocket className="w-3.5 h-3.5 text-primary" /> 一键把下期优化方向创建为新画布起点
                      </div>
                      <textarea
                        rows={2}
                        value={nextOptFocus}
                        onChange={(e) => setNextOptFocus(e.target.value)}
                        data-testid="next-canvas-focus-input"
                        placeholder="写下下一期只改的那 1 个变量..."
                        className="ks-input text-xs resize-none"
                      />
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="inline-flex rounded-lg border border-border/80 bg-card p-0.5">
                          {PLATFORM_OPTIONS.map((p) => (
                            <button
                              key={p.code}
                              type="button"
                              onClick={() => setNextCanvasPlatform(p.code)}
                              className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${
                                nextCanvasPlatform === p.code
                                  ? 'bg-primary text-primary-foreground'
                                  : 'text-muted-foreground hover:text-foreground'
                              }`}
                            >
                              {p.shortLabel}
                            </button>
                          ))}
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={creatingNextCanvas}
                            onClick={() => void handleCreateNextCanvas(false)}
                            data-testid="calendar-create-next-canvas-btn"
                            className="ks-btn-secondary text-xs py-1.5 px-3 rounded-xl"
                          >
                            <Palette className="w-3.5 h-3.5" /> 建画布起点
                          </button>
                          <button
                            type="button"
                            disabled={creatingNextCanvas}
                            onClick={() => void handleCreateNextCanvas(true)}
                            className="ks-btn-primary text-xs py-1.5 px-3 rounded-xl"
                          >
                            {creatingNextCanvas ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Sparkles className="w-3.5 h-3.5" />
                            )}
                            建画布并生成分镜
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

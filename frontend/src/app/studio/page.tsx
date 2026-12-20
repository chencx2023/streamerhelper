'use client';

import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Code2,
  Copy,
  Download,
  FolderKanban,
  GitCompare,
  History,
  Image as ImageIcon,
  Loader2,
  Lock,
  MessageCircle,
  PenTool,
  RotateCcw,
  Scissors,
  Sparkles,
  Unlock,
  Wand2,
} from 'lucide-react';
import { DraftGenerationProgress } from '@/components/DraftGenerationProgress';
import { useWorkspace } from '@/components/WorkspaceContext';
import { apiFetch, cleanExamplePrefix, formatGenerationMode } from '@/lib/api';
import { generateDraftWithProgress } from '@/lib/draftStream';

interface StoryboardSeg {
  index: number;
  start_sec: number;
  end_sec: number;
  camera_action: string;
  spoken_text: string;
  screen_text: string;
  asset_ref: string;
  emotion_sound: string;
  viewer_question: string;
  payoff_flag: boolean;
  locked: boolean;
  ai_prompts?: {
    jimeng?: string;
    keling?: string;
    midjourney?: string;
  };
}

interface AngleOption {
  index: number;
  name: string;
  audience?: string;
  decision_to_make?: string;
  core_point: string;
  proof_method?: string;
  format_hint?: string;
  ending?: string;
  expected_reaction?: string;
  risk?: string;
}

interface DraftDetail {
  id: string;
  recommendation_id?: string | null;
  title: string;
  platform: string;
  current_version_num: number;
  needs_review: boolean;
  review_reason: string;
  payload: {
    angles?: AngleOption[];
    selected_angle?: AngleOption;
    titles?: string[];
    cover_text?: string;
    first_frame_sketch?: string;
    hooks?: Array<{ type: string; text: string }>;
    recommended_hook_index?: number;
    recommended_hook_reason?: string;
    platform_pack?: {
      platform?: string;
      carousel_slides?: string[];
      search_keywords?: string[];
      chapters?: Array<{ time: string; label: string }>;
      demo_assets?: string[];
      first_frame_action?: string;
      voiceover_pace?: string;
    };
    storyboard: StoryboardSeg[];
    prep_checklist?: string[];
    shoot_order?: string[];
    estimated_minutes?: number;
    pinned_comment?: string;
    next_episode_promise?: string;
    generation_meta?: {
      mode?: string;
      fallback_scope?: string;
    };
    interactive_tool?: {
      enabled: boolean;
      has_live_artifact: boolean;
      discovery_path: string;
      single_file_html_prompt: string;
    } | null;
    audit_report?: {
      passed: boolean;
      total_duration_sec: number;
      cliches_found: string[];
      issues: string[];
      promise_check?: { aligned: boolean; note: string };
    };
  };
  versions: Array<{ id: string; version_num: number; change_summary: string; generation_mode: string; created_at: string }>;
}

interface VersionDiffResult {
  from_version: { version_num: number; change_summary: string; duration_sec: number | null };
  to_version: { version_num: number; change_summary: string; duration_sec: number | null };
  changed_segment_count: number;
  segments: Array<{
    index: number;
    changed: boolean;
    before: StoryboardSeg | null;
    after: StoryboardSeg | null;
  }>;
}

function StudioInner() {
  const searchParams = useSearchParams();
  const { activeProjectId, activeAccountId, activeAccount, loadingContext, toast } = useWorkspace();

  const [drafts, setDrafts] = useState<DraftDetail[]>([]);
  const [activeDraft, setActiveDraft] = useState<DraftDetail | null>(null);
  const [assets, setAssets] = useState<Array<{ id: string; title: string; visibility: string; revoked: boolean }>>([]);
  const [kernels, setKernels] = useState<Array<{ id: string; name: string; category: string }>>([]);
  const [formats, setFormats] = useState<Array<{ id: string; name: string; default_cost_minutes: number }>>([]);
  const [selectedSegIdx, setSelectedSegIdx] = useState(0);
  const [editSpoken, setEditSpoken] = useState('');
  const [editScreen, setEditScreen] = useState('');
  const [injectAssetId, setInjectAssetId] = useState('');
  const [conflictMsg, setConflictMsg] = useState('');

  const [mobileStep, setMobileStep] = useState<'source' | 'editor' | 'director'>('editor');

  // New Draft Form
  const [newTopic, setNewTopic] = useState('');
  const [newPlatform, setNewPlatform] = useState('抖音');
  const [selectedKernelIds, setSelectedKernelIds] = useState<string[]>([]);
  const [selectedFormatId, setSelectedFormatId] = useState('');
  const [previewAngles, setPreviewAngles] = useState<AngleOption[]>([]);
  const [previewingAngles, setPreviewingAngles] = useState(false);
  const [selectedAngleIdx, setSelectedAngleIdx] = useState<number>(0);
  const [customAngleName, setCustomAngleName] = useState('');
  const [customAnglePoint, setCustomAnglePoint] = useState('');
  const [customAngleProof, setCustomAngleProof] = useState('');
  const [customAngleEnding, setCustomAngleEnding] = useState('');
  const [includeInteractive, setIncludeInteractive] = useState(false);
  const [includePrompts, setIncludePrompts] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [generatingStage, setGeneratingStage] = useState('');
  const [generatingStep, setGeneratingStep] = useState('');
  const [generatingTopic, setGeneratingTopic] = useState('');
  const [rewritingAction, setRewritingAction] = useState<string | null>(null);
  const [sendingToKanban, setSendingToKanban] = useState(false);

  // Version Diff
  const [diffFromVer, setDiffFromVer] = useState<number>(1);
  const [diffToVer, setDiffToVer] = useState<number>(2);
  const [versionDiff, setVersionDiff] = useState<VersionDiffResult | null>(null);
  const generatingRecRef = useRef<string | null>(null);
  const draftAbortRef = useRef<AbortController | null>(null);
  const activeAccountPlatformRef = useRef<string>(activeAccount?.platform || '抖音');
  activeAccountPlatformRef.current = activeAccount?.platform || '抖音';

  useEffect(() => {
    draftAbortRef.current?.abort();
    draftAbortRef.current = null;
    setGenerating(false);
    setGeneratingStage('');
    setGeneratingStep('');
    setGeneratingTopic('');
    setPreviewAngles([]);
    setSelectedKernelIds([]);
    setSelectedFormatId('');
    setConflictMsg('');
    setVersionDiff(null);
    setInjectAssetId('');
    generatingRecRef.current = null;
  }, [activeProjectId]);

  useEffect(() => {
    return () => {
      draftAbortRef.current?.abort();
    };
  }, []);

  const loadDraftDetail = useCallback(
    async (did: string, preserveSegIdx?: number) => {
      if (!activeProjectId) return;
      const detail = await apiFetch<DraftDetail>(`/api/projects/${activeProjectId}/studio/drafts/${did}`);
      setActiveDraft(detail);
      setDrafts((prev) =>
        prev.map((d) =>
          d.id === detail.id
            ? {
                ...d,
                current_version_num: detail.current_version_num,
                needs_review: detail.needs_review,
                review_reason: detail.review_reason,
              }
            : d
        )
      );
      setVersionDiff(null);
      if (detail.versions?.length >= 2) {
        setDiffToVer(detail.versions[0].version_num);
        setDiffFromVer(detail.versions[1].version_num);
      }
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(`ks_draft_${activeProjectId}`, did);
      }
      const sb = detail.payload.storyboard || [];
      if (sb.length > 0) {
        const nextIdx =
          preserveSegIdx !== undefined ? Math.max(0, Math.min(preserveSegIdx, sb.length - 1)) : 0;
        const seg = sb[nextIdx];
        setSelectedSegIdx(nextIdx);
        setEditSpoken(seg.spoken_text);
        setEditScreen(seg.screen_text);
      }
    },
    [activeProjectId]
  );

  const loadStudio = useCallback(async () => {
    if (!activeProjectId) return;
    try {
      const [dlist, alist, klist, flist] = await Promise.all([
        apiFetch<DraftDetail[]>(`/api/projects/${activeProjectId}/studio/drafts`),
        apiFetch<typeof assets>(`/api/projects/${activeProjectId}/assets?include_revoked=false`),
        apiFetch<typeof kernels>(`/api/projects/${activeProjectId}/vault/kernels`),
        apiFetch<typeof formats>(`/api/projects/${activeProjectId}/vault/formats`),
      ]);
      setDrafts(dlist);
      setAssets(alist.filter((a) => a.visibility === 'public_quotable' && !a.revoked));
      setKernels(klist);
      setFormats(flist);

      const paramDraft = searchParams.get('draftId');
      const paramRec = searchParams.get('recId');
      const savedDraft = typeof window !== 'undefined' ? window.localStorage.getItem(`ks_draft_${activeProjectId}`) : null;

      if (paramDraft && dlist.some((d) => d.id === paramDraft)) {
        await loadDraftDetail(paramDraft);
      } else if (paramRec && !activeAccountId && loadingContext) {
        return;
      } else if (paramRec && activeAccountId) {
        const existingForRec = dlist.find((d) => d.recommendation_id === paramRec);
        if (existingForRec) {
          await loadDraftDetail(existingForRec.id);
        } else if (generatingRecRef.current !== paramRec) {
          generatingRecRef.current = paramRec;
          const controller = new AbortController();
          draftAbortRef.current = controller;
          setGenerating(true);
          setGeneratingTopic('采纳的今日决策');
          setGeneratingStep('init');
          setGeneratingStage('正在为采纳的今日决策初始化生成任务并融合博主五维风格...');
          try {
            const { draftId, fallbackScope } = await generateDraftWithProgress({
              projectId: activeProjectId,
              body: {
                account_id: activeAccountId,
                recommendation_id: paramRec,
                platform: activeAccountPlatformRef.current || '抖音',
              },
              initialStage: '正在为采纳的今日决策初始化生成任务并融合博主五维风格...',
              onStage: (message, meta) => {
                if (controller.signal.aborted || draftAbortRef.current !== controller) return;
                setGeneratingStage(message);
                if (meta?.stage) setGeneratingStep(meta.stage);
              },
              signal: controller.signal,
            });
            if (controller.signal.aborted || draftAbortRef.current !== controller) return;
            const updatedList = await apiFetch<DraftDetail[]>(`/api/projects/${activeProjectId}/studio/drafts`, {
              signal: controller.signal,
            });
            if (controller.signal.aborted || draftAbortRef.current !== controller) return;
            setDrafts(updatedList);
            await loadDraftDetail(draftId);
            if (fallbackScope) {
              toast(`真模型调用未成功（${fallbackScope}），已由本地规则生成专属分镜制作包`, 'info');
            } else {
              toast('已为采纳的今日决策生成专属分镜制作包', 'success');
            }
          } catch (genErr) {
            if (genErr instanceof Error && genErr.name === 'AbortError') {
              generatingRecRef.current = null;
              return;
            }
            toast(genErr instanceof Error ? genErr.message : '自动生成分镜制作包失败', 'error');
          } finally {
            if (draftAbortRef.current === controller) {
              draftAbortRef.current = null;
              setGenerating(false);
              setGeneratingStage('');
              setGeneratingStep('');
              setGeneratingTopic('');
            }
          }
        }
      } else if (savedDraft && dlist.some((d) => d.id === savedDraft)) {
        await loadDraftDetail(savedDraft);
      } else if (dlist.length > 0) {
        await loadDraftDetail(dlist[0].id);
      } else {
        setActiveDraft(null);
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : '加载创作台失败', 'error');
    }
  }, [activeProjectId, activeAccountId, loadingContext, searchParams, loadDraftDetail, toast]);

  useEffect(() => {
    void loadStudio();
  }, [loadStudio]);

  const toggleKernelSelect = (kid: string) => {
    setSelectedKernelIds((prev) => {
      if (prev.includes(kid)) return prev.filter((id) => id !== kid);
      if (prev.length >= 2) {
        toast('一次创作最多关联 2 个母题，请先取消一个', 'info');
        return prev;
      }
      return [...prev, kid];
    });
  };

  const handlePreviewAngles = async () => {
    if (!activeProjectId || !activeAccountId) {
      toast('请先选择或创建一个博主账号', 'error');
      return;
    }
    setPreviewingAngles(true);
    try {
      const res = await apiFetch<{ topic: string; angles: AngleOption[]; generation_mode?: string }>(
        `/api/projects/${activeProjectId}/studio/angles/preview`,
        {
          method: 'POST',
          body: JSON.stringify({ account_id: activeAccountId, custom_topic: newTopic, format_id: selectedFormatId || null }),
        }
      );
      setPreviewAngles(res.angles);
      setSelectedAngleIdx(0);
      toast(
        res.generation_mode && res.generation_mode !== 'local_rules'
          ? `已由 ${res.generation_mode} 生成 3 种差异化立意`
          : '已生成 3 种差异化立意（改变观众决定、证明方法与结局）',
        'success'
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : '生成立意失败', 'error');
    } finally {
      setPreviewingAngles(false);
    }
  };

  const handleGenerateDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    if (generating) return;
    if (!activeProjectId || !activeAccountId) {
      toast('请先在顶部选择或创建一个博主账号', 'error');
      return;
    }
    if (selectedAngleIdx === 3 && !customAnglePoint.trim()) {
      toast('选择「自己写立意」时请填写核心观点', 'error');
      return;
    }
    const body: Record<string, unknown> = {
      account_id: activeAccountId,
      custom_topic: newTopic,
      kernel_ids: selectedKernelIds,
      format_id: selectedFormatId || null,
      platform: newPlatform,
      selected_angle_index: selectedAngleIdx,
      previewed_angles: previewAngles.length > 0 ? previewAngles : undefined,
      include_interactive_tool: includeInteractive,
      include_visual_prompts: includePrompts,
    };
    if (selectedAngleIdx === 3 && customAnglePoint.trim()) {
      body.custom_angle = {
        name: customAngleName.trim() || '自定义立意',
        core_point: customAnglePoint.trim(),
        proof_method: customAngleProof.trim() || '已授权个人证据',
        ending: customAngleEnding.trim() || '给出明确下一步验证动作',
      };
    }
    const controller = new AbortController();
    draftAbortRef.current = controller;
    setGenerating(true);
    setGeneratingTopic(newTopic.trim());
    setGeneratingStep('init');
    setGeneratingStage('正在初始化生成任务并融合博主五维风格...');
    try {
      const { draftId: doneDraftId, fallbackScope } = await generateDraftWithProgress({
        projectId: activeProjectId,
        body,
        initialStage: '正在初始化生成任务并融合博主五维风格...',
        onStage: (message, meta) => {
          if (controller.signal.aborted || draftAbortRef.current !== controller) return;
          setGeneratingStage(message);
          if (meta?.stage) setGeneratingStep(meta.stage);
        },
        signal: controller.signal,
      });
      if (controller.signal.aborted || draftAbortRef.current !== controller) return;

      setNewTopic('');
      if (fallbackScope) {
        toast(`真模型调用未成功（${fallbackScope}），已由本地规则生成完整可编辑制作包`, 'info');
      } else {
        toast('已生成完整可编辑制作包（含承诺检查、三开场与逐镜分镜）', 'success');
      }
      const updatedList = await apiFetch<DraftDetail[]>(`/api/projects/${activeProjectId}/studio/drafts`, {
        signal: controller.signal,
      });
      if (controller.signal.aborted || draftAbortRef.current !== controller) return;
      setDrafts(updatedList);
      await loadDraftDetail(doneDraftId);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      toast(err instanceof Error ? err.message : '生成制作包失败', 'error');
    } finally {
      if (draftAbortRef.current === controller) {
        draftAbortRef.current = null;
        setGenerating(false);
        setGeneratingStage('');
        setGeneratingStep('');
        setGeneratingTopic('');
      }
    }
  };

  const handleSendToKanban = async () => {
    if (!activeProjectId || !activeAccountId || !activeDraft) return;
    setSendingToKanban(true);
    try {
      await apiFetch(`/api/projects/${activeProjectId}/kanban`, {
        method: 'POST',
        body: JSON.stringify({
          account_id: activeAccountId,
          draft_id: activeDraft.id,
          title: activeDraft.title,
          platform: activeDraft.platform,
          primary_goal: activeAccount?.primary_goal || 'followers',
          column_status: 'to_shoot',
          hypothesis: activeDraft.payload.selected_angle?.core_point || '检验首帧承诺与核心兑现效果',
          changed_variable: activeDraft.payload.next_episode_promise || '',
        }),
      });
      toast('已加入排期看板「待拍摄」列', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '送入看板失败', 'error');
    } finally {
      setSendingToKanban(false);
    }
  };

  const handleCompareVersions = async () => {
    if (!activeProjectId || !activeDraft) return;
    try {
      const res = await apiFetch<VersionDiffResult>(
        `/api/projects/${activeProjectId}/studio/drafts/${activeDraft.id}/diff?from_ver=${diffFromVer}&to_ver=${diffToVer}`
      );
      setVersionDiff(res);
    } catch (err) {
      toast(err instanceof Error ? err.message : '对比版本失败', 'error');
    }
  };

  const runRewrite = async (action: string, extra: Record<string, unknown> = {}) => {
    if (!activeProjectId || !activeDraft) return;
    setConflictMsg('');
    setRewritingAction(action);
    const targetSegIdx = typeof extra.segment_index === 'number' ? extra.segment_index : selectedSegIdx;
    try {
      const res = await apiFetch<{ conflict?: boolean; message?: string; change_summary?: string }>(
        `/api/projects/${activeProjectId}/studio/drafts/${activeDraft.id}/rewrite`,
        {
          method: 'POST',
          body: JSON.stringify({ action, segment_index: selectedSegIdx, ...extra }),
        }
      );
      if (res.conflict) {
        setConflictMsg(res.message || '目标段落已锁定，拒绝静默覆盖');
        toast('锁定段保护已生效，未覆盖原内容', 'error');
        return;
      }
      toast(res.change_summary || '已保存新版本', 'success');
      await loadDraftDetail(activeDraft.id, targetSegIdx);
    } catch (e) {
      toast(e instanceof Error ? e.message : '改稿失败', 'error');
    } finally {
      setRewritingAction(null);
    }
  };

  const handleRollback = async (verNum: number) => {
    if (!activeProjectId || !activeDraft) return;
    try {
      await apiFetch(`/api/projects/${activeProjectId}/studio/drafts/${activeDraft.id}/rollback/${verNum}`, {
        method: 'POST',
      });
      toast(`已回滚至 v${verNum}`, 'success');
      await loadDraftDetail(activeDraft.id);
    } catch (err) {
      toast(err instanceof Error ? err.message : '回滚失败', 'error');
    }
  };

  const handleCopyMarkdown = async () => {
    if (!activeProjectId || !activeDraft) return;
    try {
      const md = await apiFetch<string>(`/api/projects/${activeProjectId}/studio/drafts/${activeDraft.id}/export/markdown`);
      await navigator.clipboard.writeText(md);
      toast('已复制 Markdown 分镜稿到剪贴板', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '复制 Markdown 失败', 'error');
    }
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast(`已复制${label}`, 'success');
    } catch {
      toast('复制失败，请手动选中复制', 'error');
    }
  };

  const selectSegment = (idx: number) => {
    setSelectedSegIdx(idx);
    const seg = activeDraft?.payload.storyboard?.[idx];
    if (seg) {
      setEditSpoken(seg.spoken_text);
      setEditScreen(seg.screen_text);
    }
  };

  const audit = activeDraft?.payload.audit_report;
  const selectedSeg = activeDraft?.payload.storyboard?.[selectedSegIdx];
  const latestGenMode = activeDraft?.versions?.[0]?.generation_mode || activeDraft?.payload.generation_meta?.mode || '';
  const isLlmGenerated = latestGenMode.startsWith('llm:') || (latestGenMode !== '' && latestGenMode !== 'local_rules' && latestGenMode !== 'manual_edit' && latestGenMode !== 'rollback');

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <PenTool className="w-4 h-4" />
            </span>
            <h1 className="ks-section-title">创作台 · 从选题立意到可实拍分镜包</h1>
          </div>
          <p className="ks-section-desc pl-10">
            刷新自动恢复草稿；局部改稿实时重算时长、检查首尾兑现与禁词；锁定段严禁静默覆盖。
          </p>
        </div>

        {/* Mobile Step Switcher */}
        <div className="flex lg:hidden ks-tab-bar">
          {[
            { id: 'source', label: '1.新建与草稿' },
            { id: 'editor', label: '2.分镜编辑' },
            { id: 'director', label: '3.导演与导出' },
          ].map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setMobileStep(s.id as typeof mobileStep)}
              className={mobileStep === s.id ? 'ks-tab-active' : 'ks-tab-idle'}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {/* 3-Column Studio Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Column 1: Generator & Draft List */}
        <aside className={`lg:col-span-3 space-y-4 ${mobileStep === 'source' ? 'block' : 'hidden lg:block'}`}>
          <form onSubmit={handleGenerateDraft} className="ks-card p-4 space-y-3 text-xs">
            <h2 className="font-semibold text-sm flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-primary" /> 新建制作包（立意 → 分镜）
            </h2>
            <input
              value={newTopic}
              onChange={(e) => setNewTopic(e.target.value)}
              placeholder="输入选题或留空使用默认方向"
              className="ks-input text-xs"
            />
            <div className="grid grid-cols-2 gap-2">
              <select value={newPlatform} onChange={(e) => setNewPlatform(e.target.value)} className="ks-input text-xs py-1.5">
                <option value="抖音">抖音 · 口播</option>
                <option value="小红书">小红书 · 图文</option>
                <option value="B站">B站 · 演示</option>
              </select>
              <select value={selectedFormatId} onChange={(e) => setSelectedFormatId(e.target.value)} className="ks-input text-xs py-1.5">
                <option value="">默认表达形式</option>
                {formats.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} ({f.default_cost_minutes}分)
                  </option>
                ))}
              </select>
            </div>

            {kernels.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] text-muted-foreground">关联 1~2 个长期母题（已选 {selectedKernelIds.length}/2）</div>
                <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pr-1 pb-1">
                  {kernels.map((k) => {
                    const active = selectedKernelIds.includes(k.id);
                    return (
                      <button
                        key={k.id}
                        type="button"
                        onClick={() => toggleKernelSelect(k.id)}
                        className={`px-2 py-0.5 rounded-md text-[11px] border transition-colors ${
                          active
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'bg-secondary/50 text-muted-foreground hover:text-foreground hover:bg-secondary border-border/70'
                        }`}
                      >
                        {k.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={handlePreviewAngles}
              disabled={previewingAngles}
              className="ks-btn-secondary w-full text-xs"
            >
              {previewingAngles && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              {previewingAngles ? '正在生成立意...' : '先生成 3 种差异化立意'}
            </button>

            {previewAngles.length > 0 && (
              <div className="ks-animate-in space-y-2 rounded-xl border border-border bg-secondary/35 p-2.5">
                <div className="font-semibold text-[11px] text-foreground">选择立意（或自定义）</div>
                {previewAngles.map((ang) => (
                  <label
                    key={ang.index}
                    className={`block rounded-lg border p-2.5 cursor-pointer space-y-1 text-[11px] transition-all ${
                      selectedAngleIdx === ang.index
                        ? 'border-primary bg-primary/[0.06] ring-1 ring-primary/20'
                        : 'bg-card border-border/80 hover:border-foreground/20'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-semibold text-foreground">
                      <input
                        type="radio"
                        name="anglePick"
                        checked={selectedAngleIdx === ang.index}
                        onChange={() => setSelectedAngleIdx(ang.index)}
                        className="accent-primary"
                      />
                      <span>{ang.name}</span>
                    </div>
                    <div className="text-muted-foreground leading-snug">观点：{ang.core_point}</div>
                    {ang.proof_method && <div className="text-muted-foreground">证明：{ang.proof_method}</div>}
                    {ang.ending && <div className="text-muted-foreground">结局：{ang.ending}</div>}
                    {ang.risk && <div className="text-amber-700 dark:text-amber-300">风险：{ang.risk}</div>}
                  </label>
                ))}
                <label
                  className={`block rounded-lg border p-2.5 cursor-pointer text-[11px] ${
                    selectedAngleIdx === 3 ? 'border-primary bg-primary/[0.06]' : 'bg-card border-border/80'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-semibold">
                    <input
                      type="radio"
                      name="anglePick"
                      checked={selectedAngleIdx === 3}
                      onChange={() => setSelectedAngleIdx(3)}
                      className="accent-primary"
                    />
                    <span>自己写立意</span>
                  </div>
                  {selectedAngleIdx === 3 && (
                    <div className="space-y-1.5 mt-2">
                      <input value={customAngleName} onChange={(e) => setCustomAngleName(e.target.value)} placeholder="立意标题" className="ks-input text-[11px] py-1" />
                      <input value={customAnglePoint} onChange={(e) => setCustomAnglePoint(e.target.value)} placeholder="核心观点（必填）" className="ks-input text-[11px] py-1" />
                      <input value={customAngleProof} onChange={(e) => setCustomAngleProof(e.target.value)} placeholder="证明方法" className="ks-input text-[11px] py-1" />
                      <input value={customAngleEnding} onChange={(e) => setCustomAngleEnding(e.target.value)} placeholder="结尾兑现" className="ks-input text-[11px] py-1" />
                    </div>
                  )}
                </label>
              </div>
            )}

            <div className="space-y-1.5 pt-1 text-muted-foreground">
              <label className="flex items-center gap-2 cursor-pointer hover:text-foreground">
                <input type="checkbox" checked={includeInteractive} onChange={(e) => setIncludeInteractive(e.target.checked)} className="rounded accent-primary" />
                附带互动单文件 HTML 提示词
              </label>
              <label className="flex items-center gap-2 cursor-pointer hover:text-foreground">
                <input type="checkbox" checked={includePrompts} onChange={(e) => setIncludePrompts(e.target.checked)} className="rounded accent-primary" />
                附带逐镜即梦/可灵/MJ 提示词
              </label>
            </div>

            {generatingStage && (
              <div className="lg:hidden">
                <DraftGenerationProgress compact stage={generatingStage} step={generatingStep} topic={generatingTopic} />
              </div>
            )}

            <button type="submit" disabled={generating} className="ks-btn-primary w-full text-xs">
              {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              {generating ? '生成中...' : '生成可编辑分镜'}
            </button>
          </form>

          <div className="ks-card p-4 space-y-2.5 text-xs">
            <h2 className="font-semibold text-sm">草稿箱 ({drafts.length})</h2>
            <div className="space-y-1.5 max-h-96 overflow-y-auto pr-0.5">
              {drafts.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => loadDraftDetail(d.id)}
                  className={`w-full text-left rounded-xl border p-2.5 transition-all ${
                    activeDraft?.id === d.id
                      ? 'border-primary bg-primary/[0.05] ring-1 ring-primary/20'
                      : 'border-border/75 hover:bg-secondary/50'
                  }`}
                >
                  <div className="font-medium line-clamp-2 text-foreground leading-snug">
                    {cleanExamplePrefix(d.title)}
                  </div>
                  <div className="text-[11px] text-muted-foreground mt-1 flex items-center justify-between tabular-nums">
                    <span>{d.platform} · v{d.current_version_num}</span>
                    {d.needs_review && <span className="text-rose-600 font-semibold">需复核</span>}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Column 2: Main Editor & Storyboard */}
        <section className={`lg:col-span-6 space-y-4 ${mobileStep === 'editor' ? 'block' : 'hidden lg:block'}`}>
          {!activeDraft ? (
            generating ? (
              <DraftGenerationProgress
                stage={generatingStage || '正在生成分镜制作包...'}
                step={generatingStep}
                topic={generatingTopic}
                testId="studio-draft-progress"
              />
            ) : (
              <div className="ks-card p-12 text-center text-xs text-muted-foreground space-y-2">
                <p>在左侧新建或选择一份草稿，即可开始逐镜制作。</p>
              </div>
            )
          ) : (
            <>
              {generating && generatingStage && (
                <DraftGenerationProgress
                  stage={generatingStage}
                  step={generatingStep}
                  topic={generatingTopic}
                  testId="studio-draft-progress"
                />
              )}

              {activeDraft.payload.generation_meta?.fallback_scope &&
                activeDraft.payload.generation_meta.fallback_scope !== '无密钥本地规则接管' &&
                !isLlmGenerated && (
                  <div
                    data-testid="studio-fallback-notice"
                    className="ks-animate-in rounded-xl border border-amber-300 bg-amber-50/85 dark:bg-amber-950/35 dark:border-amber-800 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="flex items-start gap-2 min-w-0">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span className="leading-snug">
                        本次真模型未返回结果（{activeDraft.payload.generation_meta.fallback_scope}），已由本地规则引擎接管生成可用分镜。
                      </span>
                    </div>
                    <Link href="/settings" className="text-primary font-medium hover:underline shrink-0">
                      检查模型配置 →
                    </Link>
                  </div>
                )}

              {activeDraft.needs_review && (
                <div className="rounded-xl border border-rose-300 bg-rose-50 dark:bg-rose-950/40 p-3.5 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">引用素材权限变更 · 待复核</div>
                    <div className="mt-0.5">{activeDraft.review_reason}</div>
                  </div>
                </div>
              )}

              {conflictMsg && (
                <div className="ks-animate-in rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-950/40 p-3.5 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2">
                  <Lock className="w-4 h-4 shrink-0" />
                  <span>{conflictMsg}</span>
                </div>
              )}

              {/* Packaging, Candidate Titles, 3 Hooks & Platform Pack (Compact so Storyboard Shot 1 appears above fold) */}
              <div className="ks-card p-4 space-y-3 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-2.5">
                  <div className="space-y-1 min-w-0 flex-1">
                    <h2 className="text-[15px] font-semibold tracking-tight text-foreground leading-snug">
                      {cleanExamplePrefix(activeDraft.title)}
                    </h2>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="ks-badge bg-secondary text-secondary-foreground tabular-nums">
                        {activeDraft.platform} · v{activeDraft.current_version_num} · 总长 {audit?.total_duration_sec ?? '-'} 秒
                      </span>
                      <span
                        className={`ks-badge border ${
                          isLlmGenerated
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800'
                            : 'bg-secondary text-muted-foreground border-border'
                        }`}
                      >
                        {isLlmGenerated ? formatGenerationMode(latestGenMode) : '本地规则引擎'}
                      </span>
                      {audit && (
                        <span
                          className={`ks-badge border ${
                            audit.passed
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200/80 dark:bg-emerald-950/40 dark:text-emerald-200 dark:border-emerald-800/70'
                              : 'bg-amber-50 text-amber-900 border-amber-200/80 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800/70'
                          }`}
                          title={audit.passed ? '承诺检查、时长连续性与禁词审核全部通过' : audit.issues.join('；')}
                        >
                          {audit.passed ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
                          {audit.passed ? '校验通过' : `待修 ${audit.issues.length} 项`}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleSendToKanban}
                    disabled={sendingToKanban}
                    className="ks-btn-secondary text-xs py-1.5 px-3 shrink-0"
                  >
                    <FolderKanban className="w-3.5 h-3.5 text-primary" />
                    {sendingToKanban ? '加入中...' : '送入看板待拍'}
                  </button>
                </div>

                {audit && !audit.passed && (
                  <div className="rounded-lg bg-amber-50 text-amber-900 border border-amber-200/80 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800/70 px-3 py-2 flex items-start gap-2 text-[11px]">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>发现 {audit.issues.length} 项待修：{audit.issues.join('；')}</span>
                  </div>
                )}

                {activeDraft.payload.selected_angle && (
                  <div className="rounded-lg bg-secondary/45 border-l-2 border-primary px-3 py-2 text-[11px] leading-relaxed">
                    <strong className="text-foreground">立意：</strong>
                    <span className="font-medium text-primary">{activeDraft.payload.selected_angle.name}</span>
                    {activeDraft.payload.selected_angle.core_point && (
                      <span className="text-muted-foreground"> — {activeDraft.payload.selected_angle.core_point}</span>
                    )}
                  </div>
                )}

                {/* Candidate Titles + Cover/First-Frame Compact Row */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] text-muted-foreground bg-secondary/30 rounded-lg px-3 py-2">
                  <div><strong className="text-foreground">封面大字：</strong>{activeDraft.payload.cover_text}</div>
                  <div><strong className="text-foreground">首帧画面：</strong>{activeDraft.payload.first_frame_sketch}</div>
                </div>

                {activeDraft.payload.titles && activeDraft.payload.titles.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-medium text-muted-foreground shrink-0">备选标题：</span>
                    {activeDraft.payload.titles.map((t, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => copyText(t, '标题')}
                        className="inline-flex items-center gap-1 rounded-md border border-border/80 bg-secondary/30 hover:bg-card hover:border-primary/40 px-2 py-1 text-left text-[11px] transition-colors max-w-full"
                        title="点击复制该标题"
                      >
                        <span className="text-foreground truncate max-w-[260px]">{t}</span>
                        <Copy className="w-3 h-3 text-muted-foreground shrink-0" />
                      </button>
                    ))}
                  </div>
                )}

                {/* 3 Hooks */}
                {activeDraft.payload.hooks && activeDraft.payload.hooks.length > 0 && (
                  <div className="border-t border-border/75 pt-2.5 space-y-1.5">
                    <div className="font-semibold text-foreground text-[11px]">三种前三秒开场（结果反差 / 具体问题 / 视觉动作）</div>
                    <div className="space-y-1">
                      {activeDraft.payload.hooks.map((h, i) => {
                        const isRec = i === (activeDraft.payload.recommended_hook_index ?? 0);
                        return (
                          <div
                            key={i}
                            className={`rounded-lg border px-2.5 py-1.5 flex items-center justify-between gap-2 transition-colors text-[11px] ${
                              isRec
                                ? 'border-primary/35 bg-primary/[0.04]'
                                : 'border-border/70 bg-secondary/20'
                            }`}
                          >
                            <div className="leading-snug min-w-0">
                              <span className="ks-badge bg-card border border-border mr-1.5 py-0 text-[10px]">{h.type}</span>
                              {isRec && <span className="ks-badge bg-primary text-primary-foreground mr-1.5 py-0 text-[10px]">推荐</span>}
                              <span className="text-foreground">{h.text}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => runRewrite('manual_edit', { segment_index: 0, manual_text: h.text })}
                              className="ks-btn-ghost py-0.5 px-2 text-[11px] shrink-0 text-primary hover:bg-primary/10"
                            >
                              套用到第1镜
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Platform Pack */}
                {activeDraft.payload.platform_pack && (
                  <div className="border-t border-border/75 pt-2.5 space-y-1 text-[11px]">
                    <div className="font-semibold text-foreground">
                      平台专属包装（{activeDraft.payload.platform_pack.platform || activeDraft.platform}）
                    </div>
                    {activeDraft.payload.platform_pack.carousel_slides && (
                      <ul className="list-disc pl-4 space-y-0.5 text-muted-foreground leading-snug">
                        {activeDraft.payload.platform_pack.carousel_slides.map((sl, i) => (
                          <li key={i}>{sl}</li>
                        ))}
                      </ul>
                    )}
                    {activeDraft.payload.platform_pack.search_keywords && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        <span className="text-muted-foreground">搜索词：</span>
                        {activeDraft.payload.platform_pack.search_keywords.map((kw, i) => (
                          <span key={i} className="ks-badge bg-secondary text-foreground text-[10px] py-0">#{kw}</span>
                        ))}
                      </div>
                    )}
                    {activeDraft.payload.platform_pack.chapters && (
                      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-muted-foreground">
                        {activeDraft.payload.platform_pack.chapters.map((ch, i) => (
                          <span key={i}><span className="font-mono text-primary font-medium">{ch.time}</span> {ch.label}</span>
                        ))}
                      </div>
                    )}
                    {activeDraft.payload.platform_pack.first_frame_action && (
                      <div className="text-muted-foreground leading-snug">
                        首帧动作：{activeDraft.payload.platform_pack.first_frame_action} ｜ 口播节奏：{activeDraft.payload.platform_pack.voiceover_pace}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Storyboard Film-Script Cards */}
              <div className="space-y-3">
                {activeDraft.payload.storyboard.map((seg, idx) => (
                  <div
                    key={seg.index}
                    onClick={() => selectSegment(idx)}
                    className={`ks-card p-4 cursor-pointer space-y-2.5 text-xs transition-all ${
                      selectedSegIdx === idx
                        ? 'border-primary ring-1 ring-primary/30 shadow-md'
                        : 'hover:border-foreground/20'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-primary tabular-nums">
                          第 {seg.index} 镜（{seg.start_sec}s - {seg.end_sec}s）
                        </span>
                        {seg.payoff_flag && (
                          <span className="ks-badge bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-200 dark:border-emerald-800">
                            ★ 兑现帧
                          </span>
                        )}
                        {seg.locked && (
                          <span className="ks-badge bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800">
                            🔒 已锁定
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          setSelectedSegIdx(idx);
                          void runRewrite('toggle_lock', { segment_index: idx, locked: !seg.locked });
                        }}
                        className="ks-btn-ghost py-1 px-2 text-xs"
                      >
                        {seg.locked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                        {seg.locked ? '解锁' : '锁段'}
                      </button>
                    </div>

                    <div className="text-muted-foreground flex items-start gap-1.5 leading-relaxed">
                      <Camera className="w-3.5 h-3.5 text-muted-foreground/80 shrink-0 mt-0.5" />
                      <span><strong className="text-foreground/80">机位动作：</strong>{seg.camera_action}</span>
                    </div>

                    {/* Teleprompter Spoken Text */}
                    <div className="text-[14px] text-foreground leading-relaxed bg-secondary/45 border border-border/60 rounded-xl px-3.5 py-2.5 font-normal">
                      {seg.spoken_text}
                    </div>

                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
                      <span><strong className="text-foreground/75">屏幕字：</strong>{seg.screen_text}</span>
                      <span><strong className="text-foreground/75">素材：</strong>{seg.asset_ref}</span>
                      {seg.emotion_sound && <span><strong className="text-foreground/75">声音情绪：</strong>{seg.emotion_sound}</span>}
                      {seg.viewer_question && <span><strong className="text-foreground/75">观众在等：</strong>{seg.viewer_question}</span>}
                    </div>

                    {seg.ai_prompts && (seg.ai_prompts.jimeng || seg.ai_prompts.keling || seg.ai_prompts.midjourney) && (
                      <div className="rounded-xl bg-secondary/50 border border-border/75 p-3 text-[11px] space-y-1.5">
                        <div className="font-semibold flex items-center justify-between text-primary">
                          <span className="flex items-center gap-1.5">
                            <ImageIcon className="w-3.5 h-3.5" /> 逐镜视觉生成提示词（即梦 / 可灵 / Midjourney）
                          </span>
                        </div>
                        {seg.ai_prompts.jimeng && (
                          <div className="flex items-start justify-between gap-2">
                            <span><strong>即梦：</strong>{seg.ai_prompts.jimeng}</span>
                            <button type="button" onClick={(e) => { e.stopPropagation(); void copyText(seg.ai_prompts?.jimeng || '', '即梦提示词'); }} className="ks-btn-ghost p-1 shrink-0" title="复制"><Copy className="w-3 h-3" /></button>
                          </div>
                        )}
                        {seg.ai_prompts.keling && (
                          <div className="flex items-start justify-between gap-2">
                            <span><strong>可灵：</strong>{seg.ai_prompts.keling}</span>
                            <button type="button" onClick={(e) => { e.stopPropagation(); void copyText(seg.ai_prompts?.keling || '', '可灵提示词'); }} className="ks-btn-ghost p-1 shrink-0" title="复制"><Copy className="w-3 h-3" /></button>
                          </div>
                        )}
                        {seg.ai_prompts.midjourney && (
                          <div className="flex items-start justify-between gap-2 font-mono text-[10px]">
                            <span><strong>MJ：</strong>{seg.ai_prompts.midjourney}</span>
                            <button type="button" onClick={(e) => { e.stopPropagation(); void copyText(seg.ai_prompts?.midjourney || '', 'MJ 提示词'); }} className="ks-btn-ghost p-1 shrink-0" title="复制"><Copy className="w-3 h-3" /></button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Shoot Prep Checklist */}
              {(activeDraft.payload.prep_checklist?.length || activeDraft.payload.pinned_comment) && (
                <div className="ks-card p-5 space-y-3.5 text-xs">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-sm flex items-center gap-2">
                      <ClipboardCheck className="w-4 h-4 text-primary" /> 实拍准备包、置顶评论与下期承诺
                    </h3>
                    {activeDraft.payload.estimated_minutes && (
                      <span className="ks-badge bg-secondary tabular-nums">预计工时 {activeDraft.payload.estimated_minutes} 分钟</span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {activeDraft.payload.prep_checklist?.length ? (
                      <div className="space-y-1.5">
                        <div className="font-semibold text-foreground">拍前准备清单</div>
                        <ul className="list-disc pl-4 space-y-1 text-muted-foreground leading-relaxed">
                          {activeDraft.payload.prep_checklist.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {activeDraft.payload.shoot_order?.length ? (
                      <div className="space-y-1.5">
                        <div className="font-semibold text-foreground">推荐拍摄顺序</div>
                        <ol className="list-decimal pl-4 space-y-1 text-muted-foreground leading-relaxed">
                          {activeDraft.payload.shoot_order.map((step, i) => (
                            <li key={i}>{step}</li>
                          ))}
                        </ol>
                      </div>
                    ) : null}
                  </div>
                  {activeDraft.payload.pinned_comment && (
                    <div className="rounded-xl bg-secondary/45 border border-border/70 p-3 flex items-start justify-between gap-2.5">
                      <div className="flex items-start gap-2">
                        <MessageCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                        <div>
                          <div className="font-semibold text-foreground">推荐置顶评论</div>
                          <div className="text-muted-foreground mt-0.5 leading-relaxed">{activeDraft.payload.pinned_comment}</div>
                        </div>
                      </div>
                      <button type="button" onClick={() => copyText(activeDraft.payload.pinned_comment || '', '置顶评论')} className="ks-btn-ghost p-1 shrink-0" title="复制"><Copy className="w-3.5 h-3.5" /></button>
                    </div>
                  )}
                  {activeDraft.payload.next_episode_promise && (
                    <div className="text-muted-foreground leading-relaxed">
                      <strong className="text-foreground">下一期承诺：</strong>{activeDraft.payload.next_episode_promise}
                    </div>
                  )}
                </div>
              )}

              {/* Manual Edit Box */}
              <div className="ks-card p-4 space-y-2.5 text-xs">
                <div className="font-semibold text-foreground">手动精修第 {selectedSegIdx + 1} 镜</div>
                <textarea rows={3} value={editSpoken} onChange={(e) => setEditSpoken(e.target.value)} className="ks-input text-xs leading-relaxed" />
                <div className="flex gap-2">
                  <input value={editScreen} onChange={(e) => setEditScreen(e.target.value)} placeholder="屏幕文字" className="ks-input text-xs" />
                  <button
                    type="button"
                    onClick={() => runRewrite('manual_edit', { manual_text: editSpoken, manual_screen_text: editScreen })}
                    className="ks-btn-primary text-xs shrink-0"
                  >
                    保存本镜改动
                  </button>
                </div>
              </div>

              {/* Interactive Tool Prompt */}
              {activeDraft.payload.interactive_tool?.enabled && (
                <div className="ks-card p-5 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-semibold text-sm flex items-center gap-2">
                      <Code2 className="w-4 h-4 text-primary" /> 互动作品单文件 HTML 开发提示词
                    </h3>
                    <button
                      type="button"
                      onClick={() => copyText(activeDraft.payload.interactive_tool?.single_file_html_prompt || '', '单文件 HTML 提示词')}
                      className="ks-btn-secondary text-xs"
                    >
                      <Copy className="w-3.5 h-3.5" /> 复制提示词
                    </button>
                  </div>
                  <p className="text-amber-700 dark:text-amber-300 leading-relaxed">
                    入口口径：{activeDraft.payload.interactive_tool.discovery_path}
                  </p>
                  <pre className="whitespace-pre-wrap rounded-xl bg-secondary/50 border border-border/75 p-3 text-[11px] max-h-48 overflow-y-auto leading-relaxed">
                    {activeDraft.payload.interactive_tool.single_file_html_prompt}
                  </pre>
                </div>
              )}
            </>
          )}
        </section>

        {/* Column 3: Local Director, Versions & Exports */}
        <aside className={`lg:col-span-3 space-y-4 ${mobileStep === 'director' ? 'block' : 'hidden lg:block'}`}>
          <div className="ks-card p-4 space-y-3 text-xs lg:sticky lg:top-20">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold text-sm flex items-center gap-2">
                <Wand2 className="w-4 h-4 text-primary" /> 局部导演（第 {selectedSegIdx + 1} 镜）
              </h2>
              {selectedSeg?.locked && (
                <span className="ks-badge bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800 text-[10px]">
                  已锁
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => runRewrite('de_preach')}
                disabled={!activeDraft || rewritingAction !== null}
                className="ks-btn-secondary text-xs py-2"
              >
                {rewritingAction === 'de_preach' && <Loader2 className="w-3 h-3 animate-spin" />}
                去说教/删套话
              </button>
              <button
                type="button"
                onClick={() => runRewrite('concrete_example')}
                disabled={!activeDraft || rewritingAction !== null}
                className="ks-btn-secondary text-xs py-2"
              >
                {rewritingAction === 'concrete_example' && <Loader2 className="w-3 h-3 animate-spin" />}
                改具体例子
              </button>
              <button
                type="button"
                onClick={() => runRewrite('swap_hook_3s')}
                disabled={!activeDraft || rewritingAction !== null}
                className="ks-btn-secondary text-xs py-2"
              >
                换前三秒
              </button>
              <button
                type="button"
                onClick={() => runRewrite('shorten_20')}
                disabled={!activeDraft || rewritingAction !== null}
                className="ks-btn-secondary text-xs py-2"
              >
                <Scissors className="w-3 h-3" /> 缩短 20%
              </button>
              <button
                type="button"
                onClick={() => runRewrite('compress_45s')}
                disabled={!activeDraft || rewritingAction !== null}
                className="ks-btn-secondary col-span-2 text-xs py-2"
              >
                整稿压到 45 秒以内（保留锁定段）
              </button>
            </div>

            <div className="border-t border-border/80 pt-3 space-y-2">
              <div className="font-semibold text-foreground">插入已授权个人素材</div>
              <select value={injectAssetId} onChange={(e) => setInjectAssetId(e.target.value)} className="ks-input text-xs py-1.5">
                <option value="">选择可公开引用素材...</option>
                {assets.map((a) => (
                  <option key={a.id} value={a.id}>{cleanExamplePrefix(a.title)}</option>
                ))}
              </select>
              <button
                type="button"
                disabled={!activeDraft || !injectAssetId || rewritingAction !== null}
                onClick={() => runRewrite('inject_asset', { asset_id: injectAssetId })}
                className="ks-btn-secondary w-full text-xs"
              >
                插入到第 {selectedSegIdx + 1} 镜
              </button>
            </div>

            <div className="border-t border-border/80 pt-3 flex gap-2">
              <button type="button" onClick={handleCopyMarkdown} disabled={!activeDraft} className="ks-btn-secondary flex-1 text-xs">
                <Copy className="w-3.5 h-3.5" /> 复制 MD
              </button>
              {activeDraft && (
                <a
                  href={`/api/projects/${activeProjectId}/studio/drafts/${activeDraft.id}/export/csv`}
                  className="ks-btn-secondary flex-1 text-xs"
                >
                  <Download className="w-3.5 h-3.5" /> 导出 CSV
                </a>
              )}
            </div>

            {/* Version History & Diff */}
            <div className="border-t border-border/80 pt-3 space-y-2.5">
              <h2 className="font-semibold text-sm flex items-center gap-2">
                <History className="w-4 h-4 text-primary" /> 版本历史与对比
              </h2>
              {activeDraft && activeDraft.versions.length >= 2 && (
                <div className="rounded-xl border border-border/80 bg-secondary/35 p-2.5 space-y-2">
                  <div className="flex items-center gap-1.5">
                    <select
                      aria-label="对比起始版本"
                      value={diffFromVer}
                      onChange={(e) => setDiffFromVer(Number(e.target.value))}
                      className="ks-input text-[11px] py-1 h-7"
                    >
                      {activeDraft.versions.map((v) => (
                        <option key={v.id} value={v.version_num}>v{v.version_num}</option>
                      ))}
                    </select>
                    <span className="text-muted-foreground">→</span>
                    <select
                      aria-label="对比目标版本"
                      value={diffToVer}
                      onChange={(e) => setDiffToVer(Number(e.target.value))}
                      className="ks-input text-[11px] py-1 h-7"
                    >
                      {activeDraft.versions.map((v) => (
                        <option key={v.id} value={v.version_num}>v{v.version_num}</option>
                      ))}
                    </select>
                    <button type="button" onClick={handleCompareVersions} className="ks-btn-secondary py-1 px-2 text-[11px] h-7 shrink-0">
                      <GitCompare className="w-3 h-3" /> 对比差异
                    </button>
                  </div>

                  {versionDiff && (
                    <div className="space-y-1.5 pt-2 border-t border-border/70 text-[11px]">
                      <div className="font-semibold tabular-nums">
                        v{versionDiff.from_version.version_num} ({versionDiff.from_version.duration_sec ?? '-'}s) → v{versionDiff.to_version.version_num} ({versionDiff.to_version.duration_sec ?? '-'}s) · 变动 {versionDiff.changed_segment_count} 镜
                      </div>
                      <div className="space-y-1.5 max-h-48 overflow-y-auto">
                        {versionDiff.segments.filter((s) => s.changed).length === 0 ? (
                          <div className="text-muted-foreground">这两个版本分镜逐字稿与时长无差异。</div>
                        ) : (
                          versionDiff.segments
                            .filter((s) => s.changed)
                            .map((s) => (
                              <div key={s.index} className="rounded-lg bg-card border border-border/80 p-2 space-y-0.5">
                                <div className="font-mono font-semibold text-primary">第 {s.index} 镜变化</div>
                                {s.before && (
                                  <div className="text-rose-700 dark:text-rose-300 line-through">
                                    - [{s.before.start_sec}-{s.before.end_sec}s] {s.before.spoken_text}
                                  </div>
                                )}
                                {s.after && (
                                  <div className="text-emerald-700 dark:text-emerald-300">
                                    + [{s.after.start_sec}-{s.after.end_sec}s] {s.after.spoken_text}
                                  </div>
                                )}
                              </div>
                            ))
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
                {(activeDraft?.versions || []).map((v) => (
                  <div key={v.id} className="rounded-lg bg-secondary/45 px-2.5 py-2 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-medium truncate">v{v.version_num} · {v.change_summary}</div>
                      <div className="text-[10px] text-muted-foreground">{formatGenerationMode(v.generation_mode)}</div>
                    </div>
                    {v.version_num !== activeDraft?.current_version_num && (
                      <button type="button" onClick={() => handleRollback(v.version_num)} className="ks-btn-ghost p-1 shrink-0" title="回滚到此版本">
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

export default function StudioPage() {
  return (
    <Suspense fallback={<div className="p-8 text-xs text-muted-foreground">正在恢复创作台草稿...</div>}>
      <StudioInner />
    </Suspense>
  );
}

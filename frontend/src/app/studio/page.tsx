'use client';

import React, { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  Code2,
  Copy,
  Download,
  GitCompare,
  History,
  Image as ImageIcon,
  Lock,
  MessageCircle,
  RotateCcw,
  Scissors,
  Sparkles,
  Unlock,
  Wand2,
} from 'lucide-react';
import { useWorkspace } from '@/components/WorkspaceContext';
import { apiFetch } from '@/lib/api';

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
  const { activeProjectId, activeAccountId, toast } = useWorkspace();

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

  // Mobile step switch
  const [mobileStep, setMobileStep] = useState<'source' | 'editor' | 'director'>('editor');

  // New Draft Form (with 1~2 kernels, format, 3 angles preview + custom angle)
  const [newTopic, setNewTopic] = useState('');
  const [newPlatform, setNewPlatform] = useState('抖音');
  const [selectedKernelIds, setSelectedKernelIds] = useState<string[]>([]);
  const [selectedFormatId, setSelectedFormatId] = useState('');
  const [previewAngles, setPreviewAngles] = useState<AngleOption[]>([]);
  const [selectedAngleIdx, setSelectedAngleIdx] = useState<number>(0);
  const [customAngleName, setCustomAngleName] = useState('');
  const [customAnglePoint, setCustomAnglePoint] = useState('');
  const [customAngleProof, setCustomAngleProof] = useState('');
  const [customAngleEnding, setCustomAngleEnding] = useState('');
  const [includeInteractive, setIncludeInteractive] = useState(false);
  const [includePrompts, setIncludePrompts] = useState(false);

  // Version Diff state
  const [diffFromVer, setDiffFromVer] = useState<number>(1);
  const [diffToVer, setDiffToVer] = useState<number>(2);
  const [versionDiff, setVersionDiff] = useState<VersionDiffResult | null>(null);

  // Clear project-scoped transient UI state on project switch (strict client isolation)
  useEffect(() => {
    setPreviewAngles([]);
    setSelectedKernelIds([]);
    setSelectedFormatId('');
    setConflictMsg('');
    setVersionDiff(null);
    setInjectAssetId('');
  }, [activeProjectId]);

  const loadDraftDetail = useCallback(
    async (did: string) => {
      if (!activeProjectId) return;
      const detail = await apiFetch<DraftDetail>(`/api/projects/${activeProjectId}/studio/drafts/${did}`);
      setActiveDraft(detail);
      setVersionDiff(null);
      if (detail.versions?.length >= 2) {
        setDiffToVer(detail.versions[0].version_num);
        setDiffFromVer(detail.versions[1].version_num);
      }
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(`ks_draft_${activeProjectId}`, did);
      }
      const seg = detail.payload.storyboard?.[0];
      if (seg) {
        setSelectedSegIdx(0);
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
      } else if (paramRec && activeAccountId) {
        const existingForRec = dlist.find((d) => d.recommendation_id === paramRec);
        if (existingForRec) {
          await loadDraftDetail(existingForRec.id);
        } else {
          const created = await apiFetch<DraftDetail>(`/api/projects/${activeProjectId}/studio/drafts/generate`, {
            method: 'POST',
            body: JSON.stringify({ account_id: activeAccountId, recommendation_id: paramRec }),
          });
          setDrafts((prev) => [created, ...prev]);
          await loadDraftDetail(created.id);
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
  }, [activeProjectId, activeAccountId, searchParams, loadDraftDetail, toast]);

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
    try {
      const res = await apiFetch<{ topic: string; angles: AngleOption[] }>(
        `/api/projects/${activeProjectId}/studio/angles/preview`,
        {
          method: 'POST',
          body: JSON.stringify({ account_id: activeAccountId, custom_topic: newTopic }),
        }
      );
      setPreviewAngles(res.angles);
      setSelectedAngleIdx(0);
      toast('已生成 3 种差异化立意（改变观众决定、证明方法与结局）', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '生成立意失败', 'error');
    }
  };

  const handleGenerateDraft = async (e: React.FormEvent) => {
    e.preventDefault();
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
    try {
      const created = await apiFetch<DraftDetail>(`/api/projects/${activeProjectId}/studio/drafts/generate`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setNewTopic('');
      toast('已生成完整可编辑制作包（含承诺检查、三开场与逐镜分镜）', 'success');
      await loadStudio();
      await loadDraftDetail(created.id);
    } catch (err) {
      toast(err instanceof Error ? err.message : '生成制作包失败', 'error');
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
      await loadDraftDetail(activeDraft.id);
    } catch (e) {
      toast(e instanceof Error ? e.message : '改稿失败', 'error');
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

  const selectSegment = (idx: number) => {
    setSelectedSegIdx(idx);
    const seg = activeDraft?.payload.storyboard?.[idx];
    if (seg) {
      setEditSpoken(seg.spoken_text);
      setEditScreen(seg.screen_text);
    }
  };

  const audit = activeDraft?.payload.audit_report;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-lg font-semibold">创作台 · 从选题立意到可实拍分镜包</h1>
          <p className="text-xs text-muted-foreground">
            刷新自动恢复草稿；局部改稿实时重算时长、检查首尾兑现与禁词；锁定段严禁静默覆盖。
          </p>
        </div>

        {/* Mobile Step Switcher */}
        <div className="flex lg:hidden gap-1">
          {[
            { id: 'source', label: '1.原料与新建' },
            { id: 'editor', label: '2.分镜编辑' },
            { id: 'director', label: '3.导演与导出' },
          ].map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setMobileStep(s.id as typeof mobileStep)}
              className={`ks-btn text-xs ${mobileStep === s.id ? 'bg-primary text-primary-foreground' : 'bg-secondary'}`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {/* 3-Column Studio Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Column 1: Raw Materials & Draft List */}
        <aside className={`lg:col-span-3 space-y-4 ${mobileStep === 'source' ? 'block' : 'hidden lg:block'}`}>
          <form onSubmit={handleGenerateDraft} className="ks-card p-3.5 space-y-2.5 text-xs">
            <h2 className="font-semibold text-sm flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-primary" /> 新建制作包（立意 → 分镜）
            </h2>
            <input
              value={newTopic}
              onChange={(e) => setNewTopic(e.target.value)}
              placeholder="输入选题或留空使用默认方向"
              className="ks-input text-xs"
            />
            <div className="grid grid-cols-2 gap-1.5">
              <select value={newPlatform} onChange={(e) => setNewPlatform(e.target.value)} className="ks-input text-xs">
                <option value="抖音">抖音（首帧+口播）</option>
                <option value="小红书">小红书（图文页序）</option>
                <option value="B站">B站（演示+章节）</option>
              </select>
              <select value={selectedFormatId} onChange={(e) => setSelectedFormatId(e.target.value)} className="ks-input text-xs">
                <option value="">默认表达形式</option>
                {formats.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.name} ({f.default_cost_minutes}分)
                  </option>
                ))}
              </select>
            </div>

            {kernels.length > 0 && (
              <div className="space-y-1">
                <div className="text-[11px] text-muted-foreground">关联 1~2 个长期母题（已选 {selectedKernelIds.length}/2）：</div>
                <div className="flex flex-wrap gap-1 max-h-20 overflow-y-auto">
                  {kernels.map((k) => {
                    const active = selectedKernelIds.includes(k.id);
                    return (
                      <button
                        key={k.id}
                        type="button"
                        onClick={() => toggleKernelSelect(k.id)}
                        className={`px-2 py-0.5 rounded-full text-[10px] border transition-colors ${
                          active ? 'bg-primary text-primary-foreground border-primary' : 'bg-secondary/50 hover:bg-accent'
                        }`}
                      >
                        {k.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <button type="button" onClick={handlePreviewAngles} className="ks-btn-secondary w-full text-xs">
              先生成 3 种差异化立意
            </button>

            {previewAngles.length > 0 && (
              <div className="space-y-1.5 rounded border bg-secondary/25 p-2">
                <div className="font-medium text-[11px]">选择立意（或自定义）：</div>
                {previewAngles.map((ang) => (
                  <label
                    key={ang.index}
                    className={`block rounded border p-2 cursor-pointer space-y-0.5 text-[11px] ${
                      selectedAngleIdx === ang.index ? 'border-primary bg-primary/10' : 'bg-card hover:bg-accent/40'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 font-medium">
                      <input
                        type="radio"
                        name="anglePick"
                        checked={selectedAngleIdx === ang.index}
                        onChange={() => setSelectedAngleIdx(ang.index)}
                      />
                      <span>{ang.name}</span>
                    </div>
                    <div className="text-muted-foreground">观点：{ang.core_point}</div>
                    {ang.proof_method && <div className="text-muted-foreground">证明：{ang.proof_method}</div>}
                    {ang.ending && <div className="text-muted-foreground">结局：{ang.ending}</div>}
                    {ang.risk && <div className="text-amber-700 dark:text-amber-300">风险：{ang.risk}</div>}
                  </label>
                ))}
                <label
                  className={`block rounded border p-2 cursor-pointer text-[11px] ${
                    selectedAngleIdx === 3 ? 'border-primary bg-primary/10' : 'bg-card'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-medium">
                    <input
                      type="radio"
                      name="anglePick"
                      checked={selectedAngleIdx === 3}
                      onChange={() => setSelectedAngleIdx(3)}
                    />
                    <span>自己写立意</span>
                  </div>
                  {selectedAngleIdx === 3 && (
                    <div className="space-y-1.5 mt-1.5">
                      <input value={customAngleName} onChange={(e) => setCustomAngleName(e.target.value)} placeholder="立意标题" className="ks-input text-[11px] py-1" />
                      <input value={customAnglePoint} onChange={(e) => setCustomAnglePoint(e.target.value)} placeholder="核心观点（必填）" className="ks-input text-[11px] py-1" />
                      <input value={customAngleProof} onChange={(e) => setCustomAngleProof(e.target.value)} placeholder="证明方法" className="ks-input text-[11px] py-1" />
                      <input value={customAngleEnding} onChange={(e) => setCustomAngleEnding(e.target.value)} placeholder="结尾兑现" className="ks-input text-[11px] py-1" />
                    </div>
                  )}
                </label>
              </div>
            )}

            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={includeInteractive} onChange={(e) => setIncludeInteractive(e.target.checked)} />
              附带互动单文件 HTML 提示词
            </label>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={includePrompts} onChange={(e) => setIncludePrompts(e.target.checked)} />
              附带逐镜即梦/可灵/MJ 提示词
            </label>
            <button type="submit" className="ks-btn-primary w-full text-xs">生成可编辑分镜</button>
          </form>

          <div className="ks-card p-3.5 space-y-2 text-xs">
            <h2 className="font-semibold text-sm">草稿列表 ({drafts.length})</h2>
            <div className="space-y-1.5 max-h-96 overflow-y-auto">
              {drafts.map((d) => (
                <button
                  key={d.id}
                  type="button"
                  onClick={() => loadDraftDetail(d.id)}
                  className={`w-full text-left rounded border p-2 transition-colors ${
                    activeDraft?.id === d.id ? 'border-primary bg-primary/10' : 'hover:bg-accent/50'
                  }`}
                >
                  <div className="font-medium line-clamp-2">{d.title}</div>
                  <div className="text-[11px] text-muted-foreground mt-0.5 flex items-center justify-between">
                    <span>{d.platform} · v{d.current_version_num}</span>
                    {d.needs_review && <span className="text-rose-600 font-semibold">⚠️需复核</span>}
                  </div>
                </button>
              ))}
            </div>
          </div>
        </aside>

        {/* Column 2: Main Editor & Storyboard */}
        <section className={`lg:col-span-6 space-y-4 ${mobileStep === 'editor' ? 'block' : 'hidden lg:block'}`}>
          {!activeDraft ? (
            <div className="ks-card p-8 text-center text-xs text-muted-foreground">
              左侧新建或选择一份草稿开始逐镜制作。
            </div>
          ) : (
            <>
              {activeDraft.needs_review && (
                <div className="rounded-lg border border-rose-300 bg-rose-50 dark:bg-rose-950/40 p-3 text-xs text-rose-800 dark:text-rose-200 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold">引用素材权限变更 · 待复核</div>
                    <div>{activeDraft.review_reason}</div>
                  </div>
                </div>
              )}

              {conflictMsg && (
                <div className="rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/40 p-3 text-xs text-amber-900 dark:text-amber-200">
                  🔒 {conflictMsg}
                </div>
              )}

              {/* Packaging, 3 Hooks, Platform Pack & Promise Check */}
              <div className="ks-card p-4 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold">{activeDraft.title}</h2>
                  <span className="ks-badge bg-secondary">
                    {activeDraft.platform} · v{activeDraft.current_version_num} · 总长 {audit?.total_duration_sec ?? '-'} 秒
                  </span>
                </div>
                {activeDraft.payload.selected_angle && (
                  <div className="rounded bg-secondary/40 px-2.5 py-1.5 text-[11px]">
                    <strong>当前采用立意：</strong>{activeDraft.payload.selected_angle.name} — {activeDraft.payload.selected_angle.core_point}
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-muted-foreground">
                  <div><strong>封面字：</strong>{activeDraft.payload.cover_text}</div>
                  <div><strong>首帧画面：</strong>{activeDraft.payload.first_frame_sketch}</div>
                </div>

                {/* 3 Hooks & Recommendation Reason */}
                {activeDraft.payload.hooks && activeDraft.payload.hooks.length > 0 && (
                  <div className="border-t pt-2.5 space-y-1.5">
                    <div className="font-semibold">三种前三秒开场（结果反差 / 具体问题 / 视觉动作）</div>
                    <div className="space-y-1">
                      {activeDraft.payload.hooks.map((h, i) => {
                        const isRec = i === (activeDraft.payload.recommended_hook_index ?? 0);
                        return (
                          <div key={i} className={`rounded border px-2.5 py-1.5 flex items-start justify-between gap-2 ${isRec ? 'border-primary/50 bg-primary/5' : 'bg-secondary/30'}`}>
                            <div>
                              <span className="ks-badge bg-card border mr-1.5">{h.type}</span>
                              {isRec && <span className="ks-badge bg-primary text-primary-foreground mr-1.5">推荐</span>}
                              <span>{h.text}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => runRewrite('manual_edit', { segment_index: 0, manual_text: h.text })}
                              className="ks-btn-ghost py-0.5 px-1.5 text-[10px] shrink-0"
                            >
                              套用到第1镜
                            </button>
                          </div>
                        );
                      })}
                    </div>
                    {activeDraft.payload.recommended_hook_reason && (
                      <div className="text-[11px] text-muted-foreground">推荐理由：{activeDraft.payload.recommended_hook_reason}</div>
                    )}
                  </div>
                )}

                {/* Platform-Specific Packaging */}
                {activeDraft.payload.platform_pack && (
                  <div className="border-t pt-2.5 space-y-1">
                    <div className="font-semibold">平台专属包装（{activeDraft.payload.platform_pack.platform || activeDraft.platform}）</div>
                    {activeDraft.payload.platform_pack.carousel_slides && (
                      <ul className="list-disc pl-4 space-y-0.5 text-muted-foreground">
                        {activeDraft.payload.platform_pack.carousel_slides.map((sl, i) => (
                          <li key={i}>{sl}</li>
                        ))}
                      </ul>
                    )}
                    {activeDraft.payload.platform_pack.search_keywords && (
                      <div className="flex flex-wrap gap-1 pt-1">
                        <span className="text-muted-foreground">搜索词：</span>
                        {activeDraft.payload.platform_pack.search_keywords.map((kw, i) => (
                          <span key={i} className="ks-badge bg-secondary">#{kw}</span>
                        ))}
                      </div>
                    )}
                    {activeDraft.payload.platform_pack.chapters && (
                      <div className="space-y-0.5 text-muted-foreground">
                        {activeDraft.payload.platform_pack.chapters.map((ch, i) => (
                          <div key={i}><span className="font-mono">{ch.time}</span> · {ch.label}</div>
                        ))}
                      </div>
                    )}
                    {activeDraft.payload.platform_pack.first_frame_action && (
                      <div className="text-muted-foreground">
                        首帧动作：{activeDraft.payload.platform_pack.first_frame_action} ｜ 口播节奏：{activeDraft.payload.platform_pack.voiceover_pace}
                      </div>
                    )}
                  </div>
                )}

                {audit && (
                  <div
                    className={`rounded px-2.5 py-1.5 flex items-center gap-2 ${
                      audit.passed
                        ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200'
                        : 'bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200'
                    }`}
                  >
                    {audit.passed ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertTriangle className="w-4 h-4 shrink-0" />}
                    <span>
                      {audit.passed
                        ? '承诺检查、时长连续性与禁词审核全部通过'
                        : `发现 ${audit.issues.length} 项待修：${audit.issues.join('；')}`}
                    </span>
                  </div>
                )}
              </div>

              {/* Storyboard Segments */}
              <div className="space-y-2.5">
                {activeDraft.payload.storyboard.map((seg, idx) => (
                  <div
                    key={seg.index}
                    onClick={() => selectSegment(idx)}
                    className={`ks-card p-3.5 cursor-pointer space-y-2 text-xs transition-colors ${
                      selectedSegIdx === idx ? 'ring-2 ring-primary' : 'hover:bg-accent/30'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-primary">
                          第 {seg.index} 镜（{seg.start_sec}s - {seg.end_sec}s）
                        </span>
                        {seg.payoff_flag && <span className="ks-badge bg-emerald-100 text-emerald-800">★ 兑现帧</span>}
                        {seg.locked && <span className="ks-badge bg-amber-100 text-amber-800">🔒 已锁定</span>}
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
                    <div className="text-muted-foreground"><strong>机位动作：</strong>{seg.camera_action}</div>
                    <div className="text-sm text-foreground leading-relaxed bg-secondary/40 rounded p-2">
                      {seg.spoken_text}
                    </div>
                    <div className="flex flex-wrap gap-3 text-[11px] text-muted-foreground">
                      <span>屏幕字：{seg.screen_text}</span>
                      <span>素材：{seg.asset_ref}</span>
                      {seg.emotion_sound && <span>情绪/声音：{seg.emotion_sound}</span>}
                      <span>观众在等：{seg.viewer_question}</span>
                    </div>
                    {seg.ai_prompts && (seg.ai_prompts.jimeng || seg.ai_prompts.keling || seg.ai_prompts.midjourney) && (
                      <div className="rounded bg-muted/60 p-2 text-[11px] space-y-1 border-t">
                        <div className="font-medium flex items-center gap-1 text-primary">
                          <ImageIcon className="w-3 h-3" /> 逐镜视觉生成提示词（即梦 / 可灵 / Midjourney）
                        </div>
                        {seg.ai_prompts.jimeng && <div><strong>即梦：</strong>{seg.ai_prompts.jimeng}</div>}
                        {seg.ai_prompts.keling && <div><strong>可灵：</strong>{seg.ai_prompts.keling}</div>}
                        {seg.ai_prompts.midjourney && <div className="font-mono text-[10px]"><strong>MJ：</strong>{seg.ai_prompts.midjourney}</div>}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Shoot Prep Checklist, Order, Pinned Comment & Next Promise */}
              {(activeDraft.payload.prep_checklist?.length || activeDraft.payload.pinned_comment) && (
                <div className="ks-card p-4 space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-sm flex items-center gap-1.5">
                      <ClipboardCheck className="w-4 h-4 text-primary" /> 实拍准备包、置顶评论与下期承诺
                    </h3>
                    {activeDraft.payload.estimated_minutes && (
                      <span className="ks-badge bg-secondary">预计工时 {activeDraft.payload.estimated_minutes} 分钟</span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {activeDraft.payload.prep_checklist?.length ? (
                      <div className="space-y-1">
                        <div className="font-medium">拍前准备清单</div>
                        <ul className="list-disc pl-4 space-y-0.5 text-muted-foreground">
                          {activeDraft.payload.prep_checklist.map((item, i) => (
                            <li key={i}>{item}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {activeDraft.payload.shoot_order?.length ? (
                      <div className="space-y-1">
                        <div className="font-medium">推荐拍摄顺序</div>
                        <ol className="list-decimal pl-4 space-y-0.5 text-muted-foreground">
                          {activeDraft.payload.shoot_order.map((step, i) => (
                            <li key={i}>{step}</li>
                          ))}
                        </ol>
                      </div>
                    ) : null}
                  </div>
                  {activeDraft.payload.pinned_comment && (
                    <div className="rounded bg-secondary/40 p-2.5 flex items-start gap-2">
                      <MessageCircle className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                      <div>
                        <div className="font-medium">推荐置顶评论（只问观众愿意回答的问题）</div>
                        <div className="text-muted-foreground mt-0.5">{activeDraft.payload.pinned_comment}</div>
                      </div>
                    </div>
                  )}
                  {activeDraft.payload.next_episode_promise && (
                    <div className="text-muted-foreground">
                      <strong>下一期承诺：</strong>{activeDraft.payload.next_episode_promise}
                    </div>
                  )}
                </div>
              )}

              {/* Selected Segment Manual Edit Box */}
              <div className="ks-card p-3.5 space-y-2 text-xs">
                <div className="font-semibold">手动精修第 {selectedSegIdx + 1} 镜</div>
                <textarea rows={3} value={editSpoken} onChange={(e) => setEditSpoken(e.target.value)} className="ks-input text-xs" />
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

              {/* Interactive Tool Single-file HTML Prompt */}
              {activeDraft.payload.interactive_tool?.enabled && (
                <div className="ks-card p-4 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <h3 className="font-semibold text-sm flex items-center gap-1.5">
                      <Code2 className="w-4 h-4 text-primary" /> 互动作品单文件 HTML 开发提示词
                    </h3>
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard.writeText(activeDraft.payload.interactive_tool?.single_file_html_prompt || '');
                        toast('已复制单文件 HTML 开发提示词', 'success');
                      }}
                      className="ks-btn-secondary text-xs"
                    >
                      <Copy className="w-3.5 h-3.5" /> 复制提示词
                    </button>
                  </div>
                  <p className="text-amber-700 dark:text-amber-300">
                    入口口径：{activeDraft.payload.interactive_tool.discovery_path}
                  </p>
                  <pre className="whitespace-pre-wrap rounded bg-muted p-2.5 text-[11px] max-h-44 overflow-y-auto">
                    {activeDraft.payload.interactive_tool.single_file_html_prompt}
                  </pre>
                </div>
              )}
            </>
          )}
        </section>

        {/* Column 3: Local Director, Versions & Exports */}
        <aside className={`lg:col-span-3 space-y-4 ${mobileStep === 'director' ? 'block' : 'hidden lg:block'}`}>
          <div className="ks-card p-3.5 space-y-2.5 text-xs">
            <h2 className="font-semibold text-sm flex items-center gap-1.5">
              <Wand2 className="w-4 h-4 text-primary" /> 局部导演（针对第 {selectedSegIdx + 1} 镜）
            </h2>
            <div className="grid grid-cols-2 gap-1.5">
              <button type="button" onClick={() => runRewrite('de_preach')} disabled={!activeDraft} className="ks-btn-secondary text-xs">去说教/删套话</button>
              <button type="button" onClick={() => runRewrite('concrete_example')} disabled={!activeDraft} className="ks-btn-secondary text-xs">改具体例子</button>
              <button type="button" onClick={() => runRewrite('swap_hook_3s')} disabled={!activeDraft} className="ks-btn-secondary text-xs">换前三秒</button>
              <button type="button" onClick={() => runRewrite('shorten_20')} disabled={!activeDraft} className="ks-btn-secondary text-xs">
                <Scissors className="w-3 h-3" /> 缩短 20%
              </button>
              <button type="button" onClick={() => runRewrite('compress_45s')} disabled={!activeDraft} className="ks-btn-secondary col-span-2 text-xs">
                整稿压到 45 秒以内（保留锁定段）
              </button>
            </div>

            <div className="border-t pt-2.5 space-y-1.5">
              <div className="font-medium">插入已授权个人素材</div>
              <select value={injectAssetId} onChange={(e) => setInjectAssetId(e.target.value)} className="ks-input text-xs">
                <option value="">选择可公开引用素材...</option>
                {assets.map((a) => (
                  <option key={a.id} value={a.id}>{a.title}</option>
                ))}
              </select>
              <button
                type="button"
                disabled={!activeDraft || !injectAssetId}
                onClick={() => runRewrite('inject_asset', { asset_id: injectAssetId })}
                className="ks-btn-secondary w-full text-xs"
              >
                插入到第 {selectedSegIdx + 1} 镜
              </button>
            </div>

            <div className="border-t pt-2.5 flex gap-2">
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
          </div>

          <div className="ks-card p-3.5 space-y-2.5 text-xs">
            <h2 className="font-semibold text-sm flex items-center gap-1.5">
              <History className="w-4 h-4 text-primary" /> 版本历史、差异对比与回滚
            </h2>
            {activeDraft && activeDraft.versions.length >= 2 && (
              <div className="rounded border bg-secondary/30 p-2 space-y-1.5">
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="对比起始版本"
                    value={diffFromVer}
                    onChange={(e) => setDiffFromVer(Number(e.target.value))}
                    className="ks-input text-[11px] py-1"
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
                    className="ks-input text-[11px] py-1"
                  >
                    {activeDraft.versions.map((v) => (
                      <option key={v.id} value={v.version_num}>v{v.version_num}</option>
                    ))}
                  </select>
                  <button type="button" onClick={handleCompareVersions} className="ks-btn-secondary py-1 px-2 text-[11px] shrink-0">
                    <GitCompare className="w-3 h-3" /> 对比差异
                  </button>
                </div>

                {versionDiff && (
                  <div className="space-y-1.5 pt-1 border-t text-[11px]">
                    <div className="font-medium">
                      v{versionDiff.from_version.version_num} ({versionDiff.from_version.duration_sec ?? '-'}s) → v{versionDiff.to_version.version_num} ({versionDiff.to_version.duration_sec ?? '-'}s) · 变动 {versionDiff.changed_segment_count} 镜
                    </div>
                    <div className="space-y-1 max-h-48 overflow-y-auto">
                      {versionDiff.segments.filter((s) => s.changed).length === 0 ? (
                        <div className="text-muted-foreground">这两个版本分镜逐字稿与时长无差异。</div>
                      ) : (
                        versionDiff.segments
                          .filter((s) => s.changed)
                          .map((s) => (
                            <div key={s.index} className="rounded bg-card border p-1.5 space-y-0.5">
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

            <div className="space-y-1.5 max-h-64 overflow-y-auto">
              {(activeDraft?.versions || []).map((v) => (
                <div key={v.id} className="rounded bg-secondary/40 p-2 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-medium">v{v.version_num} · {v.change_summary}</div>
                    <div className="text-[10px] text-muted-foreground">{v.generation_mode}</div>
                  </div>
                  {v.version_num !== activeDraft?.current_version_num && (
                    <button type="button" onClick={() => handleRollback(v.version_num)} className="ks-btn-ghost p-1" title="回滚到此版本">
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}

export default function StudioPage() {
  return (
    <Suspense fallback={<div className="p-6 text-xs text-muted-foreground">正在恢复创作台草稿...</div>}>
      <StudioInner />
    </Suspense>
  );
}

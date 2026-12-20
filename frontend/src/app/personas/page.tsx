'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { Archive, Calendar, CheckCircle2, Copy, FileText, Plus, Save, Sparkles, Upload, UserCog, Wand2 } from 'lucide-react';
import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
} from 'recharts';
import { useWorkspace } from '@/components/WorkspaceContext';
import { apiFetch, GOAL_LABELS } from '@/lib/api';

interface SeriesColumnItem {
  id: string;
  name: string;
  audience_desc: string;
  episode_promise: string;
  unique_evidence: string;
  repeat_cost_minutes: number;
  follow_up_topics: string[];
  schedule: Array<{ episode: number; week: number; pair: string; topic: string; variable: string }>;
  decision_rules: Record<string, string>;
}

export default function PersonasPage() {
  const {
    projects,
    activeProjectId,
    activeProject,
    accounts,
    activeAccount,
    setActiveProjectId,
    refreshWorkspace,
    toast,
  } = useWorkspace();

  // New project / clone blank
  const [newProjName, setNewProjName] = useState('');
  const [newProjClient, setNewProjClient] = useState('');
  const [cloneName, setCloneName] = useState('');

  // Account onboarding (5 questions + 3 help requests)
  const [accName, setAccName] = useState('');
  const [accPlatform, setAccPlatform] = useState('抖音');
  const [accAudience, setAccAudience] = useState('');
  const [accPromise, setAccPromise] = useState('');
  const [accResources, setAccResources] = useState('');
  const [accMinutes, setAccMinutes] = useState(45);
  const [accGoal, setAccGoal] = useState('followers');
  const [accCamera, setAccCamera] = useState('可出镜');
  const [helpText, setHelpText] = useState('');

  // 5D Style sliders (real form values)
  const [sliders, setSliders] = useState({
    style_empathy: 60,
    style_sharpness: 55,
    style_absurdity: 20,
    style_reflection: 50,
    style_practicality: 75,
  });
  const [sampleSentence, setSampleSentence] = useState('很多人都在纠结两个工作怎么选，其实把通勤时间算进去就清楚了。');
  const [stylePreview, setStylePreview] = useState<{ rewritten: string; active_effects: string[] } | null>(null);

  // Columns & Client Brief
  const [columns, setColumns] = useState<SeriesColumnItem[]>([]);
  const [briefMarkdown, setBriefMarkdown] = useState('');
  const [briefRedact, setBriefRedact] = useState(true);

  // Long-term profile full editor state
  const [profBackground, setProfBackground] = useState('');
  const [profAudienceSit, setProfAudienceSit] = useState('');
  const [profExpertise, setProfExpertise] = useState('');
  const [profMonetization, setProfMonetization] = useState('');
  const [profAttract, setProfAttract] = useState('');
  const [profAvoid, setProfAvoid] = useState('');
  const [profWeeklyCap, setProfWeeklyCap] = useState(3);
  const [profCamera, setProfCamera] = useState('可出镜');
  const [profEquipment, setProfEquipment] = useState('');
  const [profTargetAud, setProfTargetAud] = useState('');
  const [profPromise, setProfPromise] = useState('');

  // Liked / Disliked drafts & extracted style confirmation
  const [likedDraftsText, setLikedDraftsText] = useState('');
  const [dislikedDraftsText, setDislikedDraftsText] = useState('');

  // Historical CSV Import
  const [csvText, setCsvText] = useState('标题,平台\n两千块买55小时实测,抖音\n表格去重3行防错,小红书');
  const [csvPreview, setCsvPreview] = useState<{ total_rows: number; duplicates_detected: number; created_ids: string[] } | null>(null);

  // Clear project-scoped transient UI state on project switch (strict client isolation)
  useEffect(() => {
    setBriefMarkdown('');
    setCsvPreview(null);
  }, [activeProjectId]);

  useEffect(() => {
    if (activeAccount) {
      setSliders({
        style_empathy: activeAccount.style_empathy,
        style_sharpness: activeAccount.style_sharpness,
        style_absurdity: activeAccount.style_absurdity,
        style_reflection: activeAccount.style_reflection,
        style_practicality: activeAccount.style_practicality,
      });
      setProfBackground(activeAccount.background || '');
      setProfAudienceSit(activeAccount.audience_situation || '');
      setProfExpertise(activeAccount.expertise_boundary || '');
      setProfMonetization(activeAccount.monetization_path || '');
      setProfAttract(activeAccount.attract_who || '');
      setProfAvoid(activeAccount.avoid_who || '');
      setProfWeeklyCap(activeAccount.weekly_capacity || 3);
      setProfCamera(activeAccount.camera_privacy_limits || '可出镜');
      setProfEquipment(activeAccount.equipment_budget || '');
      setProfTargetAud(activeAccount.target_audience || '');
      setProfPromise(activeAccount.value_promise || '');
      setLikedDraftsText((activeAccount.liked_drafts || []).join('\n'));
      setDislikedDraftsText((activeAccount.disliked_drafts || []).join('\n'));
    }
  }, [activeAccount]);

  const loadColumns = useCallback(async () => {
    if (!activeProjectId) return;
    try {
      const qs = activeAccount ? `?account_id=${activeAccount.id}` : '';
      const cols = await apiFetch<SeriesColumnItem[]>(`/api/projects/${activeProjectId}/columns${qs}`);
      setColumns(cols);
    } catch {
      setColumns([]);
    }
  }, [activeProjectId, activeAccount]);

  // Clear project-scoped transient UI state on project switch (strict client isolation)
  useEffect(() => {
    setBriefMarkdown('');
    setCsvPreview(null);
  }, [activeProjectId]);

  useEffect(() => {
    void loadColumns();
  }, [loadColumns]);

  // Real-time 5D style preview using actual form values
  const runStylePreview = useCallback(
    async (vals: typeof sliders, sentence: string) => {
      try {
        const res = await apiFetch<{ rewritten: string; active_effects: string[] }>('/api/persona/style-preview', {
          method: 'POST',
          body: JSON.stringify({ sample_sentence: sentence, ...vals }),
        });
        setStylePreview(res);
      } catch {
        // ignore
      }
    },
    []
  );

  // Clear project-scoped transient UI state on project switch (strict client isolation)
  useEffect(() => {
    setBriefMarkdown('');
    setCsvPreview(null);
  }, [activeProjectId]);

  useEffect(() => {
    const t = setTimeout(() => void runStylePreview(sliders, sampleSentence), 180);
    return () => clearTimeout(t);
  }, [sliders, sampleSentence, runStylePreview]);

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjName.trim()) return;
    try {
      const created = await apiFetch<{ id: string }>('/api/projects', {
        method: 'POST',
        body: JSON.stringify({ name: newProjName, client_label: newProjClient }),
      });
      setNewProjName('');
      setNewProjClient('');
      await refreshWorkspace();
      setActiveProjectId(created.id);
      toast('已新建独立隔离的客户项目', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '创建项目失败', 'error');
    }
  };

  const handleCloneBlank = async () => {
    if (!activeProjectId || !cloneName.trim()) return;
    try {
      const cloned = await apiFetch<{ id: string }>(
        `/api/projects/${activeProjectId}/clone-blank?new_name=${encodeURIComponent(cloneName)}`,
        { method: 'POST' }
      );
      setCloneName('');
      await refreshWorkspace();
      setActiveProjectId(cloned.id);
      toast('已克隆空白客户模板（原客户姓名、故事、素材已清除）', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '克隆空白模板失败', 'error');
    }
  };

  const handleInferAudience = async () => {
    const list = helpText
      .split(/[\n,，；;]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (list.length === 0) {
      toast('请先填至少 1 条最近别人来找你帮忙的事情', 'error');
      return;
    }
    try {
      const res = await apiFetch<{ inferred_audience: string; inferred_promise: string }>('/api/persona/infer-audience', {
        method: 'POST',
        body: JSON.stringify({ help_requests: list }),
      });
      setAccAudience(res.inferred_audience);
      if (!accPromise) setAccPromise(res.inferred_promise);
      toast('已从三次求助反推出服务对象（待确认假设）', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '反推受众失败', 'error');
    }
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || !accName.trim()) return;
    try {
      await apiFetch(`/api/projects/${activeProjectId}/accounts`, {
        method: 'POST',
        body: JSON.stringify({
          name: accName,
          platform: accPlatform,
          target_audience: accAudience,
          value_promise: accPromise,
          available_resources: accResources,
          today_time_minutes: accMinutes,
          primary_goal: accGoal,
          camera_privacy_limits: accCamera,
          help_requests: helpText
            .split(/[\n,，；;]/)
            .map((s) => s.trim())
            .filter(Boolean),
          ...sliders,
        }),
      });
      setAccName('');
      setAccAudience('');
      setAccPromise('');
      setAccResources('');
      setHelpText('');
      await refreshWorkspace();
      toast('博主账号已创建，可立即回到首页生成今日决策', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '创建博主账号失败', 'error');
    }
  };

  const handleArchiveProject = async (projectId: string, projectName: string) => {
    try {
      await apiFetch(`/api/projects/${projectId}/archive?archived=true`, { method: 'PATCH' });
      await refreshWorkspace();
      toast(`已归档客户项目「${projectName}」`, 'info');
    } catch (e) {
      toast(e instanceof Error ? e.message : '归档失败', 'error');
    }
  };

  const handleSaveLongTermProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || !activeAccount) return;
    try {
      await apiFetch(`/api/projects/${activeProjectId}/accounts/${activeAccount.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          target_audience: profTargetAud,
          value_promise: profPromise,
          background: profBackground,
          audience_situation: profAudienceSit,
          expertise_boundary: profExpertise,
          monetization_path: profMonetization,
          attract_who: profAttract,
          avoid_who: profAvoid,
          weekly_capacity: profWeeklyCap,
          camera_privacy_limits: profCamera,
          equipment_budget: profEquipment,
        }),
      });
      await refreshWorkspace();
      toast('长期档案已保存（历史已发布快照保持冻结不变）', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存长期档案失败', 'error');
    }
  };

  const handleExtractDraftStyle = async () => {
    if (!activeProjectId || !activeAccount) return;
    const liked = likedDraftsText.split('\n').map((s) => s.trim()).filter(Boolean);
    const disliked = dislikedDraftsText.split('\n').map((s) => s.trim()).filter(Boolean);
    try {
      await apiFetch(`/api/projects/${activeProjectId}/accounts/${activeAccount.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ liked_drafts: liked, disliked_drafts: disliked }),
      });
      await refreshWorkspace();
      toast('已从满意/不满意原稿提取句长、节奏与反例，请核对后确认', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '提取风格失败', 'error');
    }
  };

  const handleConfirmExtractedStyle = async () => {
    if (!activeProjectId || !activeAccount || !activeAccount.extracted_style) return;
    try {
      await apiFetch(`/api/projects/${activeProjectId}/accounts/${activeAccount.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          extracted_style: { ...activeAccount.extracted_style, confirmed: true },
        }),
      });
      await refreshWorkspace();
      toast('已确认个人原稿表达风格特征', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '确认风格失败', 'error');
    }
  };

  const handleSaveSliders = async () => {
    if (!activeProjectId || !activeAccount) return;
    try {
      await apiFetch(`/api/projects/${activeProjectId}/accounts/${activeAccount.id}`, {
        method: 'PATCH',
        body: JSON.stringify(sliders),
      });
      await refreshWorkspace();
      toast('五维风格偏好已保存（不影响历史发布快照）', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存五维风格失败', 'error');
    }
  };

  const handleGenerateColumns = async () => {
    if (!activeProjectId || !activeAccount) return;
    try {
      const cols = await apiFetch<SeriesColumnItem[]>(
        `/api/projects/${activeProjectId}/accounts/${activeAccount.id}/generate-columns`,
        { method: 'POST' }
      );
      setColumns(cols);
      toast('已生成 2 条可持续栏目假设与首轮 6 条排期', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '生成栏目排期失败', 'error');
    }
  };

  const handleGenerateClientBrief = async () => {
    if (!activeProjectId || !activeAccount) return;
    try {
      const res = await apiFetch<{ content_markdown: string }>(`/api/projects/${activeProjectId}/client-brief`, {
        method: 'POST',
        body: JSON.stringify({ account_id: activeAccount.id, redact: briefRedact, selected_version: 'v1' }),
      });
      setBriefMarkdown(res.content_markdown);
      toast(briefRedact ? '已生成脱敏客户一页选题简报' : '已生成内部核对简报', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '生成客户简报失败', 'error');
    }
  };

  const handleCsvImport = async (dryRun: boolean) => {
    if (!activeProjectId || !activeAccount) return;
    try {
      const res = await apiFetch<{ total_rows: number; duplicates_detected: number; imported_count: number; created_ids: string[] }>(
        `/api/projects/${activeProjectId}/accounts/${activeAccount.id}/import-csv`,
        {
          method: 'POST',
          body: JSON.stringify({
            csv_text: csvText,
            column_map: { title: '标题', platform: '平台' },
            dry_run: dryRun,
          }),
        }
      );
      setCsvPreview(res);
      toast(dryRun ? `预览完成：共 ${res.total_rows} 行，重复 ${res.duplicates_detected} 行` : `已导入 ${res.imported_count} 条历史记录`, 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : 'CSV 导入失败', 'error');
    }
  };

  const handleUndoCsv = async () => {
    if (!activeProjectId || !activeAccount || !csvPreview?.created_ids?.length) return;
    try {
      await apiFetch(`/api/projects/${activeProjectId}/accounts/${activeAccount.id}/import-csv/undo`, {
        method: 'POST',
        body: JSON.stringify({ publish_ids: csvPreview.created_ids }),
      });
      setCsvPreview(null);
      toast('已撤销本次 CSV 导入', 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : '撤销导入失败', 'error');
    }
  };

  const radarData = [
    { dim: '共鸣', value: sliders.style_empathy },
    { dim: '犀利', value: sliders.style_sharpness },
    { dim: '荒诞', value: sliders.style_absurdity },
    { dim: '思辨', value: sliders.style_reflection },
    { dim: '实操', value: sliders.style_practicality },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold">客户项目、博主档案、五维风格与起号排期</h1>
        <p className="text-xs text-muted-foreground">
          支持单机隔离管理多个客户项目；首次 5 问快速冷启动；修改档案绝不篡改已发布历史快照。
        </p>
      </div>

      {/* Section 1: Multi-client Project Management */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 ks-card p-4 space-y-3 text-xs">
          <h2 className="text-sm font-semibold">新建独立客户项目 / 克隆空白模板</h2>
          <form onSubmit={handleCreateProject} className="space-y-2">
            <input value={newProjName} onChange={(e) => setNewProjName(e.target.value)} placeholder="项目名称（如：客户A · 职场起号）" className="ks-input text-xs" required />
            <input value={newProjClient} onChange={(e) => setNewProjClient(e.target.value)} placeholder="客户备注（导出简报时默认脱敏）" className="ks-input text-xs" />
            <button type="submit" className="ks-btn-primary w-full text-xs">
              <Plus className="w-3.5 h-3.5" /> 创建隔离项目
            </button>
          </form>

          <div className="border-t pt-3 space-y-2">
            <div className="font-medium">从当前项目「{activeProject?.name}」克隆空白模板</div>
            <div className="flex gap-2">
              <input value={cloneName} onChange={(e) => setCloneName(e.target.value)} placeholder="新客户项目名" className="ks-input text-xs" />
              <button type="button" onClick={handleCloneBlank} className="ks-btn-secondary text-xs shrink-0">
                <Copy className="w-3.5 h-3.5" /> 克隆空白
              </button>
            </div>
            <p className="text-[11px] text-muted-foreground">默认自动剥离原客户的姓名、故事、素材库、历史发布与缓存。</p>
          </div>
        </div>

        <div className="lg:col-span-7 ks-card p-4 space-y-2.5 text-xs">
          <h2 className="text-sm font-semibold">项目列表 ({projects.length})</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {projects.map((p) => (
              <div
                key={p.id}
                onClick={() => setActiveProjectId(p.id)}
                className={`rounded-md border p-3 cursor-pointer transition-colors ${
                  p.id === activeProjectId ? 'border-primary bg-primary/5' : 'hover:bg-accent/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm truncate">{p.name}</span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {p.is_demo ? (
                      <span className="ks-badge bg-indigo-100 text-indigo-800 shrink-0">演示隔离</span>
                    ) : (
                      <button
                        type="button"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          void handleArchiveProject(p.id, p.name);
                        }}
                        className="ks-btn-ghost py-0.5 px-1.5 text-[11px] text-muted-foreground hover:text-rose-600"
                        title="归档该项目"
                      >
                        <Archive className="w-3 h-3" /> 归档
                      </button>
                    )}
                  </div>
                </div>
                <p className="text-muted-foreground mt-1 line-clamp-2">{p.description || '独立客户工作区'}</p>
                <div className="text-[11px] text-muted-foreground mt-1.5">账号数：{p.account_count ?? 0}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Section 2: Onboarding 5 Questions + Account Creation */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <form onSubmit={handleCreateAccount} className="lg:col-span-6 ks-card p-4 space-y-3 text-xs">
          <h2 className="text-sm font-semibold flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-primary" /> 首次进入 5 问 · 新建博主账号
          </h2>
          <div className="grid grid-cols-2 gap-2">
            <input value={accName} onChange={(e) => setAccName(e.target.value)} placeholder="博主/账号名（必填）" className="ks-input text-xs" required />
            <select value={accPlatform} onChange={(e) => setAccPlatform(e.target.value)} className="ks-input text-xs">
              <option value="抖音">抖音</option>
              <option value="小红书">小红书</option>
              <option value="B站">B站</option>
              <option value="视频号">视频号</option>
            </select>
          </div>

          <div className="rounded bg-secondary/40 p-2.5 space-y-1.5">
            <div className="font-medium">还没有清晰定位？从「最近三次别人来找你帮什么忙」反推：</div>
            <div className="flex gap-2">
              <input value={helpText} onChange={(e) => setHelpText(e.target.value)} placeholder="用逗号分隔，例如：帮算offer通勤, 帮改去重表格, 帮看简历" className="ks-input text-xs" />
              <button type="button" onClick={handleInferAudience} className="ks-btn-secondary text-xs shrink-0">
                <Wand2 className="w-3.5 h-3.5" /> 反推受众
              </button>
            </div>
          </div>

          <input value={accAudience} onChange={(e) => setAccAudience(e.target.value)} placeholder="1. 想让谁关注你（可跳过或由上方反推）" className="ks-input text-xs" />
          <input value={accPromise} onChange={(e) => setAccPromise(e.target.value)} placeholder="2. 你能持续给他们什么具体交付" className="ks-input text-xs" />
          <input value={accResources} onChange={(e) => setAccResources(e.target.value)} placeholder="3. 你手上有什么（经历/表格/工具/物件）" className="ks-input text-xs" />

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="text-[11px] text-muted-foreground">4. 今天可投入(分)</label>
              <input type="number" value={accMinutes} onChange={(e) => setAccMinutes(Number(e.target.value) || 30)} className="ks-input text-xs" />
            </div>
            <div>
              <label className="text-[11px] text-muted-foreground">5. 这条最想拿到什么</label>
              <select value={accGoal} onChange={(e) => setAccGoal(e.target.value)} className="ks-input text-xs">
                {Object.entries(GOAL_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[11px] text-muted-foreground">出镜与隐私限制</label>
              <select value={accCamera} onChange={(e) => setAccCamera(e.target.value)} className="ks-input text-xs">
                <option value="可出镜">可出镜</option>
                <option value="仅手部与录屏">仅手部与录屏</option>
                <option value="纯录屏不出镜">纯录屏不出镜</option>
                <option value="纯图文不出镜">纯图文不出镜</option>
              </select>
            </div>
          </div>
          <button type="submit" className="ks-btn-primary w-full text-xs">创建博主账号（零作品即可开始）</button>
        </form>

        {/* 5D Style Radar + Real-time Preview */}
        <div className="lg:col-span-6 ks-card p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">五维表达风格滑块与实时改写预览</h2>
            {activeAccount && (
              <button type="button" onClick={handleSaveSliders} className="ks-btn-primary text-xs">
                保存到当前账号
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
            <div className="space-y-2">
              {[
                { key: 'style_empathy', label: '共鸣' },
                { key: 'style_sharpness', label: '犀利' },
                { key: 'style_absurdity', label: '荒诞' },
                { key: 'style_reflection', label: '思辨' },
                { key: 'style_practicality', label: '实操' },
              ].map((s) => (
                <div key={s.key} className="space-y-0.5">
                  <div className="flex justify-between">
                    <span>{s.label}</span>
                    <span className="font-mono font-semibold">{sliders[s.key as keyof typeof sliders]}</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={sliders[s.key as keyof typeof sliders]}
                    onChange={(e) => setSliders((prev) => ({ ...prev, [s.key]: Number(e.target.value) }))}
                    className="w-full accent-indigo-600"
                  />
                </div>
              ))}
            </div>
            <div className="h-48 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={radarData}>
                  <PolarGrid />
                  <PolarAngleAxis dataKey="dim" tick={{ fontSize: 11 }} />
                  <PolarRadiusAxis domain={[0, 100]} tick={false} />
                  <Radar dataKey="value" stroke="#6366f1" fill="#6366f1" fillOpacity={0.35} />
                </RadarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded bg-secondary/50 p-3 space-y-1.5">
            <input
              value={sampleSentence}
              onChange={(e) => setSampleSentence(e.target.value)}
              className="ks-input text-xs"
              aria-label="测试原句"
            />
            <div className="font-medium text-foreground">实时改写效果：</div>
            <p className="text-primary leading-relaxed">{stylePreview?.rewritten || '计算中...'}</p>
            <div className="text-[11px] text-muted-foreground">
              触发规则：{(stylePreview?.active_effects || []).join('；')}
            </div>
          </div>
        </div>
      </section>

      {/* Section 2.5: Long-Term Persona Profile Editor + Liked/Disliked Draft Style Extraction */}
      {activeAccount && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form onSubmit={handleSaveLongTermProfile} className="lg:col-span-7 ks-card p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold flex items-center gap-1.5">
                <UserCog className="w-4 h-4 text-primary" /> 当前账号长期档案完整编辑 · {activeAccount.name}
              </h2>
              <button type="submit" className="ks-btn-primary text-xs">
                <Save className="w-3.5 h-3.5" /> 保存长期档案
              </button>
            </div>
            {activeAccount.pending_assumptions && activeAccount.pending_assumptions.length > 0 && (
              <div className="rounded bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-2 text-[11px] text-amber-900 dark:text-amber-200">
                待确认假设：{activeAccount.pending_assumptions.join('；')}
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-[11px] text-muted-foreground">创作者背景与真实经历</label>
                <textarea rows={2} value={profBackground} onChange={(e) => setProfBackground(e.target.value)} placeholder="你的职业/实操背景、真实可拍底色" className="ks-input text-xs" />
              </div>
              <div>
                <label className="text-[11px] text-muted-foreground">目标受众具体处境</label>
                <textarea rows={2} value={profAudienceSit} onChange={(e) => setProfAudienceSit(e.target.value)} placeholder="如：手握两个 offer，明天中午前要给 HR 回复" className="ks-input text-xs" />
              </div>
              <div>
                <label className="text-[11px] text-muted-foreground">专业边界（哪些绝不胡说）</label>
                <input value={profExpertise} onChange={(e) => setProfExpertise(e.target.value)} placeholder="如：只算现金与时间，不提供法律或医疗诊断" className="ks-input text-xs" />
              </div>
              <div>
                <label className="text-[11px] text-muted-foreground">变现路径</label>
                <input value={profMonetization} onChange={(e) => setProfMonetization(e.target.value)} placeholder="如：工具会员 / 1v1 咨询 / 模板包" className="ks-input text-xs" />
              </div>
              <div>
                <label className="text-[11px] text-muted-foreground">想吸引的人</label>
                <input value={profAttract} onChange={(e) => setProfAttract(e.target.value)} placeholder="如：重视算账和实证的一线职场人" className="ks-input text-xs" />
              </div>
              <div>
                <label className="text-[11px] text-muted-foreground">不想吸引的人</label>
                <input value={profAvoid} onChange={(e) => setProfAvoid(e.target.value)} placeholder="如：只想听情绪宣泄或一夜暴富的人群" className="ks-input text-xs" />
              </div>
              <div>
                <label className="text-[11px] text-muted-foreground">服务对象定位</label>
                <input value={profTargetAud} onChange={(e) => setProfTargetAud(e.target.value)} className="ks-input text-xs" />
              </div>
              <div>
                <label className="text-[11px] text-muted-foreground">持续交付承诺</label>
                <input value={profPromise} onChange={(e) => setProfPromise(e.target.value)} className="ks-input text-xs" />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="text-[11px] text-muted-foreground">每周产能（条/周）</label>
                <input type="number" min={1} max={21} value={profWeeklyCap} onChange={(e) => setProfWeeklyCap(Number(e.target.value) || 3)} className="ks-input text-xs" />
              </div>
              <div>
                <label className="text-[11px] text-muted-foreground">出镜与隐私限制</label>
                <select value={profCamera} onChange={(e) => setProfCamera(e.target.value)} className="ks-input text-xs">
                  <option value="可出镜">可出镜</option>
                  <option value="仅手部与录屏">仅手部与录屏</option>
                  <option value="纯录屏不出镜">纯录屏不出镜</option>
                  <option value="纯图文不出镜">纯图文不出镜</option>
                </select>
              </div>
              <div>
                <label className="text-[11px] text-muted-foreground">设备与预算</label>
                <input value={profEquipment} onChange={(e) => setProfEquipment(e.target.value)} placeholder="如：手机+白纸粗笔，零外包" className="ks-input text-xs" />
              </div>
            </div>
          </form>

          <div className="lg:col-span-5 ks-card p-4 space-y-3 text-xs">
            <h2 className="text-sm font-semibold">导入满意与不满意原稿 · 风格提取与确认</h2>
            <div className="space-y-1">
              <label className="text-[11px] text-muted-foreground">满意的原稿片段（每行一句，提取句长与常用动作）</label>
              <textarea
                rows={3}
                value={likedDraftsText}
                onChange={(e) => setLikedDraftsText(e.target.value)}
                placeholder={'两千块买你55小时，卖吗？\n先画两条时间条，别听空话。'}
                className="ks-input text-xs"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] text-muted-foreground">不满意的原稿/反例（每行一句，避免跑偏）</label>
              <textarea
                rows={2}
                value={dislikedDraftsText}
                onChange={(e) => setDislikedDraftsText(e.target.value)}
                placeholder={'家人们谁懂啊，在这个快节奏的时代要赋能自己。'}
                className="ks-input text-xs"
              />
            </div>
            <button type="button" onClick={handleExtractDraftStyle} className="ks-btn-secondary w-full text-xs">
              保存原稿并提取表达特征
            </button>

            {activeAccount.extracted_style && Object.keys(activeAccount.extracted_style).length > 0 && (
              <div className="rounded border bg-secondary/40 p-3 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">提取结果</span>
                  <span className={`ks-badge ${activeAccount.extracted_style.confirmed ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200' : 'bg-amber-100 text-amber-800'}`}>
                    {activeAccount.extracted_style.confirmed ? '已确认生效' : '待创作者确认'}
                  </span>
                </div>
                <div>平均句长：{activeAccount.extracted_style.avg_sentence_chars ?? '-'} 字 · 节奏：{activeAccount.extracted_style.preferred_rhythm || '-'}</div>
                {activeAccount.extracted_style.liked_patterns?.length ? (
                  <div className="text-muted-foreground">偏好样例：{activeAccount.extracted_style.liked_patterns.join(' ｜ ')}</div>
                ) : null}
                {activeAccount.extracted_style.disliked_anti_examples?.length ? (
                  <div className="text-rose-700 dark:text-rose-300">禁区反例：{activeAccount.extracted_style.disliked_anti_examples.join(' ｜ ')}</div>
                ) : null}
                {!activeAccount.extracted_style.confirmed && (
                  <button type="button" onClick={handleConfirmExtractedStyle} className="ks-btn-primary w-full text-xs mt-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> 确认采用此风格特征
                  </button>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Section 3: Series Columns + 6-Episode Schedule + Client Brief + CSV Import */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 ks-card p-4 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold flex items-center gap-1.5">
              <Calendar className="w-4 h-4 text-primary" /> 起号实验 · 两条栏目假设与 6 条排期
            </h2>
            <button type="button" onClick={handleGenerateColumns} disabled={!activeAccount} className="ks-btn-primary text-xs">
              生成栏目假设与 6 条排期
            </button>
          </div>
          {columns.length === 0 ? (
            <p className="text-muted-foreground">点击右上角按钮，基于创作者真实素材生成 2 条栏目假设与按周产能排布的 6 条实验排期（不强迫日更）。</p>
          ) : (
            <div className="space-y-3">
              {columns.slice(0, 2).map((col) => (
                <div key={col.id} className="rounded border p-3 space-y-1.5">
                  <div className="font-semibold text-sm">{col.name}（单期约 {col.repeat_cost_minutes} 分钟）</div>
                  <p><strong>服务对象：</strong>{col.audience_desc}</p>
                  <p><strong>每期承诺：</strong>{col.episode_promise}</p>
                  <p><strong>独有证据：</strong>{col.unique_evidence}</p>
                  {col.schedule.length > 0 && (
                    <div className="pt-2 space-y-1">
                      <div className="font-medium">首轮 6 条排期（成对可比 + 复验）：</div>
                      {col.schedule.map((ep) => (
                        <div key={ep.episode} className="flex justify-between bg-secondary/40 rounded px-2 py-1">
                          <span>第{ep.episode}期（W{ep.week} · {ep.pair}）{ep.topic}</span>
                          <span className="text-muted-foreground">{ep.variable}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 space-y-4">
          {/* Client Brief Export */}
          <div className="ks-card p-4 space-y-2.5 text-xs">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-primary" /> 客户一页选题简报
              </h2>
              <label className="flex items-center gap-1">
                <input type="checkbox" checked={briefRedact} onChange={(e) => setBriefRedact(e.target.checked)} />
                导出前脱敏
              </label>
            </div>
            <button type="button" onClick={handleGenerateClientBrief} disabled={!activeAccount} className="ks-btn-secondary w-full text-xs">
              生成预览简报
            </button>
            {briefMarkdown && (
              <pre className="whitespace-pre-wrap rounded bg-muted p-2.5 text-[11px] max-h-52 overflow-y-auto">
                {briefMarkdown}
              </pre>
            )}
          </div>

          {/* Historical Works CSV Import */}
          <div className="ks-card p-4 space-y-2.5 text-xs">
            <h2 className="text-sm font-semibold flex items-center gap-1.5">
              <Upload className="w-4 h-4 text-primary" /> 已运营账号历史作品 CSV 导入
            </h2>
            <textarea rows={3} value={csvText} onChange={(e) => setCsvText(e.target.value)} className="ks-input font-mono text-[11px]" />
            <div className="flex gap-2">
              <button type="button" onClick={() => handleCsvImport(true)} disabled={!activeAccount} className="ks-btn-secondary flex-1 text-xs">
                预览与查重
              </button>
              <button type="button" onClick={() => handleCsvImport(false)} disabled={!activeAccount} className="ks-btn-primary flex-1 text-xs">
                确认导入
              </button>
              {csvPreview?.created_ids?.length ? (
                <button type="button" onClick={handleUndoCsv} className="ks-btn-ghost text-xs text-rose-600">
                  撤销
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      {/* Current Project Accounts List */}
      <section className="ks-card p-4 space-y-2 text-xs">
        <h2 className="text-sm font-semibold">当前项目下全部账号 ({accounts.length})</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {accounts.map((a) => (
            <div key={a.id} className="rounded border p-3 space-y-1">
              <div className="font-semibold text-sm">{a.name}（{a.platform}）</div>
              <div className="text-muted-foreground">目标：{GOAL_LABELS[a.primary_goal] || a.primary_goal} · 工时 {a.today_time_minutes} 分钟</div>
              <div className="text-muted-foreground">隐私限制：{a.camera_privacy_limits}</div>
              <div className="text-muted-foreground line-clamp-2">受众：{a.target_audience || '待填写'}</div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

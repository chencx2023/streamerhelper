'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  Edit3,
  Film,
  FolderTree,
  LayoutGrid,
  List,
  Lock,
  Plus,
  Search,
  ShieldOff,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { useWorkspace } from '@/components/WorkspaceContext';
import { apiFetch } from '@/lib/api';

interface KernelItem {
  id: string;
  name: string;
  category: string;
  parent_category: string;
  life_insight: string;
  psych_mechanism: string;
  counterexample: string;
  scenarios: string[];
  timeline?: Array<{ date: string; note: string }>;
  annotations: string;
  usage_count: number;
}

interface AssetItem {
  id: string;
  asset_type: string;
  title: string;
  content: string;
  source_ref: string;
  visibility: 'private_only' | 'reasoning_only' | 'public_quotable';
  revoked: boolean;
  reusable_prep: boolean;
  reuse_minutes_saved: number;
  tags: string[];
}

interface FormatItem {
  id: string;
  name: string;
  is_builtin: boolean;
  suitable_topics: string;
  fixed_opening: string;
  visual_rules: string;
  payoff_timing: string;
  default_cost_minutes: number;
  minimal_shoot_method: string;
  observed_vs_hypothesized: string;
}

const VISIBILITY_MAP: Record<string, { label: string; cls: string }> = {
  public_quotable: { label: '可公开引用', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200' },
  reasoning_only: { label: '仅用于推理', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200' },
  private_only: { label: '仅本人可见', cls: 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200' },
};

export default function VaultPage() {
  const { activeProjectId, activeAccountId, toast } = useWorkspace();

  const [tab, setTab] = useState<'assets' | 'kernels' | 'formats' | 'reuse'>('assets');
  const [assets, setAssets] = useState<AssetItem[]>([]);
  const [kernels, setKernels] = useState<KernelItem[]>([]);
  const [formats, setFormats] = useState<FormatItem[]>([]);
  const [reuseRecords, setReuseRecords] = useState<Array<{ asset_id: string; title: string; revoked: boolean; visibility: string; reference_count: number; references: Array<{ draft_id: string; title: string; needs_review: boolean }> }>>([]);

  // Chinese FTS5 search
  const [searchQuery, setSearchQuery] = useState('');
  const [includeSynonyms, setIncludeSynonyms] = useState(true);
  const [searchResults, setSearchResults] = useState<Array<{ entity_type: string; entity_id: string; title: string; snippet: string; match_kind: string }> | null>(null);

  // New Asset Form
  const [assetTitle, setAssetTitle] = useState('');
  const [assetContent, setAssetContent] = useState('');
  const [assetType, setAssetType] = useState('story');
  const [assetVis, setAssetVis] = useState<'public_quotable' | 'reasoning_only' | 'private_only'>('public_quotable');
  const [assetPrep, setAssetPrep] = useState(false);
  const [assetSaveMins, setAssetSaveMins] = useState(0);

  // View mode & tree category filter
  const [viewMode, setViewMode] = useState<'card' | 'list'>('card');
  const [treeCategory, setTreeCategory] = useState<string>('全部');
  const [assetTypeFilter, setAssetTypeFilter] = useState<string>('全部');

  // Inline Kernel Annotation/Edit state
  const [editingKernelId, setEditingKernelId] = useState<string | null>(null);
  const [editKernelAnnotation, setEditKernelAnnotation] = useState('');
  const [editKernelInsight, setEditKernelInsight] = useState('');
  const [editKernelCounter, setEditKernelCounter] = useState('');
  const [editKernelTimelineNote, setEditKernelTimelineNote] = useState('');

  // New Custom Format Form
  const [showNewFormat, setShowNewFormat] = useState(false);
  const [fmtName, setFmtName] = useState('');
  const [fmtTopics, setFmtTopics] = useState('');
  const [fmtOpening, setFmtOpening] = useState('');
  const [fmtVisual, setFmtVisual] = useState('');
  const [fmtPayoff, setFmtPayoff] = useState('第20-35秒');
  const [fmtCost, setFmtCost] = useState(35);
  const [fmtMinimal, setFmtMinimal] = useState('');
  const [fmtCamera, setFmtCamera] = useState(false);

  // New Kernel Form
  const [kernelName, setKernelName] = useState('');
  const [kernelCat, setKernelCat] = useState('实用任务');
  const [kernelInsight, setKernelInsight] = useState('');
  const [kernelCounter, setKernelCounter] = useState('');
  const [kernelScenariosText, setKernelScenariosText] = useState('');

  // Clear project-scoped search results & edit state on project switch (strict isolation)
  useEffect(() => {
    setSearchQuery('');
    setSearchResults(null);
    setEditingKernelId(null);
    setEditKernelTimelineNote('');
  }, [activeProjectId]);

  const loadVault = useCallback(async () => {
    if (!activeProjectId) return;
    try {
      const [a, k, f, r] = await Promise.all([
        apiFetch<AssetItem[]>(`/api/projects/${activeProjectId}/assets`),
        apiFetch<KernelItem[]>(`/api/projects/${activeProjectId}/vault/kernels`),
        apiFetch<FormatItem[]>(`/api/projects/${activeProjectId}/vault/formats`),
        apiFetch<typeof reuseRecords>(`/api/projects/${activeProjectId}/vault/asset-reuse`),
      ]);
      setAssets(a);
      setKernels(k);
      setFormats(f);
      setReuseRecords(r);
    } catch (e) {
      toast(e instanceof Error ? e.message : '加载资产库失败', 'error');
    }
  }, [activeProjectId, toast]);

  useEffect(() => {
    void loadVault();
  }, [loadVault]);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId) return;
    if (!searchQuery.trim()) {
      setSearchResults(null);
      return;
    }
    try {
      const res = await apiFetch<{ results: NonNullable<typeof searchResults> }>(
        `/api/projects/${activeProjectId}/search?q=${encodeURIComponent(searchQuery)}&include_synonyms=${includeSynonyms}`
      );
      setSearchResults(res.results);
    } catch (err) {
      toast(err instanceof Error ? err.message : '检索失败', 'error');
    }
  };

  const handleCreateAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || !assetTitle.trim() || !assetContent.trim()) return;
    try {
      await apiFetch(`/api/projects/${activeProjectId}/assets`, {
        method: 'POST',
        body: JSON.stringify({
          account_id: activeAccountId || null,
          asset_type: assetType,
          title: assetTitle,
          content: assetContent,
          visibility: assetVis,
          reusable_prep: assetPrep,
          reuse_minutes_saved: assetPrep ? assetSaveMins : 0,
        }),
      });
      setAssetTitle('');
      setAssetContent('');
      toast('个人素材已入库并同步更新中文 FTS5 索引', 'success');
      void loadVault();
    } catch (err) {
      toast(err instanceof Error ? err.message : '创建失败', 'error');
    }
  };

  const handleRevokeAsset = async (a: AssetItem) => {
    if (!activeProjectId) return;
    try {
      const res = await apiFetch<{ flagged_unpublished_draft_ids: string[] }>(
        `/api/projects/${activeProjectId}/assets/${a.id}`,
        { method: 'PATCH', body: JSON.stringify({ revoked: !a.revoked }) }
      );
      if (!a.revoked && res.flagged_unpublished_draft_ids?.length) {
        toast(`已撤回权限，并自动标记 ${res.flagged_unpublished_draft_ids.length} 份未发布草稿待复核`, 'info');
      } else {
        toast(a.revoked ? '已恢复素材授权' : '已撤回素材引用权限', 'success');
      }
      void loadVault();
    } catch (err) {
      toast(err instanceof Error ? err.message : '操作失败', 'error');
    }
  };

  const handleDeleteAsset = async (id: string) => {
    if (!activeProjectId) return;
    try {
      await apiFetch(`/api/projects/${activeProjectId}/assets/${id}`, { method: 'DELETE' });
      toast('已删除素材并清理检索索引', 'info');
      void loadVault();
    } catch (err) {
      toast(err instanceof Error ? err.message : '删除素材失败', 'error');
    }
  };

  const handleCreateKernel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || !kernelName.trim() || !kernelInsight.trim()) return;
    const parsedScenarios = kernelScenariosText
      .split(/[,，\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      await apiFetch(`/api/projects/${activeProjectId}/vault/kernels`, {
        method: 'POST',
        body: JSON.stringify({
          name: kernelName,
          category: kernelCat,
          life_insight: kernelInsight,
          counterexample: kernelCounter,
          scenarios: parsedScenarios,
        }),
      });
      setKernelName('');
      setKernelInsight('');
      setKernelCounter('');
      setKernelScenariosText('');
      toast('母题已入库', 'success');
      void loadVault();
    } catch (err) {
      toast(err instanceof Error ? err.message : '新建母题失败', 'error');
    }
  };

  const handleSaveKernelEdit = async (kernelId: string) => {
    if (!activeProjectId) return;
    try {
      await apiFetch(`/api/projects/${activeProjectId}/vault/kernels/${kernelId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          annotations: editKernelAnnotation,
          life_insight: editKernelInsight,
          counterexample: editKernelCounter,
          timeline_note: editKernelTimelineNote.trim() || undefined,
        }),
      });
      setEditingKernelId(null);
      setEditKernelTimelineNote('');
      toast('已保存母题批注并追加时间线记录', 'success');
      void loadVault();
    } catch (err) {
      toast(err instanceof Error ? err.message : '更新母题失败', 'error');
    }
  };

  const handleCreateFormat = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || !fmtName.trim()) return;
    try {
      await apiFetch(`/api/projects/${activeProjectId}/vault/formats`, {
        method: 'POST',
        body: JSON.stringify({
          name: fmtName,
          suitable_topics: fmtTopics,
          fixed_opening: fmtOpening,
          visual_rules: fmtVisual,
          payoff_timing: fmtPayoff,
          default_cost_minutes: fmtCost,
          minimal_shoot_method: fmtMinimal,
          requires_camera: fmtCamera,
        }),
      });
      setFmtName('');
      setFmtTopics('');
      setFmtOpening('');
      setFmtVisual('');
      setFmtMinimal('');
      setShowNewFormat(false);
      toast('已新建自定义表达形式/栏目模板', 'success');
      void loadVault();
    } catch (err) {
      toast(err instanceof Error ? err.message : '新建表达形式失败', 'error');
    }
  };

  const filteredAssets = assetTypeFilter === '全部' ? assets : assets.filter((a) => a.asset_type === assetTypeFilter);
  const filteredKernels = treeCategory === '全部' ? kernels : kernels.filter((k) => k.category === treeCategory);
  const kernelTreeNodes = ['全部', '实用任务', '情绪母题', '娱乐体验', '暂不归类'];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold">母题、表达形式与个人素材库</h1>
          <p className="text-xs text-muted-foreground">
            当前项目独立检索；严格区分「仅本人 / 仅用于推理 / 可公开引用」，撤回权限自动标红关联未发布稿。
          </p>
        </div>

        {/* Project-scoped Chinese FTS5 Search */}
        <form onSubmit={handleSearch} className="flex items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-72">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-muted-foreground" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="中文/英文/单字全文检索（如 通勤 / Excel）"
              className="ks-input pl-8 text-xs"
            />
          </div>
          <label className="flex items-center gap-1 text-xs shrink-0">
            <input type="checkbox" checked={includeSynonyms} onChange={(e) => setIncludeSynonyms(e.target.checked)} />
            同义词
          </label>
          <button type="submit" className="ks-btn-primary text-xs shrink-0">
            检索
          </button>
        </form>
      </div>

      {/* Search Results Box */}
      {searchResults !== null && (
        <div className="ks-card p-3 space-y-2 border-primary/40">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold">
              「{searchQuery}」在本项目命中 {searchResults.length} 条记录
            </span>
            <button type="button" onClick={() => setSearchResults(null)} className="text-muted-foreground hover:underline">
              清除搜索结果
            </button>
          </div>
          {searchResults.length === 0 ? (
            <p className="text-xs text-muted-foreground">未命中任何记录（已严格隔离其他客户项目数据）。</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {searchResults.map((r) => (
                <div key={`${r.entity_type}_${r.entity_id}`} className="rounded bg-secondary/50 p-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium">{r.title}</span>
                    <span className="ks-badge bg-card border">{r.entity_type} · {r.match_kind}</span>
                  </div>
                  <p className="text-muted-foreground mt-1 line-clamp-2">{r.snippet}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tabs + Card/List View Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'assets', label: `个人素材库 (${assets.length})`, icon: Lock },
            { id: 'kernels', label: `L3 长期母题 (${kernels.length})`, icon: Sparkles },
            { id: 'formats', label: `表达形式与栏目库 (${formats.length})`, icon: Film },
            { id: 'reuse', label: '引用与撤回追踪', icon: BookOpen },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as typeof tab)}
                className={`ks-btn text-xs ${tab === t.id ? 'bg-primary text-primary-foreground' : 'bg-secondary text-secondary-foreground'}`}
              >
                <Icon className="w-3.5 h-3.5" /> {t.label}
              </button>
            );
          })}
        </div>

        {(tab === 'assets' || tab === 'kernels') && (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setViewMode('card')}
              className={`ks-btn py-1 px-2 text-xs ${viewMode === 'card' ? 'bg-primary text-primary-foreground' : 'bg-secondary'}`}
              aria-label="卡片视图"
            >
              <LayoutGrid className="w-3.5 h-3.5" /> 卡片
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`ks-btn py-1 px-2 text-xs ${viewMode === 'list' ? 'bg-primary text-primary-foreground' : 'bg-secondary'}`}
              aria-label="列表视图"
            >
              <List className="w-3.5 h-3.5" /> 列表
            </button>
          </div>
        )}
      </div>

      {/* Tab: Personal Assets */}
      {tab === 'assets' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <form onSubmit={handleCreateAsset} className="lg:col-span-4 ks-card p-4 space-y-2.5 h-fit text-xs">
            <h2 className="text-sm font-semibold flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-primary" /> 新增个人素材（带权限分级）
            </h2>
            <input value={assetTitle} onChange={(e) => setAssetTitle(e.target.value)} placeholder="素材标题（如：两个 offer 实测计算器）" className="ks-input text-xs" required />
            <textarea rows={3} value={assetContent} onChange={(e) => setAssetContent(e.target.value)} placeholder="记录事实细节、数据口径、故事或物件说明..." className="ks-input text-xs" required />
            <div className="grid grid-cols-2 gap-2">
              <select value={assetType} onChange={(e) => setAssetType(e.target.value)} className="ks-input text-xs">
                <option value="story">真实经历/故事</option>
                <option value="artifact">成品工具/计算器</option>
                <option value="table">脱敏表格/算例</option>
                <option value="prepped_recording">提前录制的复用底材</option>
                <option value="failure">踩坑/失败复盘</option>
                <option value="skill">技能/专业方法</option>
                <option value="audience_quote">观众原话</option>
                <option value="screenshot">过程截图</option>
              </select>
              <select value={assetVis} onChange={(e) => setAssetVis(e.target.value as typeof assetVis)} className="ks-input text-xs">
                <option value="public_quotable">可公开引用</option>
                <option value="reasoning_only">仅用于推理（禁公开引用）</option>
                <option value="private_only">仅本人（禁发外部模型）</option>
              </select>
            </div>
            <label className="flex items-center gap-1.5">
              <input type="checkbox" checked={assetPrep} onChange={(e) => setAssetPrep(e.target.checked)} />
              提前准备的可复用实测底材
            </label>
            {assetPrep && (
              <input
                type="number"
                value={assetSaveMins}
                onChange={(e) => setAssetSaveMins(Number(e.target.value) || 0)}
                placeholder="复用可节省工时（分钟）"
                className="ks-input text-xs"
              />
            )}
            <button type="submit" className="ks-btn-primary w-full text-xs">保存素材</button>
          </form>

          <div className="lg:col-span-8 space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-muted-foreground flex items-center gap-1">
                <FolderTree className="w-3.5 h-3.5" /> 类型树：
              </span>
              {['全部', 'story', 'artifact', 'table', 'prepped_recording', 'failure', 'skill', 'audience_quote', 'screenshot'].map((tp) => (
                <button
                  key={tp}
                  type="button"
                  onClick={() => setAssetTypeFilter(tp)}
                  className={`px-2 py-0.5 rounded-full border text-[11px] ${
                    assetTypeFilter === tp ? 'bg-primary text-primary-foreground border-primary' : 'bg-card hover:bg-accent'
                  }`}
                >
                  {tp}
                </button>
              ))}
            </div>

            {filteredAssets.length === 0 ? (
              <div className="ks-card p-8 text-center text-xs text-muted-foreground">
                暂无个人素材。哪怕还没有历史视频，记下 1 次真实经历、1 份脱敏表格或 1 件可拍物件，就能立刻获得定制选题。
              </div>
            ) : viewMode === 'list' ? (
              <div className="ks-card overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="border-b bg-muted/40">
                    <tr>
                      <th className="p-2">标题</th>
                      <th className="p-2">类型</th>
                      <th className="p-2">权限</th>
                      <th className="p-2">来源</th>
                      <th className="p-2">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {filteredAssets.map((a) => {
                      const vm = VISIBILITY_MAP[a.visibility] || VISIBILITY_MAP.public_quotable;
                      return (
                        <tr key={a.id} className={a.revoked ? 'opacity-65' : ''}>
                          <td className="p-2 font-medium">{a.title}</td>
                          <td className="p-2">{a.asset_type}</td>
                          <td className="p-2">
                            <span className={`ks-badge ${vm.cls}`}>{a.revoked ? '已撤回' : vm.label}</span>
                          </td>
                          <td className="p-2 text-muted-foreground">{a.source_ref}</td>
                          <td className="p-2 flex gap-1">
                            <button type="button" onClick={() => handleRevokeAsset(a)} className="ks-btn-secondary py-0.5 px-2 text-[11px]">
                              {a.revoked ? '恢复' : '撤回权限'}
                            </button>
                            <button type="button" onClick={() => handleDeleteAsset(a.id)} className="ks-btn-ghost p-1 text-rose-600" aria-label="删除素材">
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              filteredAssets.map((a) => {
                const vm = VISIBILITY_MAP[a.visibility] || VISIBILITY_MAP.public_quotable;
                return (
                  <div key={a.id} className={`ks-card p-3.5 space-y-1.5 text-xs ${a.revoked ? 'opacity-65 border-rose-300' : ''}`}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-sm">{a.title}</span>
                        <span className={`ks-badge ${vm.cls}`}>{vm.label}</span>
                        <span className="ks-badge bg-secondary">{a.asset_type}</span>
                        {a.reusable_prep && <span className="ks-badge bg-indigo-100 text-indigo-800">可复用省{a.reuse_minutes_saved}分</span>}
                        {a.revoked && <span className="ks-badge bg-rose-600 text-white">已撤回权限</span>}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button type="button" onClick={() => handleRevokeAsset(a)} className="ks-btn-secondary text-xs py-1 px-2">
                          <ShieldOff className="w-3 h-3" /> {a.revoked ? '恢复' : '撤回权限'}
                        </button>
                        <button type="button" onClick={() => handleDeleteAsset(a.id)} className="ks-btn-ghost p-1 text-rose-600" aria-label="删除素材">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="text-muted-foreground">{a.content}</p>
                    <div className="text-[11px] text-muted-foreground">编号：{a.id} · 来源：{a.source_ref}</div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Tab: Kernels with Tree Category Filter + Card/List + Annotations & Timeline */}
      {tab === 'kernels' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-4 space-y-3 h-fit">
            <div className="ks-card p-3.5 space-y-2 text-xs">
              <div className="font-semibold text-sm flex items-center gap-1.5">
                <FolderTree className="w-4 h-4 text-primary" /> 母题树形分类
              </div>
              <div className="space-y-1 pl-1">
                {kernelTreeNodes.map((cat) => {
                  const cnt = cat === '全部' ? kernels.length : kernels.filter((k) => k.category === cat).length;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setTreeCategory(cat)}
                      className={`w-full flex items-center justify-between rounded px-2.5 py-1.5 text-left transition-colors ${
                        treeCategory === cat ? 'bg-primary text-primary-foreground font-medium' : 'hover:bg-accent'
                      }`}
                    >
                      <span>{cat === '全部' ? '└ 全部母题' : `   ├ ${cat}`}</span>
                      <span className="font-mono text-[11px]">{cnt}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <form onSubmit={handleCreateKernel} className="ks-card p-4 space-y-2.5 text-xs">
              <h2 className="text-sm font-semibold">新建 L3 长期母题</h2>
              <input value={kernelName} onChange={(e) => setKernelName(e.target.value)} placeholder="母题名称" className="ks-input text-xs" required />
              <select value={kernelCat} onChange={(e) => setKernelCat(e.target.value)} className="ks-input text-xs">
                <option value="实用任务">实用任务</option>
                <option value="情绪母题">情绪母题</option>
                <option value="娱乐体验">娱乐体验</option>
                <option value="暂不归类">暂不归类</option>
              </select>
              <textarea rows={3} value={kernelInsight} onChange={(e) => setKernelInsight(e.target.value)} placeholder="一句生活化洞察..." className="ks-input text-xs" required />
              <input value={kernelCounter} onChange={(e) => setKernelCounter(e.target.value)} placeholder="一个明确反例" className="ks-input text-xs" />
              <input value={kernelScenariosText} onChange={(e) => setKernelScenariosText(e.target.value)} placeholder="延伸生活场景（逗号分隔，如 谈薪, 租房, 跳槽）" className="ks-input text-xs" />
              <button type="submit" className="ks-btn-primary w-full text-xs">保存母题</button>
            </form>
          </div>

          <div className={viewMode === 'list' ? 'lg:col-span-8 space-y-2' : 'lg:col-span-8 grid grid-cols-1 md:grid-cols-2 gap-3 h-fit'}>
            {filteredKernels.map((k) => (
              <div key={k.id} className="ks-card p-3.5 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm">{k.name}</span>
                  <div className="flex items-center gap-1.5">
                    <span className="ks-badge bg-secondary">{k.category}</span>
                    <button
                      type="button"
                      onClick={() => {
                        if (editingKernelId === k.id) {
                          setEditingKernelId(null);
                        } else {
                          setEditingKernelId(k.id);
                          setEditKernelAnnotation(k.annotations || '');
                          setEditKernelInsight(k.life_insight || '');
                          setEditKernelCounter(k.counterexample || '');
                          setEditKernelTimelineNote('');
                        }
                      }}
                      className="ks-btn-ghost py-0.5 px-1.5 text-[11px]"
                    >
                      <Edit3 className="w-3 h-3" /> 批注
                    </button>
                  </div>
                </div>
                <p className="text-foreground">{k.life_insight}</p>
                {k.counterexample && <p className="text-muted-foreground">反例：{k.counterexample}</p>}
                {k.annotations && (
                  <p className="rounded bg-amber-50/70 dark:bg-amber-950/30 px-2 py-1 text-amber-900 dark:text-amber-200">
                    用户批注：{k.annotations}
                  </p>
                )}
                <div className="text-[11px] text-muted-foreground">
                  三场景：{k.scenarios.join(' ｜ ')}
                </div>
                {k.timeline && k.timeline.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-1 border-t text-[10px] text-muted-foreground">
                    <span>时间线：</span>
                    {k.timeline.slice(-4).map((tl, idx) => (
                      <span key={idx} className="px-1.5 py-0.5 rounded bg-secondary/50">
                        {tl.date} {tl.note}
                      </span>
                    ))}
                  </div>
                )}

                {editingKernelId === k.id && (
                  <div className="border-t pt-2 space-y-2">
                    <textarea
                      rows={2}
                      value={editKernelInsight}
                      onChange={(e) => setEditKernelInsight(e.target.value)}
                      placeholder="生活化洞察"
                      className="ks-input text-xs"
                    />
                    <input
                      value={editKernelCounter}
                      onChange={(e) => setEditKernelCounter(e.target.value)}
                      placeholder="反例边界"
                      className="ks-input text-xs"
                    />
                    <textarea
                      rows={2}
                      value={editKernelAnnotation}
                      onChange={(e) => setEditKernelAnnotation(e.target.value)}
                      placeholder="补充个人批注、历史验证记录或切入角度..."
                      className="ks-input text-xs"
                    />
                    <input
                      value={editKernelTimelineNote}
                      onChange={(e) => setEditKernelTimelineNote(e.target.value)}
                      placeholder="本次时间线记录说明（如：秋招实测收藏率提升）"
                      className="ks-input text-xs"
                    />
                    <div className="flex justify-end gap-1.5">
                      <button type="button" onClick={() => setEditingKernelId(null)} className="ks-btn-ghost text-xs">
                        取消
                      </button>
                      <button type="button" onClick={() => handleSaveKernelEdit(k.id)} className="ks-btn-primary text-xs">
                        保存批注与时间线
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab: Formats + Create Custom Format */}
      {tab === 'formats' && (
        <div className="space-y-4">
          <div className="flex justify-between items-center">
            <span className="text-xs text-muted-foreground">内置 5 套经典栏目与表达形式，并支持自定义可复用栏目。</span>
            <button type="button" onClick={() => setShowNewFormat((v) => !v)} className="ks-btn-primary text-xs">
              <Plus className="w-3.5 h-3.5" /> {showNewFormat ? '收起表单' : '新建自定义栏目/形式'}
            </button>
          </div>

          {showNewFormat && (
            <form onSubmit={handleCreateFormat} className="ks-card p-4 space-y-2.5 text-xs">
              <h2 className="text-sm font-semibold">新建自定义表达形式 / 栏目模板</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input value={fmtName} onChange={(e) => setFmtName(e.target.value)} placeholder="栏目名称（如：三分钟避坑黑板报）" className="ks-input text-xs" required />
                <input value={fmtPayoff} onChange={(e) => setFmtPayoff(e.target.value)} placeholder="兑现时机（如：第20-30秒）" className="ks-input text-xs" />
                <input type="number" min={5} value={fmtCost} onChange={(e) => setFmtCost(Number(e.target.value) || 35)} placeholder="默认工时(分钟)" className="ks-input text-xs" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input value={fmtTopics} onChange={(e) => setFmtTopics(e.target.value)} placeholder="适用题材（如：决策对比、避坑清单）" className="ks-input text-xs" />
                <input value={fmtOpening} onChange={(e) => setFmtOpening(e.target.value)} placeholder="固定开场句式或画面" className="ks-input text-xs" />
                <input value={fmtVisual} onChange={(e) => setFmtVisual(e.target.value)} placeholder="视觉规则（如：白纸黑笔俯拍）" className="ks-input text-xs" />
                <input value={fmtMinimal} onChange={(e) => setFmtMinimal(e.target.value)} placeholder="最简拍法（如：手机支架+A4纸）" className="ks-input text-xs" />
              </div>
              <div className="flex items-center justify-between">
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={fmtCamera} onChange={(e) => setFmtCamera(e.target.checked)} />
                  需要真人出镜
                </label>
                <button type="submit" className="ks-btn-primary text-xs">保存自定义形式</button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {formats.map((f) => (
              <div key={f.id} className="ks-card p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-sm">{f.name}</span>
                  <div className="flex items-center gap-1">
                    {!f.is_builtin && <span className="ks-badge bg-indigo-100 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200">自定义</span>}
                    <span className="ks-badge bg-secondary">{f.default_cost_minutes} 分钟</span>
                  </div>
                </div>
                <p><strong>适用题材：</strong>{f.suitable_topics}</p>
                <p><strong>固定开场：</strong>{f.fixed_opening}</p>
                <p><strong>视觉规则：</strong>{f.visual_rules}</p>
                <p><strong>兑现时机：</strong>{f.payoff_timing}</p>
                <p><strong>最简拍法：</strong>{f.minimal_shoot_method}</p>
                <p className="text-[11px] text-muted-foreground border-t pt-1.5">{f.observed_vs_hypothesized}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tab: Asset Reuse */}
      {tab === 'reuse' && (
        <div className="space-y-2">
          {reuseRecords.map((r) => (
            <div key={r.asset_id} className="ks-card p-3 text-xs flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="font-semibold">{r.title}</span>
                <span className="ml-2 text-muted-foreground">
                  权限：{r.visibility} {r.revoked ? '（已撤回）' : ''} · 被引用 {r.reference_count} 次
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {r.references.map((ref) => (
                  <span
                    key={ref.draft_id}
                    className={`ks-badge ${ref.needs_review ? 'bg-rose-100 text-rose-800' : 'bg-secondary'}`}
                  >
                    {ref.title.slice(0, 22)} {ref.needs_review ? '⚠️待复核' : ''}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

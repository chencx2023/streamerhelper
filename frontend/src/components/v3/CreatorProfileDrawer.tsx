'use client';

import React, { useEffect, useState } from 'react';
import {
  Check,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { useWorkspace } from '@/components/WorkspaceContext';
import { apiFetch } from '@/lib/api';

const CAMERA_MODES = ['可出镜', '仅手部与录屏', '纯图文不出镜'];
const PLATFORMS = ['抖音', '小红书', 'B站'];

export function CreatorProfileDrawer() {
  const {
    profileDrawerOpen,
    setProfileDrawerOpen,
    projects,
    activeProjectId,
    setActiveProjectId,
    accounts,
    activeAccountId,
    activeAccount,
    setActiveAccountId,
    creatorMemory,
    refreshCreatorMemory,
    refreshWorkspace,
    toast,
  } = useWorkspace();

  const [name, setName] = useState('');
  const [valuePromise, setValuePromise] = useState('');
  const [platform, setPlatform] = useState('抖音');
  const [cameraLimits, setCameraLimits] = useState('可出镜');
  const [avoidWho, setAvoidWho] = useState('');
  const [saving, setSaving] = useState(false);

  const [newFact, setNewFact] = useState('');
  const [addingFact, setAddingFact] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    if (!profileDrawerOpen) return;
    if (activeAccount) {
      setName(activeAccount.name || '');
      setValuePromise(activeAccount.value_promise || activeAccount.target_audience || '');
      setPlatform(activeAccount.platform || '抖音');
      setCameraLimits(activeAccount.camera_privacy_limits || '可出镜');
      setAvoidWho(activeAccount.avoid_who || '');
    }
    void refreshCreatorMemory();
  }, [profileDrawerOpen, activeAccount, refreshCreatorMemory]);

  if (!profileDrawerOpen) return null;

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || !activeAccountId) return;
    setSaving(true);
    try {
      await apiFetch(`/api/projects/${activeProjectId}/accounts/${activeAccountId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: name.trim() || activeAccount?.name || '我的账号',
          value_promise: valuePromise.trim(),
          platform,
          camera_privacy_limits: cameraLimits,
          avoid_who: avoidWho.trim(),
        }),
      });
      await refreshWorkspace();
      await refreshCreatorMemory();
      toast('博主轻档案已更新，AI 助手下一轮对话即刻生效', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存失败', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProjectId || !newFact.trim()) return;
    setAddingFact(true);
    try {
      await apiFetch(`/api/projects/${activeProjectId}/creator-memory/preferences`, {
        method: 'POST',
        body: JSON.stringify({
          fact: newFact.trim(),
          account_id: activeAccountId || null,
          source: 'manual',
          category: 'style',
        }),
      });
      setNewFact('');
      await refreshCreatorMemory();
      toast('已记入你的长期风格偏好', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '添加偏好失败', 'error');
    } finally {
      setAddingFact(false);
    }
  };

  const handleDeleteMemory = async (memId: string) => {
    if (!activeProjectId) return;
    setDeletingId(memId);
    try {
      const qs = activeAccountId ? `?account_id=${encodeURIComponent(activeAccountId)}` : '';
      await apiFetch(`/api/projects/${activeProjectId}/creator-memory/preferences/${memId}${qs}`, {
        method: 'DELETE',
      });
      await refreshCreatorMemory();
      toast('已删除该条偏好记忆', 'info');
    } catch (err) {
      toast(err instanceof Error ? err.message : '删除失败', 'error');
    } finally {
      setDeletingId(null);
    }
  };

  const memories = creatorMemory?.memories || [];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-start bg-black/45 backdrop-blur-[2px]"
      onClick={() => setProfileDrawerOpen(false)}
    >
      <aside
        className="ks-animate-in relative w-full max-w-[400px] h-full bg-card border-r border-border shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        aria-label="博主轻档案抽屉"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-border/80 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-full bg-primary/12 text-primary flex items-center justify-center font-semibold text-sm">
              {(activeAccount?.name || '我').slice(0, 1)}
            </span>
            <div>
              <h2 className="text-sm font-semibold text-foreground">博主轻档案与 AI 记忆</h2>
              <p className="text-[11px] text-muted-foreground">只需 3 项直白设置，其余偏好让 AI 在聊天中慢慢记住</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setProfileDrawerOpen(false)}
            className="ks-btn-ghost p-1.5 rounded-lg"
            aria-label="关闭轻档案"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {/* Workspace / Account quick switcher (only shown when >1 exists) */}
          {(projects.length > 1 || accounts.length > 1) && (
            <div className="rounded-xl bg-secondary/45 border border-border/70 p-3 space-y-2.5 text-xs">
              {projects.length > 1 && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground shrink-0">工作空间</span>
                  <select
                    value={activeProjectId}
                    onChange={(e) => setActiveProjectId(e.target.value)}
                    className="ks-input py-1 text-xs max-w-[230px]"
                  >
                    {projects.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {accounts.length > 1 && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground shrink-0">当前账号</span>
                  <select
                    value={activeAccountId}
                    onChange={(e) => setActiveAccountId(e.target.value)}
                    className="ks-input py-1 text-xs max-w-[230px]"
                  >
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}（{a.platform}）
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {/* 3-field Lightweight Profile Form */}
          <form onSubmit={handleSaveProfile} className="space-y-4 text-xs">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-primary" /> 1. 你是谁 / 主要做什么内容？
              </label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：阿明 · 30秒职场实操"
                className="ks-input text-xs"
              />
              <input
                value={valuePromise}
                onChange={(e) => setValuePromise(e.target.value)}
                placeholder="一句话定位，如：帮打工人避坑、教新手拍出高完播短视频"
                className="ks-input text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground block">2. 主发哪个平台？</label>
              <div className="grid grid-cols-3 gap-2">
                {PLATFORMS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPlatform(p)}
                    className={`py-2 rounded-xl border text-xs font-medium transition-all ${
                      platform === p
                        ? 'bg-primary text-primary-foreground border-primary shadow-sm'
                        : 'bg-secondary/40 text-foreground border-border/80 hover:bg-secondary'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-foreground block">3. 出镜方式与风格禁忌</label>
              <div className="flex flex-wrap gap-1.5">
                {CAMERA_MODES.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setCameraLimits(m)}
                    className={`px-3 py-1.5 rounded-lg border text-[11px] transition-all ${
                      cameraLimits === m
                        ? 'bg-primary/12 text-primary border-primary/40 font-medium'
                        : 'bg-secondary/40 text-muted-foreground border-border/70 hover:text-foreground'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
              <input
                value={avoidWho}
                onChange={(e) => setAvoidWho(e.target.value)}
                placeholder="不想写什么风格？例如：别用喊麦口吻、别硬凑鸡汤"
                className="ks-input text-xs"
              />
            </div>

            <button type="submit" disabled={saving || !activeAccountId} className="ks-btn-primary w-full text-xs py-2.5">
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              保存轻档案
            </button>
          </form>

          {/* AI Remembered Preferences */}
          <div className="pt-4 border-t border-border/80 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Sparkles className="w-3.5 h-3.5 text-primary" />
                AI 从对话中记住的风格偏好
              </div>
              <span className="text-[11px] text-muted-foreground">{memories.length} 条</span>
            </div>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              聊天时随口说“我不想露脸”“我语速快喜欢直接给结论”，AI 会自动记在这里；点右侧垃圾桶可随时删除。
            </p>

            {memories.length === 0 ? (
              <div className="rounded-xl border border-dashed border-border p-4 text-center text-[11px] text-muted-foreground">
                还没有自动记住的偏好。去首页和 AI 聊两句，或者在下方手动加一条吧。
              </div>
            ) : (
              <div className="space-y-2">
                {memories.map((m) => (
                  <div
                    key={m.id}
                    className="group flex items-start justify-between gap-2 rounded-xl border border-border/75 bg-secondary/35 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0 leading-relaxed text-foreground">
                      <span>{m.fact}</span>
                      {m.source && (
                        <span className="ml-1.5 text-[10px] text-muted-foreground">
                          · {m.source === 'canvas_edit' ? '画布改稿沉淀' : m.source === 'chat' ? '对话记住' : '手动添加'}
                        </span>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={deletingId === m.id}
                      onClick={() => handleDeleteMemory(m.id)}
                      className="text-muted-foreground/60 hover:text-rose-500 p-1 rounded shrink-0 transition-colors"
                      title="删除这条偏好"
                      aria-label="删除这条偏好"
                    >
                      {deletingId === m.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={handleAddMemory} className="flex gap-2">
              <input
                value={newFact}
                onChange={(e) => setNewFact(e.target.value)}
                placeholder="手动补充一条偏好，如：每句口播不超过18字..."
                className="ks-input text-xs flex-1"
              />
              <button type="submit" disabled={addingFact || !newFact.trim()} className="ks-btn-secondary text-xs px-3 shrink-0">
                {addingFact ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                记住
              </button>
            </form>
          </div>
        </div>
      </aside>
    </div>
  );
}

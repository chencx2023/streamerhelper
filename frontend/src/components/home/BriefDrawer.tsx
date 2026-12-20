'use client';

import React from 'react';
import { ClipboardList, Lock, Plus, ShieldAlert, X } from 'lucide-react';
import { GOAL_LABELS } from '@/lib/api';
import { BriefItem } from './types';

interface BriefDrawerProps {
  briefs: BriefItem[];
  activeBriefId: string | null;
  setActiveBriefId: (id: string | null) => void;
  briefRawInput: string;
  setBriefRawInput: (v: string) => void;
  briefCoreJudgment: string;
  setBriefCoreJudgment: (v: string) => void;
  briefScene: string;
  setBriefScene: (v: string) => void;
  briefForbidden: string;
  setBriefForbidden: (v: string) => void;
  briefPlatform: string;
  setBriefPlatform: (v: string) => void;
  briefGoal: string;
  setBriefGoal: (v: string) => void;
  briefGuardrail: string;
  setBriefGuardrail: (v: string) => void;
  briefBudget: string;
  setBriefBudget: (v: string) => void;
  briefDeadline: string;
  setBriefDeadline: (v: string) => void;
  briefMode: string;
  setBriefMode: (v: string) => void;
  briefLockedKind: 'sentence' | 'evidence' | 'shot';
  setBriefLockedKind: (v: 'sentence' | 'evidence' | 'shot') => void;
  briefLockedText: string;
  setBriefLockedText: (v: string) => void;
  briefLockedItems: Array<{ kind: string; text: string }>;
  setBriefLockedItems: React.Dispatch<React.SetStateAction<Array<{ kind: string; text: string }>>>;
  briefConflicts: Array<{ conflict: string; minimal_adjustment: string }>;
  setBriefConflicts: (v: Array<{ conflict: string; minimal_adjustment: string }>) => void;
  onExtractRaw: () => void;
  onSaveBrief: (e: React.FormEvent) => void;
  onClose: () => void;
  onUnbindBrief: () => void;
}

export function BriefDrawer(props: BriefDrawerProps) {
  const {
    briefs,
    activeBriefId,
    setActiveBriefId,
    briefRawInput,
    setBriefRawInput,
    briefCoreJudgment,
    setBriefCoreJudgment,
    briefScene,
    setBriefScene,
    briefForbidden,
    setBriefForbidden,
    briefPlatform,
    setBriefPlatform,
    briefGoal,
    setBriefGoal,
    briefGuardrail,
    setBriefGuardrail,
    briefBudget,
    setBriefBudget,
    briefDeadline,
    setBriefDeadline,
    briefMode,
    setBriefMode,
    briefLockedKind,
    setBriefLockedKind,
    briefLockedText,
    setBriefLockedText,
    briefLockedItems,
    setBriefLockedItems,
    briefConflicts,
    setBriefConflicts,
    onExtractRaw,
    onSaveBrief,
    onClose,
    onUnbindBrief,
  } = props;

  return (
    <form onSubmit={onSaveBrief} className="ks-animate-in rounded-xl border border-border bg-secondary/35 p-4 space-y-3.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-semibold text-sm flex items-center gap-2">
          <ClipboardList className="w-4 h-4 text-primary" />
          <span>本期任务（Brief）· 自由描述提取、硬约束冲突检测与内容锁定</span>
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
                  setBriefBudget(String(found.budget_minutes));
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
          <button type="button" onClick={onClose} className="ks-btn-ghost p-1" aria-label="收起本期任务">
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <label className="text-[11px] font-medium text-muted-foreground">自由描述本期想法（自动识别工时 / 目标 / 平台）</label>
          <button type="button" onClick={onExtractRaw} className="ks-btn-secondary py-1 px-2.5 text-[11px]">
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

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div>
          <label className="block text-[11px] text-muted-foreground mb-1">必选主目标</label>
          <select value={briefGoal} onChange={(e) => setBriefGoal(e.target.value)} className="ks-input text-xs py-1.5">
            {Object.entries(GOAL_LABELS).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] text-muted-foreground mb-1">可选护栏指标</label>
          <select value={briefGuardrail} onChange={(e) => setBriefGuardrail(e.target.value)} className="ks-input text-xs py-1.5">
            <option value="unfollow_rate">取关率</option>
            <option value="negative_feedback">负面反馈/踩雷</option>
            <option value="target_audience_ratio">目标人群占比</option>
            <option value="cost_minutes">制作工时不超支</option>
          </select>
        </div>
        <div>
          <label className="block text-[11px] text-muted-foreground mb-1">目标平台</label>
          <select value={briefPlatform} onChange={(e) => setBriefPlatform(e.target.value)} className="ks-input text-xs py-1.5">
            <option value="抖音">抖音</option>
            <option value="小红书">小红书</option>
            <option value="B站">B站</option>
            <option value="视频号">视频号</option>
          </select>
        </div>
        <div>
          <label className="block text-[11px] text-muted-foreground mb-1">制作方式</label>
          <select value={briefMode} onChange={(e) => setBriefMode(e.target.value)} className="ks-input text-xs py-1.5">
            <option value="真人口播">真人口播</option>
            <option value="手部纸笔/录屏演示">手部纸笔/录屏演示</option>
            <option value="图文页序">图文页序</option>
            <option value="互动工具演示">互动工具演示</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
        <div className="lg:col-span-2">
          <label className="block text-[11px] text-muted-foreground mb-1">核心判断</label>
          <input value={briefCoreJudgment} onChange={(e) => setBriefCoreJudgment(e.target.value)} placeholder="一句话核心判断" className="ks-input text-xs py-1.5" />
        </div>
        <div>
          <label className="block text-[11px] text-muted-foreground mb-1">必用具体场景</label>
          <input value={briefScene} onChange={(e) => setBriefScene(e.target.value)} placeholder="如：明早回复两份 offer" className="ks-input text-xs py-1.5" />
        </div>
        <div>
          <label className="block text-[11px] text-muted-foreground mb-1">禁区/禁词（逗号分隔）</label>
          <input value={briefForbidden} onChange={(e) => setBriefForbidden(e.target.value)} placeholder="如：鸡汤, 编造亲历" className="ks-input text-xs py-1.5" />
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <div>
            <label className="block text-[11px] text-muted-foreground mb-1">工时(分)</label>
            <input
              type="number"
              min={5}
              value={briefBudget}
              onChange={(e) => setBriefBudget(e.target.value)}
              onBlur={() => {
                const n = Number(briefBudget);
                if (!briefBudget.trim() || Number.isNaN(n) || n < 5) setBriefBudget('30');
              }}
              className="ks-input text-xs py-1.5 tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] text-muted-foreground mb-1">截止(分)</label>
            <input type="number" min={1} placeholder="不限" value={briefDeadline} onChange={(e) => setBriefDeadline(e.target.value)} className="ks-input text-xs py-1.5 tabular-nums" />
          </div>
        </div>
      </div>

      <div className="rounded-xl border border-border/80 bg-card p-3 space-y-2">
        <div className="font-medium flex items-center gap-1.5">
          <Lock className="w-3.5 h-3.5 text-primary" /> 锁定本期不可改项（原话 / 证据 / 镜头）
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            value={briefLockedKind}
            onChange={(e) => setBriefLockedKind(e.target.value as typeof briefLockedKind)}
            className="ks-input text-xs w-36 py-1.5"
          >
            <option value="sentence">锁定一句原话</option>
            <option value="evidence">锁定关键证据</option>
            <option value="shot">锁定必拍镜头</option>
          </select>
          <input
            value={briefLockedText}
            onChange={(e) => setBriefLockedText(e.target.value)}
            placeholder="输入要锁定的原话、证据或镜头描述..."
            className="ks-input text-xs flex-1 min-w-[200px] py-1.5"
          />
          <button
            type="button"
            onClick={() => {
              if (!briefLockedText.trim()) return;
              setBriefLockedItems((prev) => [...prev, { kind: briefLockedKind, text: briefLockedText.trim() }]);
              setBriefLockedText('');
            }}
            className="ks-btn-secondary text-xs py-1.5"
          >
            <Plus className="w-3.5 h-3.5" /> 添加锁定
          </button>
        </div>
        {briefLockedItems.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {briefLockedItems.map((it, idx) => (
              <span key={idx} className="ks-badge bg-amber-50 text-amber-900 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800">
                <Lock className="w-2.5 h-2.5" />
                [{it.kind === 'sentence' ? '原话' : it.kind === 'evidence' ? '证据' : '镜头'}] {it.text}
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
        <div className="rounded-xl border border-rose-300 bg-rose-50 dark:bg-rose-950/40 dark:border-rose-800 p-3.5 space-y-1.5">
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

      <div className="flex justify-end gap-2 pt-1">
        {activeBriefId && (
          <button type="button" onClick={onUnbindBrief} className="ks-btn-ghost text-xs">
            解除绑定
          </button>
        )}
        <button type="submit" className="ks-btn-primary text-xs">
          保存本期任务并按此重排
        </button>
      </div>
    </form>
  );
}

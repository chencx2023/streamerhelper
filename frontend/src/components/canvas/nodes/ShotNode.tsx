'use client';

import React, { memo, useState } from 'react';
import { Handle, NodeProps, Position } from '@xyflow/react';
import {
  Check,
  Clock,
  GitBranch,
  Pencil,
  ShieldAlert,
  Sparkles,
  Trash2,
  Type,
  Video,
  X,
} from 'lucide-react';
import { useCanvasActions } from '@/components/canvas/CanvasActionsContext';
import { ComplianceInlineText } from '@/components/canvas/ComplianceInlineText';
import { SHOT_ROLE_META } from '@/lib/v3Types';

const ROLE_OPTIONS = [
  { value: 'hook', label: '前3秒钩子' },
  { value: 'setup', label: '场景代入' },
  { value: 'proof', label: '核心实证' },
  { value: 'climax', label: '反转高潮' },
  { value: 'cta', label: '结尾互动' },
];

function ShotNodeComponent({ id, data, selected }: NodeProps) {
  const {
    highlightedIds,
    activeUpstreamIds,
    complianceByNode,
    onPatchNode,
    onDeleteNode,
    onBranchFromNode,
    onAskAiAboutNode,
    onReplaceComplianceTerm,
  } = useCanvasActions();

  const d = (data || {}) as Record<string, unknown>;
  const shotIndex = Number(d.shotIndex ?? 1);
  const role = String(d.role || 'setup');
  const durationSec = Number(d.durationSec ?? 5);
  const camera = String(d.camera || '');
  const spoken = String(d.spoken || '');
  const screenText = String(d.screenText || '');
  const tips = String(d.tips || '');
  const branchLabel = String(d.branchLabel || '').trim();

  const roleMeta = SHOT_ROLE_META[role] || SHOT_ROLE_META.setup;
  const isBranch = Boolean(branchLabel);
  const isHighlighted = highlightedIds.has(id);
  const isUpstreamActive = activeUpstreamIds.has(id);
  const findings = complianceByNode[id] || [];
  const highRiskCount = findings.filter((f) => f.severity === 'high').length;
  const totalRiskCount = findings.length;

  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [branching, setBranching] = useState(false);

  const [draftRole, setDraftRole] = useState(role);
  const [draftDuration, setDraftDuration] = useState(String(durationSec));
  const [draftCamera, setDraftCamera] = useState(camera);
  const [draftSpoken, setDraftSpoken] = useState(spoken);
  const [draftScreenText, setDraftScreenText] = useState(screenText);
  const [draftTips, setDraftTips] = useState(tips);
  const [draftBranchLabel, setDraftBranchLabel] = useState(branchLabel);

  const enterEdit = () => {
    setDraftRole(role);
    setDraftDuration(String(durationSec));
    setDraftCamera(camera);
    setDraftSpoken(spoken);
    setDraftScreenText(screenText);
    setDraftTips(tips);
    setDraftBranchLabel(branchLabel);
    setEditing(true);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const parsedSec = Math.max(1, Math.min(300, parseInt(draftDuration, 10) || durationSec || 5));
      await onPatchNode(id, {
        role: draftRole,
        durationSec: parsedSec,
        camera: draftCamera.trim(),
        spoken: draftSpoken.trim(),
        screenText: draftScreenText.trim(),
        tips: draftTips.trim(),
        branchLabel: draftBranchLabel.trim(),
      });
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const handleBranch = async () => {
    if (branching) return;
    setBranching(true);
    try {
      await onBranchFromNode(id);
    } finally {
      setBranching(false);
    }
  };

  return (
    <div
      onDoubleClick={(e) => {
        if (!editing) {
          e.stopPropagation();
          enterEdit();
        }
      }}
      data-testid={`canvas-node-shot-${id}`}
      className={`group relative w-[328px] rounded-2xl border bg-card/95 dark:bg-[#141722]/95 backdrop-blur-md text-card-foreground transition-all duration-200 ${
        isHighlighted
          ? 'ks-node-ai-highlight border-primary ring-2 ring-primary/50'
          : highRiskCount > 0
          ? 'border-rose-500/75 ring-2 ring-rose-500/20 shadow-lg'
          : selected
          ? 'border-primary ring-2 ring-primary/25 shadow-xl'
          : isUpstreamActive
          ? 'border-primary/65 ring-2 ring-primary/18 shadow-lg'
          : isBranch
          ? 'border-amber-500/45 hover:border-amber-500/75 shadow-md hover:shadow-lg'
          : 'border-border/85 hover:border-primary/45 shadow-md hover:shadow-lg'
      }`}
    >
      {/* Left accent bar for AB branch comparison cards */}
      {isBranch && (
        <span className="absolute left-0 top-3 bottom-3 w-1 rounded-r-full bg-gradient-to-b from-amber-400 to-orange-500 pointer-events-none" />
      )}

      <Handle type="target" position={Position.Left} className="!-left-[6px]" />

      {/* Top Shot Header */}
      <div className="px-3.5 py-2.5 border-b border-border/70 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className={`w-6 h-6 rounded-lg bg-gradient-to-br ${roleMeta.accentCls} text-white text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums shadow-sm`}
          >
            {String(shotIndex).padStart(2, '0')}
          </span>
          <span className={`ks-badge border py-0 px-1.5 text-[10px] shrink-0 ${roleMeta.badgeCls}`}>
            {roleMeta.shortLabel}
          </span>
          {isBranch && (
            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 text-[10px] font-medium truncate max-w-[116px]">
              <GitBranch className="w-2.5 h-2.5 shrink-0" />
              <span className="truncate">{branchLabel}</span>
            </span>
          )}
          {totalRiskCount > 0 && (
            <span
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-300 text-[10px] font-semibold shrink-0"
              title={`检出 ${totalRiskCount} 处风险词，点击高亮词可一键替换`}
            >
              <ShieldAlert className="w-2.5 h-2.5" />
              {totalRiskCount}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-muted-foreground tabular-nums">
            <Clock className="w-3 h-3 opacity-70" />
            {durationSec}s
          </span>
        </div>
      </div>

      {/* Subtle Floating Hover Action Micro-Bar */}
      {!editing && (
        <div
          onClick={(e) => e.stopPropagation()}
          className={`nodrag nopan absolute -top-3.5 right-3 z-20 flex items-center gap-0.5 px-1.5 py-0.5 rounded-full border border-border/90 bg-card/95 backdrop-blur-md shadow-md transition-all ${
            selected ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0'
          }`}
        >
          <button
            type="button"
            disabled={branching}
            onClick={() => void handleBranch()}
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-medium text-amber-700 dark:text-amber-300 hover:bg-amber-500/15 transition-colors"
            title="从当前镜头拉出 B 版本对比分支"
          >
            <GitBranch className="w-2.5 h-2.5" />
            <span>B分支</span>
          </button>
          <button
            type="button"
            onClick={() => onAskAiAboutNode(id)}
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-medium text-primary hover:bg-primary/12 transition-colors"
            title="选中并在右侧让 AI 改这镜"
          >
            <Sparkles className="w-2.5 h-2.5" />
            <span>AI改</span>
          </button>
          <button
            type="button"
            onClick={enterEdit}
            className="p-1 rounded-full text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
            title="双击或在节点内轻编辑"
            aria-label="编辑镜头"
          >
            <Pencil className="w-2.5 h-2.5" />
          </button>
          <button
            type="button"
            onClick={() => void onDeleteNode(id)}
            className="p-1 rounded-full text-muted-foreground hover:text-rose-500 hover:bg-rose-500/12 transition-colors"
            title="删除镜头（自动修补前后连线）"
            aria-label="删除镜头"
          >
            <Trash2 className="w-2.5 h-2.5" />
          </button>
        </div>
      )}

      {/* Body: Inline Edit Mode vs Clean Director View */}
      {editing ? (
        <div
          onClick={(e) => e.stopPropagation()}
          className="nodrag nopan nowheel p-3 space-y-2 text-xs"
        >
          <div className="grid grid-cols-3 gap-1.5">
            <select
              value={draftRole}
              onChange={(e) => setDraftRole(e.target.value)}
              className="col-span-2 ks-input py-1.5 px-2 text-xs"
            >
              {ROLE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <div className="relative">
              <input
                type="number"
                min={1}
                max={300}
                value={draftDuration}
                onChange={(e) => setDraftDuration(e.target.value)}
                className="ks-input py-1.5 pl-2 pr-6 text-xs tabular-nums"
              />
              <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground">
                秒
              </span>
            </div>
          </div>

          <input
            value={draftCamera}
            onChange={(e) => setDraftCamera(e.target.value)}
            placeholder="景别 / 画面动作（如：近景俯拍白纸，红笔圈数字）"
            className="ks-input py-1.5 px-2 text-xs"
          />

          <textarea
            rows={3}
            value={draftSpoken}
            onChange={(e) => setDraftSpoken(e.target.value)}
            placeholder="口播台词（短句，可直接照念）..."
            className="ks-input py-1.5 px-2 text-xs leading-relaxed resize-none"
          />

          <div className="grid grid-cols-2 gap-1.5">
            <input
              value={draftScreenText}
              onChange={(e) => setDraftScreenText(e.target.value)}
              placeholder="屏幕大字 / 花字"
              className="ks-input py-1.5 px-2 text-[11px]"
            />
            <input
              value={draftBranchLabel}
              onChange={(e) => setDraftBranchLabel(e.target.value)}
              placeholder="分支标签（可选，如方案B）"
              className="ks-input py-1.5 px-2 text-[11px]"
            />
          </div>

          <input
            value={draftTips}
            onChange={(e) => setDraftTips(e.target.value)}
            placeholder="拍摄提醒（可选）"
            className="ks-input py-1.5 px-2 text-[11px]"
          />

          <div className="flex items-center justify-between pt-1">
            <span className="text-[10px] text-muted-foreground">修改口播会自动记住你的偏好</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="ks-btn-ghost py-1 px-2 text-[11px]"
              >
                <X className="w-3 h-3" /> 取消
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleSave()}
                className="ks-btn-primary py-1 px-2.5 text-[11px]"
              >
                <Check className="w-3 h-3" /> {saving ? '保存中' : '保存'}
              </button>
            </div>
          </div>
        </div>
      ) : (
        <div className="p-3.5 space-y-2.5">
          {/* Camera / Visual Action */}
          {camera && (
            <div className="rounded-xl bg-secondary/50 border border-border/60 px-2.5 py-1.5 flex items-start gap-1.5 text-[11.5px] text-muted-foreground leading-snug">
              <Video className="w-3.5 h-3.5 text-primary/75 shrink-0 mt-0.5" />
              <span className="line-clamp-2">
                <ComplianceInlineText
                  text={camera}
                  field="camera"
                  findings={findings}
                  onReplace={(term, rep) => onReplaceComplianceTerm(id, 'camera', term, rep)}
                />
              </span>
            </div>
          )}

          {/* Spoken Script (Hero text of the shot card) */}
          <div className="text-[13px] font-medium text-foreground leading-[1.6] break-words">
            {spoken ? (
              <>
                <span className="text-primary/60 mr-0.5">“</span>
                <ComplianceInlineText
                  text={spoken}
                  field="spoken"
                  findings={findings}
                  onReplace={(term, rep) => onReplaceComplianceTerm(id, 'spoken', term, rep)}
                />
                <span className="text-primary/60 ml-0.5">”</span>
              </>
            ) : (
              <span className="text-xs font-normal text-muted-foreground italic">
                双击补充口播台词...
              </span>
            )}
          </div>

          {/* Screen Text Caption Pill */}
          {screenText && (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-primary/[0.09] border border-primary/20 text-primary text-[11px] font-medium max-w-full">
              <Type className="w-3 h-3 shrink-0" />
              <span className="truncate">
                <ComplianceInlineText
                  text={screenText}
                  field="screenText"
                  findings={findings}
                  onReplace={(term, rep) => onReplaceComplianceTerm(id, 'screenText', term, rep)}
                />
              </span>
            </div>
          )}

          {/* Subtle Director Tip */}
          {tips && (
            <div className="text-[10.5px] text-muted-foreground/90 pt-0.5 border-t border-border/50 truncate" title={tips}>
              提示：{tips}
            </div>
          )}
        </div>
      )}

      <Handle type="source" position={Position.Right} className="!-right-[6px]" />
    </div>
  );
}

export const ShotNode = memo(ShotNodeComponent);

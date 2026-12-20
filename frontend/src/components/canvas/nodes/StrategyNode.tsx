'use client';

import React, { memo, useState } from 'react';
import { Handle, NodeProps, Position } from '@xyflow/react';
import { Check, Clock, Pencil, Sparkles, Target, Trash2, Users, X } from 'lucide-react';
import { useCanvasActions } from '@/components/canvas/CanvasActionsContext';
import { ComplianceInlineText } from '@/components/canvas/ComplianceInlineText';
import {
  PLATFORM_OPTIONS,
  PLATFORM_STRATEGY_PRESETS,
  PlatformCode,
  cnToPlatformCode,
} from '@/lib/v3Types';

function StrategyNodeComponent({ id, data, selected }: NodeProps) {
  const {
    highlightedIds,
    activeUpstreamIds,
    complianceByNode,
    onPatchNode,
    onDeleteNode,
    onAskAiAboutNode,
    onSwitchStrategyPlatform,
    onReplaceComplianceTerm,
  } = useCanvasActions();

  const d = (data || {}) as Record<string, unknown>;
  const platformCode: PlatformCode = cnToPlatformCode(String(d.platform || 'douyin'));
  const preset = PLATFORM_STRATEGY_PRESETS[platformCode];

  const targetAudience = String(d.targetAudience || '');
  const coreMessage = String(d.coreMessage || '');
  const recommendedDuration = String(d.recommendedDuration || preset.recommendedDuration);
  const formatName = String(d.formatName || preset.formatName);
  const algorithmFocus =
    Array.isArray(d.algorithmFocus) && d.algorithmFocus.length > 0
      ? (d.algorithmFocus as unknown[]).map((x) => String(x)).filter(Boolean)
      : preset.algorithmFocus;

  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [switchingPlatform, setSwitchingPlatform] = useState(false);

  const [draftCore, setDraftCore] = useState(coreMessage);
  const [draftAudience, setDraftAudience] = useState(targetAudience);
  const [draftDuration, setDraftDuration] = useState(recommendedDuration);
  const [draftFormat, setDraftFormat] = useState(formatName);

  const isHighlighted = highlightedIds.has(id);
  const isUpstreamActive = activeUpstreamIds.has(id);
  const findings = complianceByNode[id] || [];

  const enterEdit = () => {
    setDraftCore(coreMessage);
    setDraftAudience(targetAudience);
    setDraftDuration(recommendedDuration);
    setDraftFormat(formatName);
    setEditing(true);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onPatchNode(id, {
        coreMessage: draftCore.trim(),
        targetAudience: draftAudience.trim(),
        recommendedDuration: draftDuration.trim() || preset.recommendedDuration,
        formatName: draftFormat.trim(),
      });
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const handlePlatformClick = async (nextPlat: PlatformCode) => {
    if (nextPlat === platformCode || switchingPlatform) return;
    setSwitchingPlatform(true);
    try {
      await onSwitchStrategyPlatform(id, nextPlat);
    } finally {
      setSwitchingPlatform(false);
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
      data-testid={`canvas-node-strategy-${id}`}
      className={`group relative w-[314px] rounded-2xl border bg-card/95 dark:bg-[#141726]/95 backdrop-blur-md text-card-foreground transition-all duration-200 ${
        isHighlighted
          ? 'ks-node-ai-highlight border-primary ring-2 ring-primary/50'
          : selected
          ? 'border-primary ring-2 ring-primary/25 shadow-xl'
          : isUpstreamActive
          ? 'border-primary/70 ring-2 ring-primary/20 shadow-lg'
          : 'border-primary/35 hover:border-primary/65 shadow-md hover:shadow-lg'
      }`}
    >
      <Handle type="target" position={Position.Left} className="!-left-[6px]" />

      {/* Header + Inline 1-Click Platform Switcher */}
      <div className="px-3.5 py-2.5 border-b border-border/75 bg-gradient-to-r from-primary/[0.11] via-indigo-500/[0.05] to-transparent rounded-t-2xl space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-primary">
            <span className="w-5 h-5 rounded-lg bg-primary/15 flex items-center justify-center">
              <Target className="w-3.5 h-3.5" />
            </span>
            平台推流策略
          </span>

          <div className="nodrag nopan flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAskAiAboutNode(id);
              }}
              className="p-1 rounded-md hover:bg-primary/12 text-muted-foreground hover:text-primary"
              title="让 AI 优化策略"
            >
              <Sparkles className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                enterEdit();
              }}
              className="p-1 rounded-md hover:bg-secondary text-muted-foreground hover:text-foreground"
              title="轻编辑"
            >
              <Pencil className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                void onDeleteNode(id);
              }}
              className="p-1 rounded-md hover:bg-rose-500/12 text-muted-foreground hover:text-rose-500"
              title="删除节点"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* One-Click Platform Pills: 抖音 / 小红书 / B站 */}
        <div
          onClick={(e) => e.stopPropagation()}
          className="nodrag nopan grid grid-cols-3 gap-1 p-0.5 rounded-xl bg-secondary/70 border border-border/70"
        >
          {PLATFORM_OPTIONS.map((p) => {
            const active = platformCode === p.code;
            return (
              <button
                key={p.code}
                type="button"
                disabled={switchingPlatform}
                onClick={() => void handlePlatformClick(p.code)}
                className={`py-1 rounded-lg text-[11px] font-medium transition-all ${
                  active
                    ? 'bg-card text-primary shadow-sm ring-1 ring-primary/20'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {p.shortLabel}
              </button>
            );
          })}
        </div>
      </div>

      {/* Body */}
      {editing ? (
        <div
          onClick={(e) => e.stopPropagation()}
          className="nodrag nopan nowheel p-3 space-y-2 text-xs"
        >
          <textarea
            rows={2}
            value={draftCore}
            onChange={(e) => setDraftCore(e.target.value)}
            placeholder="一句话核心主张 / 情绪爆点"
            className="ks-input py-1.5 px-2 text-xs resize-none"
          />
          <input
            value={draftAudience}
            onChange={(e) => setDraftAudience(e.target.value)}
            placeholder="目标观众（如：每天加班改稿的打工人）"
            className="ks-input py-1.5 px-2 text-xs"
          />
          <div className="grid grid-cols-2 gap-1.5">
            <input
              value={draftDuration}
              onChange={(e) => setDraftDuration(e.target.value)}
              placeholder="建议时长（如 45秒）"
              className="ks-input py-1.5 px-2 text-xs"
            />
            <input
              value={draftFormat}
              onChange={(e) => setDraftFormat(e.target.value)}
              placeholder="表达形式"
              className="ks-input py-1.5 px-2 text-xs"
            />
          </div>
          <div className="flex items-center justify-end gap-1.5 pt-1">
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
      ) : (
        <div className="p-3.5 space-y-2.5">
          {/* Duration & Format Pill Strip */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-primary/10 text-primary text-[11px] font-medium">
              <Clock className="w-3 h-3" />
              {recommendedDuration}
            </span>
            {formatName && (
              <span className="px-2 py-0.5 rounded-lg bg-secondary/75 text-foreground/85 text-[11px] font-medium truncate max-w-[180px]">
                {formatName}
              </span>
            )}
          </div>

          {/* Core Message */}
          {coreMessage ? (
            <div className="text-[13px] font-medium text-foreground leading-snug">
              <ComplianceInlineText
                text={coreMessage}
                field="coreMessage"
                findings={findings}
                onReplace={(term, rep) => onReplaceComplianceTerm(id, 'coreMessage', term, rep)}
              />
            </div>
          ) : (
            <div className="text-xs text-muted-foreground italic">
              双击填写核心主张，或在右侧让 AI 制定策略
            </div>
          )}

          {/* Target Audience */}
          {targetAudience && (
            <div className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
              <Users className="w-3.5 h-3.5 text-primary/70 shrink-0" />
              <span className="truncate">{targetAudience}</span>
            </div>
          )}

          {/* Platform Algorithm Focus Chips */}
          <div className="pt-1 border-t border-border/60 space-y-1.5">
            <div className="text-[10px] font-medium text-muted-foreground">阶梯推流重点</div>
            <div className="flex flex-wrap gap-1">
              {algorithmFocus.slice(0, 4).map((item, idx) => (
                <span
                  key={idx}
                  className="px-2 py-0.5 rounded-full bg-secondary/70 border border-border/80 text-[10.5px] font-medium text-foreground/90"
                >
                  {item}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      <Handle type="source" position={Position.Right} className="!-right-[6px]" />
    </div>
  );
}

export const StrategyNode = memo(StrategyNodeComponent);

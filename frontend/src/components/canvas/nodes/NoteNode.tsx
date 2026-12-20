'use client';

import React, { memo, useState } from 'react';
import { Handle, NodeProps, Position } from '@xyflow/react';
import { Check, Pencil, StickyNote, Trash2, X } from 'lucide-react';
import { useCanvasActions } from '@/components/canvas/CanvasActionsContext';
import { ComplianceInlineText } from '@/components/canvas/ComplianceInlineText';

function NoteNodeComponent({ id, data, selected }: NodeProps) {
  const {
    highlightedIds,
    activeUpstreamIds,
    complianceByNode,
    onPatchNode,
    onDeleteNode,
    onReplaceComplianceTerm,
  } = useCanvasActions();

  const d = (data || {}) as Record<string, unknown>;
  const title = String(d.title || '随手便签');
  const content = String(d.content || '');

  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draftTitle, setDraftTitle] = useState(title);
  const [draftContent, setDraftContent] = useState(content);

  const isHighlighted = highlightedIds.has(id);
  const isUpstreamActive = activeUpstreamIds.has(id);
  const findings = complianceByNode[id] || [];

  const enterEdit = () => {
    setDraftTitle(title);
    setDraftContent(content);
    setEditing(true);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onPatchNode(id, {
        title: draftTitle.trim() || '随手便签',
        content: draftContent.trim(),
      });
      setEditing(false);
    } finally {
      setSaving(false);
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
      data-testid={`canvas-node-note-${id}`}
      className={`group relative w-[256px] rounded-2xl border bg-amber-50/95 dark:bg-[#1e1b13]/95 backdrop-blur-md text-foreground transition-all duration-200 ${
        isHighlighted
          ? 'ks-node-ai-highlight border-primary ring-2 ring-primary/50'
          : selected
          ? 'border-amber-500 ring-2 ring-amber-500/25 shadow-xl'
          : isUpstreamActive
          ? 'border-primary/65 ring-2 ring-primary/20 shadow-lg'
          : 'border-amber-400/35 dark:border-amber-500/25 hover:border-amber-500/60 shadow-md'
      }`}
    >
      <Handle type="target" position={Position.Left} className="!-left-[6px]" />

      <div className="px-3.5 py-2 border-b border-amber-500/15 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300 truncate">
          <StickyNote className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">{title}</span>
        </span>
        <div className="nodrag nopan flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              enterEdit();
            }}
            className="p-1 rounded-md hover:bg-amber-500/15 text-amber-800/70 dark:text-amber-200/70 hover:text-amber-900 dark:hover:text-amber-100"
            title="编辑便签"
          >
            <Pencil className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void onDeleteNode(id);
            }}
            className="p-1 rounded-md hover:bg-rose-500/15 text-amber-800/70 dark:text-amber-200/70 hover:text-rose-500"
            title="删除便签"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      {editing ? (
        <div
          onClick={(e) => e.stopPropagation()}
          className="nodrag nopan nowheel p-3 space-y-2 text-xs"
        >
          <input
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            placeholder="便签标题"
            className="ks-input py-1.5 px-2 text-xs bg-card/85"
          />
          <textarea
            rows={3}
            value={draftContent}
            onChange={(e) => setDraftContent(e.target.value)}
            placeholder="随手记一条灵感、金句或拍摄备注..."
            className="ks-input py-1.5 px-2 text-xs bg-card/85 resize-none"
          />
          <div className="flex justify-end gap-1.5">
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
        <div className="p-3.5 text-xs text-amber-950/85 dark:text-amber-100/85 leading-relaxed whitespace-pre-wrap break-words min-h-[56px]">
          {content ? (
            <ComplianceInlineText
              text={content}
              field="content"
              findings={findings}
              onReplace={(term, rep) => onReplaceComplianceTerm(id, 'content', term, rep)}
            />
          ) : (
            <span className="text-amber-800/50 dark:text-amber-200/45 italic">
              双击随手记灵感，连线到镜头即可被 AI 参考...
            </span>
          )}
        </div>
      )}

      <Handle type="source" position={Position.Right} className="!-right-[6px]" />
    </div>
  );
}

export const NoteNode = memo(NoteNodeComponent);

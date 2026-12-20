'use client';

import React, { memo, useState } from 'react';
import { Handle, NodeProps, Position } from '@xyflow/react';
import {
  Check,
  ExternalLink,
  Lightbulb,
  MessageCircle,
  Pencil,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useCanvasActions } from '@/components/canvas/CanvasActionsContext';
import { ComplianceInlineText } from '@/components/canvas/ComplianceInlineText';
import { getPlatformBadgeStyle } from '@/lib/v3Types';

function SourceNodeComponent({ id, data, selected }: NodeProps) {
  const {
    highlightedIds,
    activeUpstreamIds,
    complianceByNode,
    onPatchNode,
    onDeleteNode,
    onAskAiAboutNode,
    onReplaceComplianceTerm,
  } = useCanvasActions();

  const d = (data || {}) as Record<string, unknown>;
  const title = String(d.title || '灵感参考');
  const platform = String(d.platform || '');
  const coverUrl = String(d.coverUrl || '');
  const summary = String(d.summary || '');
  const url = String(d.url || '');
  const isVideoBenchmark = Boolean(d.referenceId || d.skeletonFormula);
  const skeletonFormula = String(d.skeletonFormula || '');
  const hookSummary = String(d.hookSummary || '');
  const hotComments = Array.isArray(d.hotComments)
    ? (d.hotComments as unknown[]).map((c) => String(c)).filter(Boolean)
    : [];
  const styleTags = Array.isArray(d.styleTags)
    ? (d.styleTags as unknown[]).map((t) => String(t)).filter(Boolean)
    : [];

  const [imgErr, setImgErr] = useState(false);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);

  const [draftTitle, setDraftTitle] = useState(title);
  const [draftPlatform, setDraftPlatform] = useState(platform);
  const [draftSummary, setDraftSummary] = useState(summary);
  const [draftComments, setDraftComments] = useState(hotComments.join('\n'));
  const [draftTags, setDraftTags] = useState(styleTags.join('、'));
  const [draftUrl, setDraftUrl] = useState(url);

  const isHighlighted = highlightedIds.has(id);
  const isUpstreamActive = activeUpstreamIds.has(id);
  const findings = complianceByNode[id] || [];
  const showCover = Boolean(coverUrl && !imgErr);

  const enterEdit = () => {
    setDraftTitle(title);
    setDraftPlatform(platform);
    setDraftSummary(summary);
    setDraftComments(hotComments.join('\n'));
    setDraftTags(styleTags.join('、'));
    setDraftUrl(url);
    setEditing(true);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onPatchNode(id, {
        title: draftTitle.trim() || '灵感参考',
        platform: draftPlatform.trim(),
        summary: draftSummary.trim(),
        hotComments: draftComments
          .split('\n')
          .map((x) => x.trim())
          .filter(Boolean)
          .slice(0, 5),
        styleTags: draftTags
          .split(/[,，、\s]+/)
          .map((x) => x.trim())
          .filter(Boolean)
          .slice(0, 6),
        url: draftUrl.trim(),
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
      data-testid={`canvas-node-source-${id}`}
      className={`group relative w-[296px] rounded-2xl border bg-card/95 dark:bg-[#141722]/95 backdrop-blur-md text-card-foreground transition-all duration-200 ${
        isHighlighted
          ? 'ks-node-ai-highlight border-primary ring-2 ring-primary/50'
          : selected
          ? 'border-amber-500/80 ring-2 ring-amber-500/25 shadow-xl'
          : isUpstreamActive
          ? 'border-primary/65 ring-2 ring-primary/20 shadow-lg'
          : 'border-border/85 hover:border-amber-500/45 shadow-md hover:shadow-lg'
      }`}
    >
      <Handle type="target" position={Position.Left} className="!-left-[6px]" />

      {/* Top Accent Header */}
      <div className="px-3.5 py-2.5 border-b border-border/70 bg-gradient-to-r from-amber-500/[0.09] via-orange-500/[0.04] to-transparent rounded-t-2xl flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="w-5 h-5 rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-300 flex items-center justify-center shrink-0">
            <Lightbulb className="w-3.5 h-3.5" />
          </span>
          <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 truncate">
            {isVideoBenchmark ? '⭐ 爆款对标' : '灵感 / 对标'}
          </span>
          {platform && (
            <span className={`ks-badge border py-0 px-1.5 text-[10px] shrink-0 ${getPlatformBadgeStyle(platform)}`}>
              {platform}
            </span>
          )}
        </div>

        <div className="nodrag nopan flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
          {url && (
            <a
              href={url}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="p-1 rounded-md hover:bg-secondary text-muted-foreground hover:text-foreground"
              title="查看原内容"
            >
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onAskAiAboutNode(id);
            }}
            className="p-1 rounded-md hover:bg-primary/12 text-muted-foreground hover:text-primary"
            title="基于此灵感和 AI 聊"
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
            title="从画布移除（已自动沉淀在左侧资产库，随时可拖回）"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Cover Thumbnail */}
      {!editing && showCover && (
        <div className="relative h-28 w-full overflow-hidden bg-secondary/60 border-b border-border/60">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={coverUrl}
            alt={title}
            referrerPolicy="no-referrer"
            onError={() => setImgErr(true)}
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent pointer-events-none" />
          {isUpstreamActive && (
            <span className="absolute bottom-2 left-2.5 px-2 py-0.5 rounded-full bg-primary/90 text-white text-[10px] font-medium backdrop-blur-sm">
              正被下游参考
            </span>
          )}
        </div>
      )}

      {/* Body */}
      {editing ? (
        <div
          onClick={(e) => e.stopPropagation()}
          className="nodrag nopan nowheel p-3 space-y-2 text-xs"
        >
          <div className="grid grid-cols-3 gap-1.5">
            <input
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              placeholder="灵感或对标标题"
              className="col-span-2 ks-input py-1.5 px-2 text-xs"
            />
            <input
              value={draftPlatform}
              onChange={(e) => setDraftPlatform(e.target.value)}
              placeholder="来源平台"
              className="ks-input py-1.5 px-2 text-xs"
            />
          </div>
          <textarea
            rows={2}
            value={draftSummary}
            onChange={(e) => setDraftSummary(e.target.value)}
            placeholder="一句话核心事件或爆款亮点..."
            className="ks-input py-1.5 px-2 text-xs resize-none"
          />
          <textarea
            rows={2}
            value={draftComments}
            onChange={(e) => setDraftComments(e.target.value)}
            placeholder="网友热评（每行一条）"
            className="ks-input py-1.5 px-2 text-[11px] resize-none"
          />
          <input
            value={draftTags}
            onChange={(e) => setDraftTags(e.target.value)}
            placeholder="爆款骨架标签（顿号分隔，如：反差钩子、短平快）"
            className="ks-input py-1.5 px-2 text-[11px]"
          />
          <input
            value={draftUrl}
            onChange={(e) => setDraftUrl(e.target.value)}
            placeholder="原内容链接（可选）"
            className="ks-input py-1.5 px-2 text-[11px]"
          />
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
          <div className="text-[13px] font-semibold text-foreground leading-snug line-clamp-2">
            <ComplianceInlineText
              text={title}
              field="title"
              findings={findings}
              onReplace={(term, rep) => onReplaceComplianceTerm(id, 'title', term, rep)}
            />
          </div>

          {skeletonFormula && (
            <div className="rounded-lg bg-amber-500/10 border border-amber-500/20 px-2.5 py-1.5 text-[10.5px] font-medium text-amber-800 dark:text-amber-200 leading-snug">
              {skeletonFormula}
            </div>
          )}

          {hookSummary ? (
            <p className="text-[11.5px] text-muted-foreground leading-relaxed line-clamp-3">
              {hookSummary}
            </p>
          ) : summary ? (
            <p className="text-[11.5px] text-muted-foreground leading-relaxed line-clamp-3">
              <ComplianceInlineText
                text={summary}
                field="summary"
                findings={findings}
                onReplace={(term, rep) => onReplaceComplianceTerm(id, 'summary', term, rep)}
              />
            </p>
          ) : null}

          {hotComments.length > 0 && (
            <div className="rounded-xl bg-secondary/50 border border-border/60 px-2.5 py-1.5 space-y-1">
              {hotComments.slice(0, 2).map((c, idx) => (
                <div key={idx} className="flex items-start gap-1.5 text-[11px] text-foreground/85 leading-snug">
                  <MessageCircle className="w-3 h-3 text-amber-500 shrink-0 mt-0.5" />
                  <span className="line-clamp-2">“{c}”</span>
                </div>
              ))}
            </div>
          )}

          {styleTags.length > 0 && (
            <div className="flex flex-wrap gap-1 pt-0.5">
              {styleTags.slice(0, 4).map((tag, idx) => (
                <span
                  key={idx}
                  className="px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20 text-[10px] font-medium"
                >
                  #{tag.replace(/^#+/, '')}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      <Handle type="source" position={Position.Right} className="!-right-[6px]" />
    </div>
  );
}

export const SourceNode = memo(SourceNodeComponent);

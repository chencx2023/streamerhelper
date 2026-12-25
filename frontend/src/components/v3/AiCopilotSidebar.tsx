'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowUp,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  GitFork,
  Layers,
  Link2,
  Loader2,
  Paperclip,
  Plus,
  Sparkles,
  Square,
  Wand2,
  Wrench,
  X,
} from 'lucide-react';
import { useCopilot, CopilotMessage, CopilotToolCall } from '@/components/CopilotContext';
import { useWorkspace } from '@/components/WorkspaceContext';
import { EXAMPLE } from '@/lib/v31/types';
import { ExampleAssistant } from '../v31/Navigation';
import {
  PLATFORM_OPTIONS,
  SKILL_DISPLAY_META,
  TOOL_FRIENDLY_LABELS,
} from '@/lib/v3Types';

function renderInlineBold(text: string): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <strong key={i} className="font-semibold text-foreground">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <code key={i} className="px-1 py-0.5 rounded bg-secondary text-[11px] font-mono text-foreground">
          {part.slice(1, -1)}
        </code>
      );
    }
    return part;
  });
}

function FormattedReply({ text }: { text: string }) {
  const lines = text.split('\n');
  return (
    <div className="space-y-1.5 text-[13px] leading-[1.65] text-foreground/95 break-words">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={idx} className="h-1" />;
        if (trimmed.startsWith('### ')) {
          return (
            <h4 key={idx} className="text-[13px] font-semibold text-foreground pt-1">
              {renderInlineBold(trimmed.slice(4))}
            </h4>
          );
        }
        if (trimmed.startsWith('## ')) {
          return (
            <h3 key={idx} className="text-sm font-semibold text-foreground pt-1.5">
              {renderInlineBold(trimmed.slice(3))}
            </h3>
          );
        }
        if (/^[-*•]\s+/.test(trimmed)) {
          return (
            <div key={idx} className="flex gap-2 pl-0.5">
              <span className="text-primary mt-1.5 w-1.5 h-1.5 rounded-full bg-primary/70 shrink-0" />
              <div className="flex-1 min-w-0">{renderInlineBold(trimmed.replace(/^[-*•]\s+/, ''))}</div>
            </div>
          );
        }
        if (/^\d+[.、]\s+/.test(trimmed)) {
          const match = trimmed.match(/^(\d+[.、])\s+(.*)$/);
          if (match) {
            return (
              <div key={idx} className="flex gap-1.5 pl-0.5">
                <span className="text-primary font-semibold tabular-nums shrink-0">{match[1]}</span>
                <div className="flex-1 min-w-0">{renderInlineBold(match[2])}</div>
              </div>
            );
          }
        }
        return <p key={idx}>{renderInlineBold(line)}</p>;
      })}
    </div>
  );
}

function ToolCallCard({ tc }: { tc: CopilotToolCall }) {
  const [expanded, setExpanded] = useState(false);
  const friendlyTitle = TOOL_FRIENDLY_LABELS[tc.name] || tc.name;

  // If tool is 'skill', show the skill's Chinese display name
  let subtitle = '';
  if (tc.name === 'skill' && tc.arguments && typeof tc.arguments === 'object') {
    const skName = String((tc.arguments as Record<string, unknown>).name || '');
    subtitle = SKILL_DISPLAY_META[skName]?.title || skName;
  }

  return (
    <div className="rounded-xl border border-border/80 bg-secondary/45 overflow-hidden text-[11px]">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full px-3 py-2 flex items-center justify-between gap-2 hover:bg-secondary/75 transition-colors text-left"
      >
        <span className="flex items-center gap-2 min-w-0">
          {tc.status === 'running' ? (
            <Loader2 className="w-3.5 h-3.5 text-primary animate-spin shrink-0" />
          ) : tc.status === 'error' ? (
            <AlertCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
          ) : (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
          )}
          <Wrench className="w-3 h-3 text-muted-foreground shrink-0" />
          <span className="font-medium text-foreground truncate">{friendlyTitle}</span>
          {subtitle && (
            <span className="ks-badge bg-primary/10 text-primary py-0 px-1.5 text-[10px] shrink-0">
              {subtitle}
            </span>
          )}
        </span>
        {tc.preview && (
          expanded ? (
            <ChevronDown className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
          )
        )}
      </button>
      {expanded && tc.preview && (
        <div className="px-3 py-2 border-t border-border/70 bg-background/50 text-[10px] text-muted-foreground font-mono whitespace-pre-wrap max-h-36 overflow-y-auto">
          {tc.preview}
        </div>
      )}
    </div>
  );
}

function ReasoningBlock({ text, streaming }: { text: string; streaming?: boolean }) {
  const [open, setOpen] = useState(Boolean(streaming));
  return (
    <div className="rounded-xl border border-border/75 bg-secondary/35 overflow-hidden text-[11px]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3 py-1.5 flex items-center justify-between gap-2 text-muted-foreground hover:text-foreground transition-colors"
      >
        <span className="flex items-center gap-1.5 font-medium">
          <Brain className={`w-3.5 h-3.5 text-primary ${streaming ? 'animate-pulse' : ''}`} />
          {streaming ? '正在思考中...' : '查看思考过程'}
        </span>
        {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
      </button>
      {open && (
        <div className="px-3 py-2 border-t border-border/60 text-muted-foreground leading-relaxed whitespace-pre-wrap max-h-44 overflow-y-auto">
          {text}
        </div>
      )}
    </div>
  );
}

function MessageItem({ msg }: { msg: CopilotMessage }) {
  if (msg.role === 'user') {
    return (
      <div className="flex flex-col items-end gap-1.5">
        {msg.selectedNodeLabel && (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-500/12 text-amber-700 dark:text-amber-300 border border-amber-500/25 text-[10px] font-medium max-w-[92%] truncate">
            <Paperclip className="w-3 h-3 shrink-0" />
            <span className="truncate">{msg.selectedNodeLabel}</span>
          </span>
        )}
        {msg.refs && msg.refs.length > 0 && (
          <div className="flex flex-wrap justify-end gap-1 max-w-[92%]">
            {msg.refs.map((r) => (
              <span
                key={r.id}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-primary/10 text-primary border border-primary/20 text-[11px] max-w-[220px] truncate"
              >
                <span className="font-semibold">@</span>
                <span className="truncate">{r.title}</span>
              </span>
            ))}
          </div>
        )}
        <div className="max-w-[90%] rounded-2xl rounded-tr-md bg-primary text-primary-foreground px-3.5 py-2.5 text-[13px] leading-relaxed shadow-sm whitespace-pre-wrap break-words">
          {msg.displayText || msg.text}
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <span className="w-5 h-5 rounded-full bg-primary/15 text-primary flex items-center justify-center">
          <Sparkles className="w-3 h-3" />
        </span>
        <span className="font-medium text-foreground/85">创作助手</span>
        {msg.streaming && <span className="text-[10px] text-primary animate-pulse">回复中…</span>}
      </div>

      <div className="pl-6 space-y-2">
        {msg.reasoning && <ReasoningBlock text={msg.reasoning} streaming={msg.streaming && !msg.text} />}

        {msg.toolCalls && msg.toolCalls.length > 0 && (
          <div className="space-y-1.5">
            {msg.toolCalls.map((tc) => (
              <ToolCallCard key={tc.call_id} tc={tc} />
            ))}
          </div>
        )}

        {msg.text ? (
          <FormattedReply text={msg.text} />
        ) : msg.streaming ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground py-1">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
            <span>正在整理思路...</span>
          </div>
        ) : null}

        {msg.error && (
          <div className="rounded-xl border border-rose-500/30 bg-rose-500/8 px-3 py-2 text-xs text-rose-600 dark:text-rose-300 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{msg.error}</span>
          </div>
        )}
      </div>
    </div>
  );
}

export function AiCopilotSidebar() {
  return EXAMPLE ? <ExampleAssistant /> : <ConnectedSidebar />;
}

function ConnectedSidebar() {
  const {
    isOpen,
    closeCopilot,
    sessionId,
    graphId,
    boundGraphTitle,
    selectedNode,
    setSelectedNode,
    messages,
    streaming,
    activeSkill,
    setActiveSkill,
    attachedRefs,
    removeRef,
    sendMessage,
    startNewChat,
    forkCurrentSession,
    stopStreaming,
  } = useCopilot();

  const { activePlatform, setActivePlatform, agentHealth, llmStatus, setSettingsModalOpen } = useWorkspace();
  const [input, setInput] = useState('');
  const [skillMenuOpen, setSkillMenuOpen] = useState(false);
  const [showUpstreamDetail, setShowUpstreamDetail] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setShowUpstreamDetail(false);
  }, [selectedNode?.id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isOpen]);

  if (!isOpen) return null;

  const dshOnline = agentHealth?.status === 'ok';
  const hasKey = Boolean(agentHealth?.vault?.has_key || llmStatus?.has_key);
  const activeSkillMeta = activeSkill ? SKILL_DISPLAY_META[activeSkill] : null;
  const activePlatformObj = PLATFORM_OPTIONS.find((p) => p.code === activePlatform) || PLATFORM_OPTIONS[0];

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!input.trim() || streaming) return;
    const text = input;
    setInput('');
    void sendMessage(text);
  };

  const selectedQuickPrompts = (() => {
    if (!selectedNode) return [];
    if (selectedNode.type === 'shot') {
      return [
        { label: '改得更接地气', prompt: `请结合上游参考，把当前选中的「${selectedNode.label}」口播改得更接地气、口语化、有网感，直接更新到画布。` },
        { label: '拉一个反转 B 分支', prompt: `请从当前选中的「${selectedNode.label}」拉出一个 B 版本反转对比分支节点，方便我做 AB 对比。` },
        { label: '精简节奏', prompt: `请帮我把当前选中的「${selectedNode.label}」口播再精简 30%，去掉废话保留核心钩子，直接更新画布。` },
      ];
    }
    if (selectedNode.type === 'strategy') {
      return [
        { label: '按策略生成完整分镜', prompt: '请严格按照当前平台策略节点和已连线的上游素材，为我生成完整可开拍的分镜节点并写入画布。' },
        { label: '优化推流定位', prompt: '请帮我优化当前平台策略节点的核心主张与算法侧重，直接更新策略节点。' },
      ];
    }
    if (selectedNode.type === 'source') {
      return [
        {
          label: '保留骨架换新主题',
          prompt: `请严格沿连线读取当前选中的对标节点「${selectedNode.label}」的爆款时间轴骨架，保留它的 0~3 秒钩子和反转节奏，结合我的博主定位换成全新原创主题并调用 canvas_create_storyboard 写入画布。`,
          skill: 'style-imitation',
        },
        {
          label: '按此灵感生成分镜',
          prompt: `请以当前选中的灵感素材「${selectedNode.label}」为上游参考，结合我的目标平台生成完整可拍分镜并写入画布。`,
          skill: 'storyboard-director',
        },
      ];
    }
    return [
      { label: '把便签融入分镜', prompt: `请把当前便签「${selectedNode.label}」里的想法融入分镜脚本并更新画布。` },
    ];
  })();

  return (
    <aside
      aria-label="右侧 AI 副驾驶"
      className="ks-animate-in fixed inset-y-0 right-0 z-50 w-full max-w-[380px] lg:relative lg:inset-auto lg:z-50 lg:w-[348px] xl:w-[376px] lg:shrink-0 h-screen bg-card/95 backdrop-blur-xl border-l border-border/85 flex flex-col shadow-2xl lg:shadow-none"
    >
      {/* Top Bar */}
      <div className="px-4 h-14 border-b border-border/80 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-7 h-7 rounded-xl bg-primary/12 text-primary flex items-center justify-center shrink-0">
            <Sparkles className="w-3.5 h-3.5" />
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[13px] font-semibold text-foreground truncate">AI 创作副驾驶</span>
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  dshOnline && hasKey ? 'bg-emerald-500 ks-pulse-dot' : 'bg-amber-500'
                }`}
                title={dshOnline && hasKey ? 'DeepSeek 实时引擎在线' : '请检查模型密钥或引擎状态'}
              />
            </div>
            <div className="text-[10px] text-muted-foreground truncate">
              {activePlatformObj.label}
              {agentHealth?.vault?.model_name ? ` · ${agentHealth.vault.model_name}` : ''}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {sessionId && (
            <button
              type="button"
              onClick={() => void forkCurrentSession()}
              className="ks-btn-ghost p-1.5 rounded-lg"
              title="从此处分叉一条新思路"
              aria-label="创建思路分支"
            >
              <GitFork className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={startNewChat}
            className="ks-btn-ghost p-1.5 rounded-lg"
            title="开启新对话"
            aria-label="开启新对话"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={closeCopilot}
            className="ks-btn-ghost p-1.5 rounded-lg"
            title="收起副驾驶"
            aria-label="收起副驾驶"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Bound Canvas Context Strip */}
      {graphId && (
        <div className="px-4 py-2 border-b border-border/70 bg-primary/[0.04] flex items-center justify-between gap-2 text-[11px]">
          <span className="flex items-center gap-1.5 text-foreground/90 min-w-0">
            <Layers className="w-3.5 h-3.5 text-primary shrink-0" />
            <span className="truncate">同步画布：{boundGraphTitle || '当前画布'}</span>
          </span>
          <Link
            href={`/canvas?id=${encodeURIComponent(graphId)}`}
            className="text-primary font-medium hover:underline shrink-0"
          >
            去画布
          </Link>
        </div>
      )}

      {/* Missing API Key Banner */}
      {!hasKey && (
        <div className="mx-3 mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300 flex items-center justify-between gap-2">
          <span>尚未配置模型 API Key</span>
          <button
            type="button"
            onClick={() => setSettingsModalOpen(true)}
            className="font-semibold underline shrink-0"
          >
            去配置
          </button>
        </div>
      )}

      {/* Message Stream */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-5">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-3 space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center">
              <Sparkles className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <div className="text-sm font-semibold text-foreground">随时聊你的创作想法</div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                我会先用 1~2 个问题帮你把模糊灵感聊清楚，再结合平台推流直接搭出可拍分镜。
              </p>
            </div>
            <div className="w-full space-y-1.5 pt-1">
              {[
                '我想做一条 45 秒职场避坑视频，但还没定开头',
                '帮我翻翻今天 B 站有没有适合新号的低粉爆款',
                '把“普通人租房省钱”改成小红书高收藏图文结构',
              ].map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => void sendMessage(q)}
                  className="w-full text-left px-3 py-2 rounded-xl border border-border/80 bg-secondary/40 hover:bg-secondary/80 text-xs text-foreground/90 transition-colors"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => <MessageItem key={m.id} msg={m} />)
        )}
        <div ref={bottomRef} />
      </div>

      {/* Bottom Composer */}
      <div className="p-3 border-t border-border/80 bg-card/80 space-y-2 shrink-0">
        {/* Selected Canvas Node Context Chip */}
        {selectedNode && graphId && (
          <div className="rounded-xl border border-primary/25 bg-primary/[0.06] px-2.5 py-2 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0 text-[11px] font-medium text-primary">
                <Paperclip className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">当前选中：{selectedNode.label}</span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {selectedNode.upstreamContext.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowUpstreamDetail((v) => !v)}
                    className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-card/80 border border-primary/20 text-[10px] text-primary hover:bg-primary/10 transition-colors"
                    title="查看连线上游参考上下文"
                  >
                    <Link2 className="w-2.5 h-2.5" />
                    <span>{selectedNode.upstreamContext.length} 上游</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedNode(null)}
                  className="p-0.5 rounded hover:bg-primary/15 text-primary/70 hover:text-primary"
                  title="取消选中节点"
                  aria-label="取消选中节点"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>

            {showUpstreamDetail && selectedNode.upstreamContext.length > 0 && (
              <div className="rounded-lg bg-card/85 border border-border/70 px-2 py-1.5 space-y-1 max-h-28 overflow-y-auto">
                <div className="text-[10px] font-medium text-muted-foreground">已沿连线携带的上游参考：</div>
                {selectedNode.upstreamContext.map((u) => (
                  <div key={`${u.node_id}_${u.depth}`} className="text-[10px] text-foreground/85 truncate">
                    <span className="text-primary font-medium">{u.label || u.node_id}</span>
                    {u.summary ? <span className="text-muted-foreground"> · {u.summary}</span> : null}
                  </div>
                ))}
              </div>
            )}

            {selectedQuickPrompts.length > 0 && !streaming && (
              <div className="flex flex-wrap gap-1">
                {selectedQuickPrompts.map((qp) => (
                  <button
                    key={qp.label}
                    type="button"
                    onClick={() =>
                      void sendMessage(qp.prompt, {
                        skill: ('skill' in qp && qp.skill) ? qp.skill : 'storyboard-director',
                      })
                    }
                    className="px-2 py-0.5 rounded-full bg-card/90 border border-border/80 hover:border-primary/45 hover:text-primary text-[10px] text-foreground/85 transition-colors"
                  >
                    {qp.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Attached @ refs */}
        {attachedRefs.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {attachedRefs.map((r) => (
              <span
                key={r.id}
                className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-lg bg-primary/10 text-primary border border-primary/20 text-[11px] max-w-full"
              >
                <span className="font-semibold">@</span>
                <span className="truncate max-w-[180px]">{r.title}</span>
                <button
                  type="button"
                  onClick={() => removeRef(r.id)}
                  className="p-0.5 hover:bg-primary/15 rounded"
                  aria-label="移除引用"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}

        {/* Quick Mode Row */}
        <div className="flex items-center justify-between gap-2 relative">
          <div className="flex items-center gap-1">
            {PLATFORM_OPTIONS.map((p) => (
              <button
                key={p.code}
                type="button"
                onClick={() => setActivePlatform(p.code)}
                className={`px-2 py-0.5 rounded-md text-[11px] transition-colors ${
                  activePlatform === p.code
                    ? 'bg-primary/12 text-primary font-medium'
                    : 'text-muted-foreground hover:text-foreground hover:bg-secondary/70'
                }`}
              >
                {p.shortLabel}
              </button>
            ))}
          </div>

          <div className="relative">
            <button
              type="button"
              onClick={() => setSkillMenuOpen((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] border transition-colors ${
                activeSkillMeta
                  ? 'bg-primary/10 text-primary border-primary/25 font-medium'
                  : 'border-border/80 text-muted-foreground hover:text-foreground'
              }`}
            >
              <Wand2 className="w-3 h-3" />
              <span>{activeSkillMeta ? activeSkillMeta.shortTitle : '自动技能'}</span>
              <ChevronDown className="w-3 h-3" />
            </button>
            {skillMenuOpen && (
              <div className="absolute right-0 bottom-8 z-50 w-56 rounded-xl border border-border bg-card shadow-xl p-1.5 space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setActiveSkill('');
                    setSkillMenuOpen(false);
                  }}
                  className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs ${
                    !activeSkill ? 'bg-primary/10 text-primary font-medium' : 'hover:bg-secondary/70'
                  }`}
                >
                  自动判断技能（推荐）
                </button>
                {Object.values(SKILL_DISPLAY_META).map((sk) => (
                  <button
                    key={sk.id}
                    type="button"
                    onClick={() => {
                      setActiveSkill(sk.id);
                      setSkillMenuOpen(false);
                    }}
                    className={`w-full text-left px-2.5 py-1.5 rounded-lg text-xs ${
                      activeSkill === sk.id ? 'bg-primary/10 text-primary font-medium' : 'hover:bg-secondary/70'
                    }`}
                  >
                    <div>{sk.title}</div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="relative">
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder={
              selectedNode && graphId
                ? `针对「${selectedNode.label}」提要求，Enter 发送...`
                : '继续和副驾驶聊，Enter 发送...'
            }
            className="w-full rounded-xl border border-input bg-background/80 pl-3 pr-11 py-2.5 text-xs text-foreground placeholder:text-muted-foreground/75 focus:bg-card focus:border-primary/60 focus:outline-none focus:ring-2 focus:ring-ring/20 resize-none"
          />
          {streaming ? (
            <button
              type="button"
              onClick={stopStreaming}
              className="absolute right-2 bottom-2.5 w-7 h-7 rounded-lg bg-rose-500 text-white flex items-center justify-center hover:brightness-105 transition"
              title="停止回复"
              aria-label="停止回复"
            >
              <Square className="w-3 h-3 fill-current" />
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              className="absolute right-2 bottom-2.5 w-7 h-7 rounded-lg bg-primary text-primary-foreground flex items-center justify-center disabled:opacity-35 hover:brightness-105 transition"
              title="发送"
              aria-label="发送"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
          )}
        </form>
      </div>
    </aside>
  );
}

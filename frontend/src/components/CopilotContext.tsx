'use client';

import { EXAMPLE } from '@/lib/v31/types';

import React, { createContext, useCallback, useContext, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiFetch } from '@/lib/api';
import { useWorkspace } from '@/components/WorkspaceContext';
import {
  CanvasGraphDetail,
  CanvasGraphSummary,
  PlatformCode,
  RichSignalItem,
  SelectedCanvasNode,
  platformCodeToCn,
} from '@/lib/v3Types';

export interface CopilotToolCall {
  call_id: string;
  name: string;
  arguments?: Record<string, unknown> | string;
  status: 'running' | 'done' | 'error';
  preview?: string;
}

export interface CopilotMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  displayText?: string;
  reasoning?: string;
  toolCalls?: CopilotToolCall[];
  refs?: AttachedRef[];
  selectedNodeLabel?: string;
  skill?: string;
  streaming?: boolean;
  error?: string;
  timestamp: string;
}

export interface AttachedRef {
  id: string;
  kind: 'hotspot' | 'url' | 'note';
  title: string;
  platform?: string;
  summary?: string;
  url?: string;
  signalId?: string;
  coverUrl?: string;
  hotComments?: string[];
}

export interface SendMessageOptions {
  platform?: PlatformCode;
  skill?: string;
  graphId?: string | null;
  openCanvas?: boolean;
  canvasTitle?: string;
  refs?: AttachedRef[];
  selectedNodeId?: string;
}

interface CopilotContextValue {
  isOpen: boolean;
  openCopilot: () => void;
  closeCopilot: () => void;
  toggleCopilot: () => void;
  sessionId: string;
  graphId: string | null;
  boundGraphTitle: string;
  selectedNode: SelectedCanvasNode | null;
  setSelectedNode: (node: SelectedCanvasNode | null) => void;
  lastComplianceToolTick: number;
  lastCanvasToolTick: number;
  messages: CopilotMessage[];
  streaming: boolean;
  activeSkill: string;
  setActiveSkill: (skill: string) => void;
  attachedRefs: AttachedRef[];
  addRef: (ref: AttachedRef) => void;
  removeRef: (id: string) => void;
  clearRefs: () => void;
  sendMessage: (text: string, options?: SendMessageOptions) => Promise<void>;
  citeHotspotToChat: (signal: RichSignalItem, autoPrompt?: string) => void;
  startCanvasFromHotspot: (signal: RichSignalItem, angleHook?: string) => Promise<void>;
  loadCanvasSession: (graph: CanvasGraphSummary, options?: { forceReload?: boolean; openPanel?: boolean }) => Promise<void>;
  bindCanvas: (graph: { id: string; title: string; dsh_session_id?: string }) => void;
  startNewChat: () => void;
  forkCurrentSession: () => Promise<void>;
  stopStreaming: () => void;
}

const CopilotContext = createContext<CopilotContextValue | null>(null);

function genMsgId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function buildAugmentedPrompt(userText: string, refs: AttachedRef[]): string {
  if (!refs || refs.length === 0) return userText;
  const refLines = refs.map((r) => {
    if (r.kind === 'hotspot') {
      const commentsStr = r.hotComments && r.hotComments.length > 0 ? `；高赞热评：${r.hotComments.slice(0, 2).join(' / ')}` : '';
      return `- [引用热点 signal_id=${r.signalId || r.id}｜${r.platform || '全网'}] 《${r.title}》${r.summary ? `：${r.summary}` : ''}${commentsStr}`;
    }
    if (r.kind === 'url') {
      return `- [参考链接] ${r.title} (${r.url || ''})${r.summary ? `：${r.summary}` : ''}`;
    }
    return `- [参考素材] ${r.title}${r.summary ? `：${r.summary}` : ''}`;
  });
  return `【我引用的参考内容】\n${refLines.join('\n')}\n\n【我的需求】\n${userText}`;
}

export function CopilotProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const {
    activeProjectId,
    activeAccountId,
    activePlatform,
    refreshCanvases,
    refreshCreatorMemory,
    toast,
  } = useWorkspace();

  const [isOpen, setIsOpen] = useState(false);
  const [sessionId, setSessionId] = useState('');
  const [graphId, setGraphId] = useState<string | null>(null);
  const [boundGraphTitle, setBoundGraphTitle] = useState('');
  const [selectedNode, setSelectedNode] = useState<SelectedCanvasNode | null>(null);
  const [lastComplianceToolTick, setLastComplianceToolTick] = useState(0);
  const [lastCanvasToolTick, setLastCanvasToolTick] = useState(0);
  const [messages, setMessages] = useState<CopilotMessage[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [activeSkill, setActiveSkill] = useState('');
  const [attachedRefs, setAttachedRefs] = useState<AttachedRef[]>([]);

  const abortRef = useRef<AbortController | null>(null);
  const graphIdRef = useRef<string | null>(null);
  const streamingRef = useRef<boolean>(false);
  const messagesCountRef = useRef<number>(0);

  graphIdRef.current = graphId;
  streamingRef.current = streaming;
  messagesCountRef.current = messages.length;

  const openCopilot = useCallback(() => setIsOpen(true), []);
  const closeCopilot = useCallback(() => setIsOpen(false), []);
  const toggleCopilot = useCallback(() => setIsOpen((v) => !v), []);

  const addRef = useCallback((ref: AttachedRef) => {
    setAttachedRefs((prev) => {
      if (prev.some((x) => x.id === ref.id)) return prev;
      return [...prev.slice(-4), ref];
    });
  }, []);

  const removeRef = useCallback((id: string) => {
    setAttachedRefs((prev) => prev.filter((x) => x.id !== id));
  }, []);

  const clearRefs = useCallback(() => setAttachedRefs([]), []);

  const stopStreaming = useCallback(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setStreaming(false);
    setMessages((prev) => prev.map((m) => (m.streaming ? { ...m, streaming: false } : m)));
  }, []);

  const startNewChat = useCallback(() => {
    stopStreaming();
    setSessionId('');
    setGraphId(null);
    setBoundGraphTitle('');
    setSelectedNode(null);
    setMessages([]);
    setActiveSkill('');
  }, [stopStreaming]);

  const bindCanvas = useCallback((graph: { id: string; title: string; dsh_session_id?: string }) => {
    setGraphId(graph.id);
    setBoundGraphTitle(graph.title);
    if (graph.dsh_session_id) {
      setSessionId(graph.dsh_session_id);
    }
  }, []);

  const loadCanvasSession = useCallback(
    async (graph: CanvasGraphSummary, options?: { forceReload?: boolean; openPanel?: boolean }) => {
      const sameGraph = graphIdRef.current === graph.id;
      const shouldOpen = options?.openPanel !== false;
      if (shouldOpen) {
        setIsOpen(true);
      }
      setBoundGraphTitle(graph.title);

      // Avoid interrupting an active live stream or wiping freshly started messages for the same canvas
      if (sameGraph && !options?.forceReload && (streamingRef.current || messagesCountRef.current > 0)) {
        if (graph.dsh_session_id) {
          setSessionId(graph.dsh_session_id);
        }
        return;
      }

      stopStreaming();
      setGraphId(graph.id);
      if (!sameGraph) {
        setSelectedNode(null);
      }
      if (!graph.dsh_session_id) {
        setSessionId('');
        setMessages([]);
        return;
      }
      setSessionId(graph.dsh_session_id);
      try {
        const res = await apiFetch<{
          session_id: string;
          messages: Array<{
            seq: number;
            role: string;
            text?: string;
            tool_calls?: Array<{ id?: string; name?: string; arguments?: Record<string, unknown> }>;
            call_id?: string;
            name?: string;
            is_error?: boolean;
            preview?: string;
            time?: string;
          }>;
        }>(`/api/agent/sessions/${encodeURIComponent(graph.dsh_session_id)}/messages`);

        const mapped: CopilotMessage[] = [];
        const toolResultByCallId = new Map<string, { is_error: boolean; preview: string }>();
        for (const item of res.messages || []) {
          if (item.role === 'tool' && item.call_id) {
            toolResultByCallId.set(item.call_id, {
              is_error: Boolean(item.is_error),
              preview: item.preview || '',
            });
          }
        }
        for (const item of res.messages || []) {
          if (item.role === 'user' && item.text) {
            const cleanText = item.text.replace(/^\[请优先加载并使用技能 "[^"]+"\]\n?/, '');
            mapped.push({
              id: `hist_u_${item.seq}`,
              role: 'user',
              text: cleanText,
              displayText: cleanText,
              timestamp: item.time || new Date().toISOString(),
            });
          } else if (item.role === 'assistant') {
            const calls: CopilotToolCall[] = (item.tool_calls || []).map((tc, idx) => {
              const cid = tc.id || `tc_${item.seq}_${idx}`;
              const tr = toolResultByCallId.get(cid);
              return {
                call_id: cid,
                name: tc.name || 'tool',
                arguments: tc.arguments,
                status: tr ? (tr.is_error ? 'error' : 'done') : 'done',
                preview: tr?.preview,
              };
            });
            if (item.text || calls.length > 0) {
              mapped.push({
                id: `hist_a_${item.seq}`,
                role: 'assistant',
                text: item.text || '',
                toolCalls: calls,
                timestamp: item.time || new Date().toISOString(),
              });
            }
          }
        }
        setMessages(mapped);
      } catch {
        setMessages([]);
      }
    },
    [stopStreaming]
  );

  const sendMessage = useCallback(
    async (rawText: string, options?: SendMessageOptions) => {
      if (EXAMPLE) return;
      const trimmed = rawText.trim();
      if (!trimmed || !activeProjectId) return;
      if (streaming) {
        stopStreaming();
      }

      const usePlatform = options?.platform || activePlatform;
      const useSkill = options?.skill !== undefined ? options.skill : activeSkill;
      const useRefs = options?.refs !== undefined ? options.refs : attachedRefs;
      const effectiveSelectedNodeId =
        options?.selectedNodeId !== undefined
          ? options.selectedNodeId
          : selectedNode?.id || '';
      const effectiveSelectedNodeLabel =
        effectiveSelectedNodeId && selectedNode?.id === effectiveSelectedNodeId
          ? selectedNode.label
          : undefined;

      setIsOpen(true);

      let targetGraphId = options?.graphId !== undefined ? options.graphId : graphId;
      let targetSessionId = sessionId;

      // If openCanvas is requested and we don't have a graph yet, create a real canvas graph first!
      if (options?.openCanvas && !targetGraphId) {
        try {
          const initialNodes = useRefs
            .filter((r) => r.kind === 'hotspot' || r.kind === 'url')
            .slice(0, 2)
            .map((r, idx) => ({
              id: `node_src_${idx + 1}`,
              type: 'source',
              position: { x: 40, y: 120 + idx * 240 },
              data: {
                title: r.title,
                platform: r.platform || platformCodeToCn(usePlatform),
                coverUrl: r.coverUrl || '',
                summary: r.summary || '',
                hotComments: r.hotComments || [],
                url: r.url || '',
              },
            }));

          const titleSeed =
            options.canvasTitle ||
            (useRefs[0]?.title ? useRefs[0].title.slice(0, 32) : trimmed.slice(0, 26)) ||
            '未命名创作画布';

          const created = await apiFetch<CanvasGraphDetail>(`/api/projects/${activeProjectId}/canvases`, {
            method: 'POST',
            body: JSON.stringify({
              title: titleSeed,
              platform: usePlatform,
              account_id: activeAccountId || null,
              nodes: initialNodes,
              edges: [],
            }),
          });
          targetGraphId = created.id;
          targetSessionId = '';
          setGraphId(created.id);
          setBoundGraphTitle(created.title);
          setSessionId('');
          void refreshCanvases();
          router.push(`/canvas?id=${encodeURIComponent(created.id)}`);
        } catch (err) {
          toast(err instanceof Error ? err.message : '创建画布失败', 'error');
        }
      }

      const userMsgId = genMsgId('u');
      const assistantMsgId = genMsgId('a');
      const fullPrompt = buildAugmentedPrompt(trimmed, useRefs);

      setMessages((prev) => [
        ...prev,
        {
          id: userMsgId,
          role: 'user',
          text: fullPrompt,
          displayText: trimmed,
          refs: useRefs.length > 0 ? [...useRefs] : undefined,
          selectedNodeLabel: effectiveSelectedNodeLabel,
          skill: useSkill || undefined,
          timestamp: new Date().toISOString(),
        },
        {
          id: assistantMsgId,
          role: 'assistant',
          text: '',
          reasoning: '',
          toolCalls: [],
          streaming: true,
          timestamp: new Date().toISOString(),
        },
      ]);

      if (options?.refs === undefined && attachedRefs.length > 0) {
        setAttachedRefs([]);
      }

      setStreaming(true);
      const controller = new AbortController();
      abortRef.current = controller;

      let touchedCanvas = false;
      let touchedMemory = false;
      let touchedCompliance = false;

      try {
        const resp = await fetch('/api/agent/chat/stream', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'text/event-stream',
          },
          body: JSON.stringify({
            message: fullPrompt,
            project_id: activeProjectId,
            graph_id: targetGraphId || null,
            account_id: activeAccountId || null,
            session_id: targetSessionId || null,
            platform: usePlatform,
            selected_node_id: effectiveSelectedNodeId || null,
            active_skill: useSkill || null,
          }),
          signal: controller.signal,
        });

        if (!resp.ok || !resp.body) {
          let errText = `对话请求失败 (${resp.status})`;
          try {
            const j = await resp.json();
            if (j?.detail) errText = String(j.detail);
          } catch {
            // ignore
          }
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId ? { ...m, streaming: false, error: errText } : m
            )
          );
          setStreaming(false);
          return;
        }

        const reader = resp.body.getReader();
        const decoder = new TextDecoder('utf-8');
        let buffer = '';

        const handleEvent = (evName: string, dataStr: string) => {
          if (!dataStr) return;
          let payload: Record<string, unknown> = {};
          try {
            payload = JSON.parse(dataStr);
          } catch {
            return;
          }

          if (evName === 'session') {
            const sid = String(payload.session_id || '');
            if (sid) setSessionId(sid);
          } else if (evName === 'reasoning_delta') {
            const delta = String(payload.delta || '');
            if (delta) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId ? { ...m, reasoning: (m.reasoning || '') + delta } : m
                )
              );
            }
          } else if (evName === 'text_delta') {
            const delta = String(payload.delta || '');
            if (delta) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantMsgId ? { ...m, text: m.text + delta } : m
                )
              );
            }
          } else if (evName === 'tool_call') {
            const name = String(payload.name || 'tool');
            const callId = String(payload.call_id || genMsgId('tc'));
            if (name.startsWith('canvas_')) touchedCanvas = true;
            if (name.includes('creator_remember')) touchedMemory = true;
            if (name === 'script_compliance_check') touchedCompliance = true;
            setMessages((prev) =>
              prev.map((m) => {
                if (m.id !== assistantMsgId) return m;
                const prevCalls = m.toolCalls || [];
                return {
                  ...m,
                  toolCalls: [
                    ...prevCalls,
                    {
                      call_id: callId,
                      name,
                      arguments: payload.arguments as Record<string, unknown> | string | undefined,
                      status: 'running',
                    },
                  ],
                };
              })
            );
          } else if (evName === 'tool_result') {
            const callId = String(payload.call_id || '');
            const isErr = Boolean(payload.is_error);
            const preview = String(payload.preview || '');
            setMessages((prev) =>
              prev.map((m) => {
                if (m.id !== assistantMsgId) return m;
                const nextCalls = (m.toolCalls || []).map((tc) =>
                  tc.call_id === callId || (!callId && tc.name === payload.name && tc.status === 'running')
                    ? { ...tc, status: (isErr ? 'error' : 'done') as 'error' | 'done', preview }
                    : tc
                );
                return { ...m, toolCalls: nextCalls };
              })
            );
          } else if (evName === 'error') {
            const msg = String(payload.message || 'AI 对话发生异常');
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, streaming: false, error: msg } : m
              )
            );
          } else if (evName === 'done') {
            const finalText = String(payload.final_text || '');
            const sid = String(payload.session_id || '');
            if (sid) setSessionId(sid);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? { ...m, text: m.text || finalText, streaming: false }
                  : m
              )
            );
          }
        };

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split(/\r?\n\r?\n/);
          buffer = frames.pop() || '';
          for (const frame of frames) {
            let evName = 'message';
            const dataLines: string[] = [];
            for (const line of frame.split(/\r?\n/)) {
              if (line.startsWith('event:')) {
                evName = line.slice(6).trim();
              } else if (line.startsWith('data:')) {
                dataLines.push(line.slice(5).trim());
              }
            }
            if (dataLines.length > 0) {
              handleEvent(evName, dataLines.join('\n'));
            }
          }
        }
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId
                ? { ...m, streaming: false, error: err instanceof Error ? err.message : '流式连接中断' }
                : m
            )
          );
        }
      } finally {
        abortRef.current = null;
        setStreaming(false);
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantMsgId ? { ...m, streaming: false } : m))
        );
        if (touchedCanvas) {
          setLastCanvasToolTick((t) => t + 1);
          void refreshCanvases();
        }
        if (touchedCompliance) {
          setLastComplianceToolTick((t) => t + 1);
        }
        if (touchedMemory) void refreshCreatorMemory();
      }
    },
    [
      activeProjectId,
      activeAccountId,
      activePlatform,
      activeSkill,
      attachedRefs,
      graphId,
      selectedNode,
      sessionId,
      streaming,
      stopStreaming,
      refreshCanvases,
      refreshCreatorMemory,
      router,
      toast,
    ]
  );

  const citeHotspotToChat = useCallback(
    (signal: RichSignalItem, autoPrompt?: string) => {
      const ref: AttachedRef = {
        id: `hotspot_${signal.id}`,
        kind: 'hotspot',
        signalId: signal.id,
        title: signal.raw_title,
        platform: signal.platform,
        summary: signal.summary_one_liner || signal.clean_excerpt,
        url: signal.canonical_url,
        coverUrl: signal.cover_url,
        hotComments: (signal.hot_comments || []).slice(0, 3).map((c) => c.text),
      };
      if (autoPrompt) {
        void sendMessage(autoPrompt, { refs: [ref], skill: 'idea-clarifier' });
      } else {
        addRef(ref);
        setIsOpen(true);
      }
    },
    [addRef, sendMessage]
  );

  const startCanvasFromHotspot = useCallback(
    async (signal: RichSignalItem, angleHook?: string) => {
      const ref: AttachedRef = {
        id: `hotspot_${signal.id}`,
        kind: 'hotspot',
        signalId: signal.id,
        title: signal.raw_title,
        platform: signal.platform,
        summary: signal.summary_one_liner || signal.clean_excerpt,
        url: signal.canonical_url,
        coverUrl: signal.cover_url,
        hotComments: (signal.hot_comments || []).slice(0, 3).map((c) => c.text),
      };
      const prompt = angleHook
        ? `我想借这个热点直接开拍，采用这个切入角度：「${angleHook}」。请结合我当前选择的平台直接帮我搭出可实拍的分镜节点并写入画布。`
        : `我想借「${signal.raw_title}」这条热点直接开拍，请结合网友高赞共鸣和我当前平台，先帮我快速定好切入角度并生成分镜节点写入画布。`;
      await sendMessage(prompt, {
        refs: [ref],
        skill: 'storyboard-director',
        openCanvas: true,
        graphId: null,
        canvasTitle: signal.raw_title.slice(0, 32),
      });
    },
    [sendMessage]
  );

  const forkCurrentSession = useCallback(async () => {
    if (!sessionId || !activeProjectId) return;
    try {
      const res = await apiFetch<{ session_id: string; graph_id?: string }>(
        `/api/agent/sessions/${encodeURIComponent(sessionId)}/fork`,
        {
          method: 'POST',
          body: JSON.stringify({
            project_id: activeProjectId,
            graph_id: graphId,
            account_id: activeAccountId || null,
            platform: activePlatform,
            clone_canvas: Boolean(graphId),
          }),
        }
      );
      setSessionId(res.session_id);
      if (res.graph_id && res.graph_id !== graphId) {
        setGraphId(res.graph_id);
        setBoundGraphTitle((prev) => `${prev || '画布'}（分支）`);
        void refreshCanvases();
        router.push(`/canvas?id=${encodeURIComponent(res.graph_id)}`);
      }
      toast('已从当前对话位置创建分支思路，可放心尝试新角度', 'success');
    } catch (err) {
      toast(err instanceof Error ? err.message : '创建分支失败', 'error');
    }
  }, [sessionId, activeProjectId, graphId, activeAccountId, activePlatform, refreshCanvases, router, toast]);

  return (
    <CopilotContext.Provider
      value={{
        isOpen,
        openCopilot,
        closeCopilot,
        toggleCopilot,
        sessionId,
        graphId,
        boundGraphTitle,
        selectedNode,
        setSelectedNode,
        lastComplianceToolTick,
        lastCanvasToolTick,
        messages,
        streaming,
        activeSkill,
        setActiveSkill,
        attachedRefs,
        addRef,
        removeRef,
        clearRefs,
        sendMessage,
        citeHotspotToChat,
        startCanvasFromHotspot,
        loadCanvasSession,
        bindCanvas,
        startNewChat,
        forkCurrentSession,
        stopStreaming,
      }}
    >
      {children}
    </CopilotContext.Provider>
  );
}

export function useCopilot() {
  const ctx = useContext(CopilotContext);
  if (!ctx) throw new Error('useCopilot must be used inside CopilotProvider');
  return ctx;
}

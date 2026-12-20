'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  Background,
  BackgroundVariant,
  Connection,
  Edge,
  MiniMap,
  Node,
  ReactFlow,
  ReactFlowProvider,
  addEdge,
  useEdgesState,
  useNodesState,
  useReactFlow,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  Archive,
  CalendarPlus,
  ChevronDown,
  Clapperboard,
  Download,
  FileSpreadsheet,
  FileText,
  Film,
  LayoutGrid,
  Lightbulb,
  Loader2,
  Map as MapIcon,
  Maximize,
  MessageSquareText,
  Minus,
  Palette,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  StickyNote,
  Target,
} from 'lucide-react';
import { useWorkspace } from '@/components/WorkspaceContext';
import { useCopilot } from '@/components/CopilotContext';
import { apiFetch } from '@/lib/api';
import {
  CanvasEdge,
  CanvasGraphDetail,
  CanvasNode,
  ComplianceFinding,
  ComplianceReport,
  PLATFORM_OPTIONS,
  PLATFORM_STRATEGY_PRESETS,
  PlatformCode,
  cnToPlatformCode,
  platformCodeToCn,
} from '@/lib/v3Types';
import { CanvasActionsProvider } from '@/components/canvas/CanvasActionsContext';
import { SourceNode } from '@/components/canvas/nodes/SourceNode';
import { StrategyNode } from '@/components/canvas/nodes/StrategyNode';
import { ShotNode } from '@/components/canvas/nodes/ShotNode';
import { NoteNode } from '@/components/canvas/nodes/NoteNode';
import { ReferenceEdge } from '@/components/canvas/ReferenceEdge';
import {
  buildStoryboardCsv,
  buildStoryboardMarkdown,
  computeDagreLayout,
  formatSelectedCanvasNode,
} from '@/components/canvas/layout';
import {
  ASSET_DRAG_MIME,
  DraggableAssetPayload,
  ProjectAssetDrawer,
} from '@/components/canvas/ProjectAssetDrawer';
import { CompliancePopover } from '@/components/canvas/CompliancePopover';
import { TeleprompterModal } from '@/components/canvas/TeleprompterModal';

const NODE_TYPES = {
  source: SourceNode,
  strategy: StrategyNode,
  shot: ShotNode,
  note: NoteNode,
};

const EDGE_TYPES = {
  reference: ReferenceEdge,
};

function toFlowNodes(nodes: CanvasNode[]): Node[] {
  return nodes.map((n) => ({
    id: n.id,
    type: n.type || 'note',
    position: {
      x: Number(n.position?.x ?? 100),
      y: Number(n.position?.y ?? 140),
    },
    data: { ...(n.data || {}) },
  }));
}

function toFlowEdges(edges: CanvasEdge[]): Edge[] {
  return edges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    label: e.label,
    type: 'reference',
    animated: Boolean(e.animated),
  }));
}

function fromFlowNodes(nodes: Node[]): CanvasNode[] {
  return nodes.map((n) => ({
    id: n.id,
    type: n.type || 'note',
    position: {
      x: Math.round(n.position.x),
      y: Math.round(n.position.y),
    },
    data: (n.data || {}) as Record<string, unknown>,
  }));
}

function fromFlowEdges(edges: Edge[]): CanvasEdge[] {
  return edges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    label: typeof e.label === 'string' ? e.label : undefined,
    type: 'reference',
    animated: Boolean(e.animated),
  }));
}

function CanvasWorkspaceInner() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const requestedId = searchParams.get('id') || '';

  const {
    activeProjectId,
    activeAccountId,
    activePlatform,
    setActivePlatform,
    canvases,
    refreshCanvases,
    refreshCreatorMemory,
    toast,
  } = useWorkspace();

  const {
    isOpen: copilotOpen,
    openCopilot,
    loadCanvasSession,
    bindCanvas,
    selectedNode,
    setSelectedNode,
    lastCanvasToolTick,
    lastComplianceToolTick,
    sendMessage,
  } = useCopilot();

  const { fitView, zoomIn, zoomOut, setCenter, screenToFlowPosition } = useReactFlow();

  const [graph, setGraph] = useState<CanvasGraphDetail | null>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [loading, setLoading] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [zoomPct, setZoomPct] = useState(100);

  // Interactive studio UI state
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [highlightedIds, setHighlightedIds] = useState<Set<string>>(new Set());
  const [assetDrawerOpen, setAssetDrawerOpen] = useState(false);
  const [assetRefreshToken, setAssetRefreshToken] = useState(0);
  const [showMiniMap, setShowMiniMap] = useState(true);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [schedulePopoverOpen, setSchedulePopoverOpen] = useState(false);
  const [scheduleDate, setScheduleDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [scheduleStatus, setScheduleStatus] = useState<'idea' | 'to_shoot'>('to_shoot');
  const [schedulingCalendar, setSchedulingCalendar] = useState(false);

  // Compliance & Teleprompter
  const [complianceReport, setComplianceReport] = useState<ComplianceReport | null>(null);
  const [complianceOpen, setComplianceOpen] = useState(false);
  const [checkingCompliance, setCheckingCompliance] = useState(false);
  const [teleprompterOpen, setTeleprompterOpen] = useState(false);

  // Refs for stable SSE callbacks & race protection
  const graphRef = useRef<CanvasGraphDetail | null>(null);
  const nodesRef = useRef<Node[]>([]);
  const edgesRef = useRef<Edge[]>([]);
  const selectedNodeIdRef = useRef<string | null>(null);
  const lastVersionRef = useRef<number>(0);
  const loadedGraphIdRef = useRef<string>('');
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  graphRef.current = graph;
  nodesRef.current = nodes;
  edgesRef.current = edges;
  selectedNodeIdRef.current = selectedNodeId;

  const applyServerGraph = useCallback(
    (detail: CanvasGraphDetail, options?: { fit?: boolean; syncSession?: boolean }) => {
      setGraph(detail);
      setTitleDraft(detail.title);
      lastVersionRef.current = detail.version || 0;
      setNodes(toFlowNodes(detail.nodes || []));
      setEdges(toFlowEdges(detail.edges || []));

      // Sync currently selected node's refreshed upstream_context to Copilot
      const curSelId = selectedNodeIdRef.current;
      if (curSelId) {
        const matched = (detail.nodes || []).find((n) => n.id === curSelId);
        if (matched) {
          setSelectedNode(formatSelectedCanvasNode(matched));
        } else {
          setSelectedNodeId(null);
          setSelectedNode(null);
        }
      }

      if (options?.syncSession) {
        void loadCanvasSession(detail, { openPanel: true });
      } else {
        bindCanvas(detail);
      }

      if (options?.fit && (detail.nodes || []).length > 0) {
        requestAnimationFrame(() => {
          setTimeout(() => {
            void fitView({ padding: 0.16, duration: 380, maxZoom: 1.05 });
          }, 60);
        });
      }
    },
    [bindCanvas, fitView, loadCanvasSession, setEdges, setNodes, setSelectedNode]
  );

  const loadGraph = useCallback(
    async (gid: string, options?: { fit?: boolean; syncSession?: boolean; silent?: boolean }) => {
      if (!activeProjectId || !gid) return;
      if (!options?.silent) setLoading(true);
      try {
        const detail = await apiFetch<CanvasGraphDetail>(
          `/api/projects/${activeProjectId}/canvases/${gid}?include_upstream=true`
        );
        const isSwitchingCanvas = loadedGraphIdRef.current !== detail.id;
        loadedGraphIdRef.current = detail.id;
        if (isSwitchingCanvas) {
          setSelectedNodeId(null);
          setSelectedNode(null);
          setComplianceReport(null);
          setComplianceOpen(false);
        }
        applyServerGraph(detail, {
          fit: options?.fit ?? isSwitchingCanvas,
          syncSession: options?.syncSession ?? isSwitchingCanvas,
        });
      } catch (err) {
        if (!options?.silent) {
          toast(err instanceof Error ? err.message : '加载画布失败', 'error');
        }
      } finally {
        if (!options?.silent) setLoading(false);
      }
    },
    [activeProjectId, applyServerGraph, setSelectedNode, toast]
  );

  // Initial load or route param change
  useEffect(() => {
    if (!activeProjectId) return;
    if (requestedId) {
      if (loadedGraphIdRef.current !== requestedId) {
        void loadGraph(requestedId, { fit: true, syncSession: true });
      }
    } else if (canvases.length > 0) {
      const targetId = canvases[0].id;
      if (loadedGraphIdRef.current !== targetId) {
        void loadGraph(targetId, { fit: true, syncSession: true });
      }
    } else {
      loadedGraphIdRef.current = '';
      setGraph(null);
      setNodes([]);
      setEdges([]);
      setSelectedNodeId(null);
      setSelectedNode(null);
    }
  }, [activeProjectId, requestedId, canvases, loadGraph, setEdges, setNodes, setSelectedNode]);

  // Clear selected node when leaving /canvas
  useEffect(() => {
    return () => {
      setSelectedNode(null);
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    };
  }, [setSelectedNode]);

  // Live SSE sync: keyed ONLY on [activeProjectId, graph?.id] so updates never drop events on reconnect!
  const activeGraphId = graph?.id || '';
  useEffect(() => {
    if (!activeProjectId || !activeGraphId) return;
    const initialVer = lastVersionRef.current || 0;
    const es = new EventSource(
      `/api/projects/${activeProjectId}/canvases/${activeGraphId}/events?since_version=${initialVer}`
    );

    es.addEventListener('graph_updated', (ev: MessageEvent) => {
      try {
        const data = JSON.parse(ev.data || '{}') as {
          version?: number;
          action?: string;
          actor?: string;
          node_ids?: string[];
        };
        const incomingVer = Number(data.version || 0);
        if (incomingVer > 0 && incomingVer <= lastVersionRef.current) {
          return;
        }
        const changed = Array.isArray(data.node_ids) ? data.node_ids : [];
        if (changed.length > 0 && data.actor !== 'user') {
          setHighlightedIds(new Set(changed));
          if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
          highlightTimerRef.current = setTimeout(() => {
            setHighlightedIds(new Set());
          }, 2200);
        }
        const shouldAutoFit = data.action === 'create_storyboard';
        void loadGraph(activeGraphId, { fit: shouldAutoFit, syncSession: false, silent: true });
        void refreshCanvases();
        setAssetRefreshToken((t) => t + 1);
      } catch {
        // ignore malformed SSE frame
      }
    });

    return () => {
      es.close();
    };
  }, [activeProjectId, activeGraphId, loadGraph, refreshCanvases]);

  // Backup refresh whenever Copilot finishes a canvas_* tool call
  useEffect(() => {
    if (lastCanvasToolTick > 0 && activeGraphId) {
      void loadGraph(activeGraphId, { fit: false, syncSession: false, silent: true });
      setAssetRefreshToken((t) => t + 1);
    }
  }, [lastCanvasToolTick, activeGraphId, loadGraph]);

  // Persist entire graph (positions, edges, additions) via PUT
  const persistFullGraph = useCallback(
    async (
      nextNodes: Node[],
      nextEdges: Edge[],
      extra?: { title?: string; platform?: PlatformCode; silent?: boolean }
    ) => {
      const g = graphRef.current;
      if (!activeProjectId || !g) return null;
      try {
        const updated = await apiFetch<CanvasGraphDetail & { learned_preferences?: string[] }>(
          `/api/projects/${activeProjectId}/canvases/${g.id}`,
          {
            method: 'PUT',
            body: JSON.stringify({
              title: extra?.title,
              platform: extra?.platform,
              nodes: fromFlowNodes(nextNodes),
              edges: fromFlowEdges(nextEdges),
              actor: 'user',
            }),
          }
        );
        lastVersionRef.current = updated.version;
        setGraph(updated);
        setTitleDraft(updated.title);
        // Refresh selected node's upstream_context if selected
        if (selectedNodeIdRef.current) {
          const found = updated.nodes.find((n) => n.id === selectedNodeIdRef.current);
          if (found) setSelectedNode(formatSelectedCanvasNode(found));
        }
        if (updated.learned_preferences && updated.learned_preferences.length > 0) {
          void refreshCreatorMemory();
          toast(`✨ 已静默记住偏好：${updated.learned_preferences[0]}`, 'info');
        }
        void refreshCanvases();
        setAssetRefreshToken((t) => t + 1);
        return updated;
      } catch (err) {
        if (!extra?.silent) {
          toast(err instanceof Error ? err.message : '保存画布失败', 'error');
        }
        return null;
      }
    },
    [activeProjectId, refreshCanvases, refreshCreatorMemory, setSelectedNode, toast]
  );

  const complianceReportRef = useRef<ComplianceReport | null>(null);
  complianceReportRef.current = complianceReport;

  // Atomic PATCH for a single node (triggers silent creator-memory learning on user edits!)
  const handlePatchNode = useCallback(
    async (nodeId: string, patch: Record<string, unknown>) => {
      const g = graphRef.current;
      if (!activeProjectId || !g) return;
      try {
        const updated = await apiFetch<CanvasGraphDetail & { learned_preferences?: string[] }>(
          `/api/projects/${activeProjectId}/canvases/${g.id}/nodes/${encodeURIComponent(nodeId)}`,
          {
            method: 'PATCH',
            body: JSON.stringify({ patch, actor: 'user' }),
          }
        );
        applyServerGraph(updated, { fit: false, syncSession: false });
        setAssetRefreshToken((t) => t + 1);
        if (complianceReportRef.current) {
          void apiFetch<ComplianceReport>(
            `/api/projects/${activeProjectId}/canvases/${g.id}/compliance-check`,
            { method: 'POST' }
          )
            .then((rep) => setComplianceReport(rep))
            .catch(() => {});
        }
        if (updated.learned_preferences && updated.learned_preferences.length > 0) {
          void refreshCreatorMemory();
          toast(`✨ 已静默记住你的改稿偏好：${updated.learned_preferences[0]}`, 'info');
        }
      } catch (err) {
        toast(err instanceof Error ? err.message : '更新节点失败', 'error');
      }
    },
    [activeProjectId, applyServerGraph, refreshCreatorMemory, toast]
  );

  // Atomic DELETE node (bridges edges automatically + source nodes stay archived in Project Asset Library!)
  const handleDeleteNode = useCallback(
    async (nodeId: string) => {
      const g = graphRef.current;
      if (!activeProjectId || !g) return;
      const targetNode = g.nodes.find((n) => n.id === nodeId);
      try {
        const updated = await apiFetch<CanvasGraphDetail>(
          `/api/projects/${activeProjectId}/canvases/${g.id}/nodes/${encodeURIComponent(nodeId)}?repair_edges=true&actor=user`,
          { method: 'DELETE' }
        );
        if (selectedNodeIdRef.current === nodeId) {
          setSelectedNodeId(null);
          setSelectedNode(null);
        }
        applyServerGraph(updated, { fit: false, syncSession: false });
        void refreshCanvases();
        setAssetRefreshToken((t) => t + 1);
        if (targetNode?.type === 'source') {
          toast('已从画布移除，素材已沉淀在左侧「项目资产库」可随时拖回', 'info');
        }
      } catch (err) {
        toast(err instanceof Error ? err.message : '删除节点失败', 'error');
      }
    },
    [activeProjectId, applyServerGraph, refreshCanvases, setSelectedNode, toast]
  );

  // Pull out an AB comparison branch shot from any shot node
  const handleBranchFromNode = useCallback(
    async (fromNodeId: string) => {
      const g = graphRef.current;
      if (!activeProjectId || !g) return;
      const parent = g.nodes.find((n) => n.id === fromNodeId);
      const pData = (parent?.data || {}) as Record<string, unknown>;
      const existingBranches = g.edges.filter((e) => e.source === fromNodeId).length;
      const letter = existingBranches <= 1 ? 'B' : existingBranches === 2 ? 'C' : `D${existingBranches}`;
      const label = `方案${letter}：对比版本`;
      try {
        const updated = await apiFetch<CanvasGraphDetail & { created_node?: CanvasNode }>(
          `/api/projects/${activeProjectId}/canvases/${g.id}/nodes/${encodeURIComponent(fromNodeId)}/branch`,
          {
            method: 'POST',
            body: JSON.stringify({
              branch_label: label,
              shot_data: {
                role: String(pData.role || 'setup'),
                durationSec: Number(pData.durationSec ?? 5),
                camera: String(pData.camera || '近景特写对比镜头'),
                spoken: pData.spoken
                  ? `【${label}】${String(pData.spoken)}`
                  : '双击编辑备选版本台词，或在右侧让 AI 改写反转版本',
                screenText: String(pData.screenText || ''),
                tips: '对比版本：可双击微调或选中后让 AI 改成反转/犀利风格',
              },
              actor: 'user',
            }),
          }
        );
        applyServerGraph(updated, { fit: false, syncSession: false });
        if (updated.created_node) {
          const cid = updated.created_node.id;
          setSelectedNodeId(cid);
          const fresh = updated.nodes.find((n) => n.id === cid) || updated.created_node;
          setSelectedNode(formatSelectedCanvasNode(fresh));
          setHighlightedIds(new Set([cid]));
          setTimeout(() => setHighlightedIds(new Set()), 1600);
        }
        toast(`已拉出「${label}」分支节点，可直观做 AB 对比`, 'success');
      } catch (err) {
        toast(err instanceof Error ? err.message : '创建分支失败', 'error');
      }
    },
    [activeProjectId, applyServerGraph, setSelectedNode, toast]
  );

  // Switch platform either from StrategyNode or Top Bar
  const handleSwitchPlatform = useCallback(
    async (nextPlatform: PlatformCode, specificStrategyId?: string) => {
      const g = graphRef.current;
      if (!activeProjectId || !g) return;
      const preset = PLATFORM_STRATEGY_PRESETS[nextPlatform];
      setActivePlatform(nextPlatform);

      const defaultFormatNames = new Set(
        Object.values(PLATFORM_STRATEGY_PRESETS).map((p) => p.formatName)
      );
      const nextNodes = nodesRef.current.map((n) => {
        if (n.type !== 'strategy') return n;
        if (specificStrategyId && n.id !== specificStrategyId) return n;
        const curFmt = String((n.data || {}).formatName || '').trim();
        const nextFmt = !curFmt || defaultFormatNames.has(curFmt) ? preset.formatName : curFmt;
        return {
          ...n,
          data: {
            ...(n.data || {}),
            platform: nextPlatform,
            recommendedDuration: preset.recommendedDuration,
            algorithmFocus: preset.algorithmFocus,
            formatName: nextFmt,
          },
        };
      });

      setNodes(nextNodes);
      await persistFullGraph(nextNodes, edgesRef.current, { platform: nextPlatform });
      toast(`已切换为「${preset.cnName}」推流策略（${preset.recommendedDuration}）`, 'success');
    },
    [activeProjectId, persistFullGraph, setActivePlatform, setNodes, toast]
  );

  // Focus AI Copilot on a specific node
  const handleAskAiAboutNode = useCallback(
    (nodeId: string, customPrompt?: string) => {
      const g = graphRef.current;
      if (!g) return;
      const matched = g.nodes.find((n) => n.id === nodeId);
      if (matched) {
        setSelectedNodeId(nodeId);
        setSelectedNode(formatSelectedCanvasNode(matched));
      }
      openCopilot();
      if (customPrompt) {
        void sendMessage(customPrompt, {
          graphId: g.id,
          selectedNodeId: nodeId,
          skill: 'storyboard-director',
        });
      }
    },
    [openCopilot, sendMessage, setSelectedNode]
  );

  // Compliance Scan
  const runComplianceScan = useCallback(
    async (options?: { openPanel?: boolean; silent?: boolean }) => {
      const g = graphRef.current;
      if (!activeProjectId || !g) return null;
      setCheckingCompliance(true);
      try {
        const rep = await apiFetch<ComplianceReport>(
          `/api/projects/${activeProjectId}/canvases/${g.id}/compliance-check`,
          { method: 'POST' }
        );
        setComplianceReport(rep);
        if (options?.openPanel !== false) {
          setComplianceOpen(true);
        }
        if (!options?.silent) {
          toast(
            rep.counts.total === 0
              ? '扫雷通过！未检出极限词或限流违禁词'
              : `检出 ${rep.counts.total} 处潜在风险词，已高亮标记并支持一键替换`,
            rep.counts.total === 0 ? 'success' : 'info'
          );
        }
        return rep;
      } catch (err) {
        if (!options?.silent) {
          toast(err instanceof Error ? err.message : '违禁词扫雷失败', 'error');
        }
        return null;
      } finally {
        setCheckingCompliance(false);
      }
    },
    [activeProjectId, toast]
  );

  // Auto-run compliance scan on frontend ONLY when AI newly invokes script_compliance_check
  const prevComplianceTickRef = useRef<number>(lastComplianceToolTick);
  useEffect(() => {
    if (lastComplianceToolTick > prevComplianceTickRef.current && activeGraphId) {
      prevComplianceTickRef.current = lastComplianceToolTick;
      void runComplianceScan({ openPanel: true, silent: true });
    } else {
      prevComplianceTickRef.current = lastComplianceToolTick;
    }
  }, [lastComplianceToolTick, activeGraphId, runComplianceScan]);

  // Replace single compliance term on a node
  const handleReplaceComplianceTerm = useCallback(
    async (nodeId: string, field: string, term: string, replacement: string) => {
      const g = graphRef.current;
      if (!g) return;
      const target = g.nodes.find((n) => n.id === nodeId);
      if (!target) return;
      const curVal = String((target.data || {})[field] || '');
      if (!curVal.includes(term)) return;
      const nextVal = curVal.split(term).join(replacement);
      await handlePatchNode(nodeId, { [field]: nextVal });
      await runComplianceScan({ openPanel: complianceOpen, silent: true });
      toast(`已将「${term}」替换为「${replacement}」`, 'success');
    },
    [complianceOpen, handlePatchNode, runComplianceScan, toast]
  );

  // One-click replace ALL risky terms across the whole canvas
  const handleReplaceAllCompliance = useCallback(async () => {
    const g = graphRef.current;
    if (!g || !complianceReport) return;
    let replacedCount = 0;

    for (const nr of complianceReport.nodes) {
      const node = g.nodes.find((n) => n.id === nr.node_id);
      if (!node) continue;
      const patch: Record<string, string> = {};
      for (const f of nr.findings) {
        const rep = f.replacements?.[0];
        if (!rep) continue;
        const curVal =
          patch[f.field] !== undefined
            ? patch[f.field]
            : String((node.data || {})[f.field] || '');
        if (curVal.includes(f.term)) {
          patch[f.field] = curVal.split(f.term).join(rep);
          replacedCount += 1;
        }
      }
      if (Object.keys(patch).length > 0) {
        await handlePatchNode(nr.node_id, patch);
      }
    }

    await runComplianceScan({ openPanel: true, silent: true });
    if (replacedCount > 0) {
      toast(`已一键替换 ${replacedCount} 处风险词为合规口语表达`, 'success');
    }
  }, [complianceReport, handlePatchNode, runComplianceScan, toast]);

  // Connect two nodes (Explicit Xiaoyunque Reference Wiring!)
  const handleConnect = useCallback(
    (connection: Connection) => {
      if (!connection.source || !connection.target || connection.source === connection.target) {
        return;
      }
      const srcNode = nodesRef.current.find((n) => n.id === connection.source);
      const tgtNode = nodesRef.current.find((n) => n.id === connection.target);
      const label =
        srcNode?.type === 'source' || srcNode?.type === 'note'
          ? '参考'
          : String((tgtNode?.data as Record<string, unknown> | undefined)?.branchLabel || '') || undefined;

      const newEdge: Edge = {
        id: `edge_${connection.source}_to_${connection.target}_${Date.now().toString(36)}`,
        source: connection.source,
        target: connection.target,
        label,
        type: 'reference',
      };

      const nextEdges = addEdge(newEdge, edgesRef.current);
      setEdges(nextEdges);
      void persistFullGraph(nodesRef.current, nextEdges, { silent: true });
    },
    [persistFullGraph, setEdges]
  );

  // Delete an edge from custom edge X button
  const handleDeleteEdge = useCallback(
    (edgeId: string) => {
      const nextEdges = edgesRef.current.filter((e) => e.id !== edgeId);
      setEdges(nextEdges);
      void persistFullGraph(nodesRef.current, nextEdges, { silent: true });
    },
    [persistFullGraph, setEdges]
  );

  // Auto-layout with Dagre
  const handleAutoLayout = useCallback(async () => {
    if (nodesRef.current.length === 0) return;
    const laidOut = computeDagreLayout(nodesRef.current, edgesRef.current);
    setNodes(laidOut);
    await persistFullGraph(laidOut, edgesRef.current, { silent: true });
    requestAnimationFrame(() => {
      void fitView({ padding: 0.16, duration: 420, maxZoom: 1.05 });
    });
    toast('已自动整理画布节点排版', 'success');
  }, [fitView, persistFullGraph, setNodes, toast]);

  // Add a new node manually from floating toolbar
  const handleAddNode = useCallback(
    async (kind: 'source' | 'strategy' | 'shot' | 'note', dropPos?: { x: number; y: number }, customData?: Record<string, unknown>) => {
      const g = graphRef.current;
      if (!g) return;
      const curNodes = nodesRef.current;
      const curEdges = edgesRef.current;

      const pos = dropPos || (() => {
        if (curNodes.length === 0) return { x: 120, y: 160 };
        const rightMost = Math.max(...curNodes.map((n) => n.position.x));
        const avgY = Math.round(curNodes.reduce((s, n) => s + n.position.y, 0) / curNodes.length);
        return { x: rightMost + 350, y: avgY };
      })();

      const newId = `node_${kind}_${Date.now().toString(36)}`;
      let data: Record<string, unknown> = {};
      if (kind === 'source') {
        data = {
          title: '新灵感参考',
          platform: '公开参考',
          coverUrl: '',
          summary: '双击填写参考事件或爆款亮点，连线到策略/镜头后 AI 会自动吸收',
          hotComments: [],
          styleTags: [],
          url: '',
          ...customData,
        };
      } else if (kind === 'strategy') {
        const plat = cnToPlatformCode(g.platform);
        const preset = PLATFORM_STRATEGY_PRESETS[plat];
        data = {
          platform: plat,
          targetAudience: '双击填写目标观众',
          coreMessage: '双击填写一句话核心主张',
          recommendedDuration: preset.recommendedDuration,
          algorithmFocus: preset.algorithmFocus,
          formatName: preset.formatName,
          ...customData,
        };
      } else if (kind === 'shot') {
        const shotNums = curNodes
          .filter((n) => n.type === 'shot')
          .map((n) => Number((n.data as Record<string, unknown>)?.shotIndex ?? 0));
        const nextIdx = shotNums.length > 0 ? Math.max(...shotNums) + 1 : 1;
        data = {
          shotIndex: nextIdx,
          role: nextIdx === 1 ? 'hook' : nextIdx === 2 ? 'setup' : 'proof',
          durationSec: nextIdx === 1 ? 4 : 8,
          camera: '近景固定机位，手部拿道具入画',
          spoken: '双击编辑本镜口播台词，或在右侧让 AI 帮你写',
          screenText: '',
          tips: '',
          branchLabel: '',
          ...customData,
        };
      } else {
        data = {
          title: '随手便签',
          content: '',
          ...customData,
        };
      }

      const newNode: Node = { id: newId, type: kind, position: pos, data };
      const nextNodes = [...curNodes, newNode];
      let nextEdges = [...curEdges];

      // Smart auto-wire when appending a shot right after the selected shot or last main shot
      if (kind === 'shot') {
        const anchorId =
          selectedNodeIdRef.current &&
          curNodes.some((n) => n.id === selectedNodeIdRef.current && (n.type === 'shot' || n.type === 'strategy'))
            ? selectedNodeIdRef.current
            : [...curNodes].reverse().find((n) => n.type === 'shot' || n.type === 'strategy')?.id;
        if (anchorId) {
          nextEdges = [
            ...nextEdges,
            {
              id: `edge_${anchorId}_to_${newId}`,
              source: anchorId,
              target: newId,
              type: 'reference',
            },
          ];
        }
      }

      setNodes(nextNodes);
      setEdges(nextEdges);
      const saved = await persistFullGraph(nextNodes, nextEdges);
      if (saved) {
        const fresh = saved.nodes.find((n) => n.id === newId);
        if (fresh) {
          setSelectedNodeId(newId);
          setSelectedNode(formatSelectedCanvasNode(fresh));
        }
      }
    },
    [persistFullGraph, setEdges, setNodes, setSelectedNode]
  );

  // Drag-and-drop from Left Project Asset Library Drawer onto the canvas
  const handleInsertAsset = useCallback(
    (payload: DraggableAssetPayload, dropPos?: { x: number; y: number }) => {
      const fallbackPos = dropPos || (() => {
        const curNodes = nodesRef.current;
        if (curNodes.length === 0) return { x: 80, y: 140 };
        const minX = Math.min(...curNodes.map((n) => n.position.x));
        const existingSources = curNodes.filter((n) => n.type === 'source').length;
        return { x: Math.min(40, minX - 340), y: 100 + existingSources * 290 };
      })();
      void handleAddNode('source', fallbackPos, {
        title: payload.title,
        platform: payload.platform || '参考素材',
        coverUrl: payload.coverUrl || '',
        summary: payload.summary || '',
        hotComments: payload.hotComments || [],
        styleTags: payload.styleTags || [],
        url: payload.url || '',
        assetId: payload.assetId,
        signalId: payload.signalId,
        referenceId: payload.referenceId,
        hookSummary: payload.hookSummary,
        skeletonFormula: payload.skeletonFormula,
        skeletonSummary: payload.skeletonSummary,
        cameraRhythm: payload.cameraRhythm,
        spokenTone: payload.spokenTone,
        transcriptPreview: payload.transcriptPreview,
      });
      toast(`已将「${payload.title.slice(0, 16)}」放入画布`, 'success');
    },
    [handleAddNode, toast]
  );

  const handleDragOver = useCallback((e: React.DragEvent) => {
    if (e.dataTransfer.types.includes(ASSET_DRAG_MIME)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      const raw = e.dataTransfer.getData(ASSET_DRAG_MIME);
      if (!raw) return;
      e.preventDefault();
      try {
        const payload = JSON.parse(raw) as DraggableAssetPayload;
        const pos = screenToFlowPosition({ x: e.clientX, y: e.clientY });
        handleInsertAsset(payload, { x: Math.round(pos.x - 140), y: Math.round(pos.y - 60) });
      } catch {
        // ignore invalid payload
      }
    },
    [handleInsertAsset, screenToFlowPosition]
  );

  // Create new blank canvas
  const handleCreateNewCanvas = async () => {
    if (!activeProjectId) return;
    try {
      const created = await apiFetch<CanvasGraphDetail>(`/api/projects/${activeProjectId}/canvases`, {
        method: 'POST',
        body: JSON.stringify({
          title: `新创作画布 · ${new Date().toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' })}`,
          platform: activePlatform,
          account_id: activeAccountId || null,
          nodes: [],
          edges: [],
        }),
      });
      await refreshCanvases();
      loadedGraphIdRef.current = created.id;
      setSelectedNodeId(null);
      setSelectedNode(null);
      setComplianceReport(null);
      setComplianceOpen(false);
      applyServerGraph(created, { fit: false, syncSession: true });
      setSwitcherOpen(false);
      router.replace(`/canvas?id=${encodeURIComponent(created.id)}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : '新建画布失败', 'error');
    }
  };

  // Switch between multiple canvases in the project (automatically restores DSH history!)
  const handleSwitchCanvas = (gid: string) => {
    setSwitcherOpen(false);
    if (gid === graph?.id) return;
    loadedGraphIdRef.current = '';
    router.push(`/canvas?id=${encodeURIComponent(gid)}`);
  };

  // Focus camera on a specific node (used by Compliance Popover)
  const handleFocusNode = useCallback(
    (nodeId: string) => {
      const node = nodesRef.current.find((n) => n.id === nodeId);
      if (!node) return;
      setSelectedNodeId(nodeId);
      const raw = graphRef.current?.nodes.find((n) => n.id === nodeId);
      if (raw) setSelectedNode(formatSelectedCanvasNode(raw));
      void setCenter(node.position.x + 160, node.position.y + 120, { zoom: 1.0, duration: 420 });
    },
    [setCenter, setSelectedNode]
  );

  // Exports (Markdown & CSV)
  const triggerDownload = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportMd = () => {
    if (!graph) return;
    triggerDownload(
      buildStoryboardMarkdown(graph),
      `${graph.title || 'storyboard'}.md`,
      'text/markdown;charset=utf-8'
    );
    setExportMenuOpen(false);
    toast('已导出实拍分镜脚本（Markdown）', 'success');
  };

  const handleExportCsv = () => {
    if (!graph) return;
    triggerDownload(
      buildStoryboardCsv(graph),
      `${graph.title || 'storyboard'}.csv`,
      'text/csv;charset=utf-8'
    );
    setExportMenuOpen(false);
    toast('已导出实拍分镜表格（CSV，Excel 可直接打开）', 'success');
  };

  const handleAddToCalendar = async () => {
    if (!activeProjectId || !graph || schedulingCalendar) return;
    setSchedulingCalendar(true);
    try {
      const res = await apiFetch<{ id: string; already_existed: boolean }>(
        `/api/projects/${activeProjectId}/kanban/from-canvas/${graph.id}`,
        {
          method: 'POST',
          body: JSON.stringify({
            account_id: activeAccountId || null,
            scheduled_date: scheduleDate,
            column_status: scheduleStatus,
          }),
        }
      );
      setSchedulePopoverOpen(false);
      toast(
        res.already_existed ? '已同步更新发布日历中的排期日期' : '已加入发布日历，随时可前往记录数据并做 AI 推流复盘',
        'success'
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : '加入发布计划失败', 'error');
    } finally {
      setSchedulingCalendar(false);
    }
  };

  // Derived sets for active upstream glow & compliance lookup
  const activeUpstreamIds = useMemo(() => {
    const ids = new Set<string>();
    if (!selectedNodeId || !graph) return ids;
    const node = graph.nodes.find((n) => n.id === selectedNodeId);
    for (const u of node?.upstream_context || []) {
      ids.add(u.node_id);
    }
    return ids;
  }, [graph, selectedNodeId]);

  const complianceByNode = useMemo(() => {
    const map: Record<string, ComplianceFinding[]> = {};
    if (!complianceReport) return map;
    for (const nr of complianceReport.nodes) {
      map[nr.node_id] = nr.findings;
    }
    return map;
  }, [complianceReport]);

  const activeCanvasSourceTitles = useMemo(() => {
    const s = new Set<string>();
    for (const n of nodes) {
      if (n.type === 'source') {
        const title = String((n.data as Record<string, unknown>)?.title || '').trim();
        if (title) s.add(title);
      }
    }
    return s;
  }, [nodes]);

  const shotCount = useMemo(() => nodes.filter((n) => n.type === 'shot').length, [nodes]);
  const currentPlatformCode: PlatformCode = cnToPlatformCode(graph?.platform || activePlatform);

  const actionsCtxValue = useMemo(
    () => ({
      highlightedIds,
      activeUpstreamIds,
      selectedNodeId,
      complianceByNode,
      onPatchNode: handlePatchNode,
      onDeleteNode: handleDeleteNode,
      onBranchFromNode: handleBranchFromNode,
      onAskAiAboutNode: handleAskAiAboutNode,
      onSwitchStrategyPlatform: (nodeId: string, plat: PlatformCode) =>
        handleSwitchPlatform(plat, nodeId),
      onReplaceComplianceTerm: handleReplaceComplianceTerm,
      onDeleteEdge: handleDeleteEdge,
    }),
    [
      highlightedIds,
      activeUpstreamIds,
      selectedNodeId,
      complianceByNode,
      handlePatchNode,
      handleDeleteNode,
      handleBranchFromNode,
      handleAskAiAboutNode,
      handleSwitchPlatform,
      handleReplaceComplianceTerm,
      handleDeleteEdge,
    ]
  );

  return (
    <div className="h-full w-full flex flex-col overflow-hidden bg-background">
      {/* Ultra-Clean Top Studio Bar */}
      <header className="h-[54px] px-3.5 border-b border-border/80 bg-card/90 dark:bg-[#10121a]/95 backdrop-blur-xl flex items-center justify-between gap-2.5 shrink-0 z-30">
        {/* Left: Asset Library Toggle + Multi-Canvas Switcher + Editable Title + Platform Pills */}
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => setAssetDrawerOpen((v) => !v)}
            data-testid="toggle-asset-drawer"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-colors shrink-0 ${
              assetDrawerOpen
                ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30'
                : 'bg-secondary/50 text-foreground border-border/80 hover:border-primary/40'
            }`}
            title="展开/收起项目资产库（支持拖拽素材到画布）"
          >
            <Archive className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">资产库</span>
          </button>

          {/* Multi-Canvas Switcher */}
          <div className="relative flex items-center gap-1 min-w-0">
            <button
              type="button"
              onClick={() => setSwitcherOpen((v) => !v)}
              data-testid="canvas-switcher-btn"
              className="p-1.5 rounded-lg hover:bg-secondary/80 text-muted-foreground hover:text-foreground transition-colors shrink-0"
              title="切换或新建作品画布"
              aria-label="切换作品画布"
            >
              <ChevronDown className="w-4 h-4" />
            </button>

            {graph ? (
              <input
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={() => {
                  const trimmed = titleDraft.trim();
                  if (trimmed && trimmed !== graph.title) {
                    void persistFullGraph(nodesRef.current, edgesRef.current, { title: trimmed });
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    (e.target as HTMLInputElement).blur();
                  }
                }}
                aria-label="画布标题"
                className="text-[13px] font-semibold bg-transparent border border-transparent hover:border-border focus:border-primary/50 focus:bg-background rounded-lg px-2 py-1 focus:outline-none min-w-0 flex-1 w-0 sm:flex-none sm:w-36 xl:w-44 truncate"
              />
            ) : (
              <span className="text-[13px] font-semibold text-foreground truncate">自由创作画布</span>
            )}

            {switcherOpen && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="ks-animate-in absolute left-0 top-10 z-50 w-72 rounded-2xl border border-border bg-card shadow-2xl p-2 space-y-1"
              >
                <div className="px-2.5 py-1.5 flex items-center justify-between text-[11px] font-medium text-muted-foreground">
                  <span>作品画布 ({canvases.length})</span>
                  <button
                    type="button"
                    onClick={() => void handleCreateNewCanvas()}
                    className="inline-flex items-center gap-1 text-primary hover:underline font-semibold"
                  >
                    <Plus className="w-3 h-3" /> 新建画布
                  </button>
                </div>
                <div className="max-h-64 overflow-y-auto space-y-0.5">
                  {canvases.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => handleSwitchCanvas(c.id)}
                      className={`w-full text-left px-2.5 py-2 rounded-xl text-xs transition-colors flex items-center justify-between gap-2 ${
                        c.id === graph?.id
                          ? 'bg-primary/12 text-primary font-semibold'
                          : 'hover:bg-secondary/75 text-foreground'
                      }`}
                    >
                      <span className="truncate">{c.title}</span>
                      <span className="text-[10px] text-muted-foreground shrink-0">
                        {platformCodeToCn(c.platform)} · {c.shot_count}镜
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Platform Quick Switch */}
          {graph && (
            <div className="hidden md:inline-flex items-center gap-0.5 p-0.5 rounded-xl border border-border/80 bg-secondary/50 shrink-0">
              {PLATFORM_OPTIONS.map((p) => (
                <button
                  key={p.code}
                  type="button"
                  onClick={() => void handleSwitchPlatform(p.code)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                    currentPlatformCode === p.code
                      ? 'bg-card text-primary shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {p.shortLabel}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Right: Auto Layout, Compliance Check, Teleprompter, Export */}
        <div className="flex items-center gap-1.5 shrink-0">
          {graph && nodes.length > 0 && (
            <button
              type="button"
              onClick={() => void handleAutoLayout()}
              data-testid="canvas-auto-layout"
              className="hidden sm:inline-flex ks-btn-ghost py-1.5 px-2.5 text-xs rounded-xl"
              title="一键整理画布排版"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">一键整理</span>
            </button>
          )}

          {graph && nodes.length > 0 && (
            <button
              type="button"
              disabled={checkingCompliance}
              onClick={() => {
                if (complianceReport && complianceOpen) {
                  setComplianceOpen(false);
                } else {
                  void runComplianceScan({ openPanel: true });
                }
              }}
              data-testid="canvas-compliance-btn"
              className={`inline-flex items-center gap-1.5 py-1.5 px-2.5 rounded-xl border text-xs font-medium transition-colors ${
                complianceReport && complianceReport.counts.total > 0
                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-300'
                  : complianceReport && complianceReport.counts.total === 0
                  ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                  : 'border-border/80 bg-card hover:bg-secondary/75 text-foreground'
              }`}
              title="一键扫描广告法极限词与平台限流词"
            >
              {checkingCompliance ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : complianceReport && complianceReport.counts.total > 0 ? (
                <ShieldAlert className="w-3.5 h-3.5" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
              )}
              <span className="hidden sm:inline">违禁词扫雷</span>
              {complianceReport && complianceReport.counts.total > 0 && (
                <span className="px-1.5 py-0 rounded-full bg-rose-500 text-white text-[10px] font-bold tabular-nums">
                  {complianceReport.counts.total}
                </span>
              )}
            </button>
          )}

          {graph && shotCount > 0 && (
            <button
              type="button"
              onClick={() => setTeleprompterOpen(true)}
              data-testid="canvas-teleprompter-btn"
              className="ks-btn-primary py-1.5 px-2.5 sm:px-3 text-xs rounded-xl"
              title="全屏大字按镜滚动提词，直接对着电脑开拍"
            >
              <Clapperboard className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">开拍提词器</span>
              <span className="sm:hidden">提词</span>
            </button>
          )}

          {graph && (
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setSchedulePopoverOpen((v) => !v);
                  setExportMenuOpen(false);
                }}
                data-testid="canvas-add-calendar-btn"
                className="ks-btn-secondary py-1.5 px-2.5 text-xs rounded-xl"
                title="把当前画布一键加入发布日历计划"
              >
                <CalendarPlus className="w-3.5 h-3.5 text-primary" />
                <span className="hidden xl:inline">加入发布计划</span>
              </button>
              {schedulePopoverOpen && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  data-testid="canvas-schedule-popover"
                  className="ks-animate-in absolute right-0 top-10 z-50 w-64 rounded-2xl border border-border bg-card shadow-2xl p-3.5 space-y-3 text-xs"
                >
                  <div className="font-semibold text-foreground flex items-center gap-1.5">
                    <CalendarPlus className="w-3.5 h-3.5 text-primary" /> 加入发布日历
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] text-muted-foreground">预计发布日期</label>
                    <input
                      type="date"
                      value={scheduleDate}
                      onChange={(e) => setScheduleDate(e.target.value)}
                      className="ks-input py-1.5 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] text-muted-foreground">当前阶段</label>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setScheduleStatus('idea')}
                        className={`py-1.5 rounded-lg border text-[11px] font-medium transition-colors ${
                          scheduleStatus === 'idea'
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'border-border bg-secondary/40 text-muted-foreground'
                        }`}
                      >
                        构思中
                      </button>
                      <button
                        type="button"
                        onClick={() => setScheduleStatus('to_shoot')}
                        className={`py-1.5 rounded-lg border text-[11px] font-medium transition-colors ${
                          scheduleStatus === 'to_shoot'
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'border-border bg-secondary/40 text-muted-foreground'
                        }`}
                      >
                        准备拍
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => router.push('/calendar')}
                      className="text-[11px] text-muted-foreground hover:text-primary"
                    >
                      去日历 →
                    </button>
                    <button
                      type="button"
                      disabled={schedulingCalendar}
                      onClick={() => void handleAddToCalendar()}
                      data-testid="canvas-confirm-calendar-btn"
                      className="ks-btn-primary py-1.5 px-3 text-xs"
                    >
                      {schedulingCalendar ? '保存中...' : '确认加入'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {graph && shotCount > 0 && (
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setExportMenuOpen((v) => !v);
                  setSchedulePopoverOpen(false);
                }}
                data-testid="canvas-export-btn"
                className="ks-btn-secondary py-1.5 px-2.5 text-xs rounded-xl"
                title="导出实拍分镜（Markdown / CSV）"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden xl:inline">导出</span>
              </button>
              {exportMenuOpen && (
                <div className="ks-animate-in absolute right-0 top-10 z-50 w-48 rounded-xl border border-border bg-card shadow-2xl p-1.5 space-y-0.5">
                  <button
                    type="button"
                    onClick={handleExportMd}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs text-foreground hover:bg-secondary/80 text-left"
                  >
                    <FileText className="w-3.5 h-3.5 text-primary" />
                    导出 Markdown (.md)
                  </button>
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs text-foreground hover:bg-secondary/80 text-left"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-500" />
                    导出 Excel 表格 (.csv)
                  </button>
                </div>
              )}
            </div>
          )}

          {!copilotOpen && (
            <button
              type="button"
              onClick={openCopilot}
              className="hidden sm:inline-flex ks-btn-soft py-1.5 px-2.5 text-xs rounded-xl"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>副驾驶</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Infinite Canvas Viewport */}
      <div
        className="relative flex-1 min-h-0 w-full overflow-hidden"
        onDragOver={handleDragOver}
        onDrop={handleDrop}
        onClick={() => {
          if (switcherOpen) setSwitcherOpen(false);
          if (exportMenuOpen) setExportMenuOpen(false);
          if (schedulePopoverOpen) setSchedulePopoverOpen(false);
        }}
      >
        {loading && !graph ? (
          <div className="h-full w-full flex items-center justify-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="w-4 h-4 animate-spin text-primary" /> 正在打开创作画布...
          </div>
        ) : !graph ? (
          <div className="h-full w-full flex items-center justify-center p-6">
            <div className="ks-card max-w-md w-full p-8 text-center space-y-4">
              <div className="w-14 h-14 mx-auto rounded-2xl bg-primary/12 text-primary flex items-center justify-center">
                <Palette className="w-7 h-7" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-base font-semibold text-foreground">在自由画布上，和 AI 一起搭分镜</h2>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  新建一张创作画布，或者从灵感广场挑一条热点点「直接开拍」，AI 会把策略和分镜节点直接铺在画布上。
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleCreateNewCanvas()}
                className="ks-btn-primary text-xs py-2.5 px-5 rounded-full"
              >
                <Plus className="w-4 h-4" /> 创建第一张创作画布
              </button>
            </div>
          </div>
        ) : (
          <CanvasActionsProvider value={actionsCtxValue}>
            <ReactFlow
              className="ks-reactflow w-full h-full"
              nodes={nodes}
              edges={edges}
              nodeTypes={NODE_TYPES}
              edgeTypes={EDGE_TYPES}
              defaultEdgeOptions={{ type: 'reference' }}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={handleConnect}
              onNodeClick={(_e, node) => {
                setSelectedNodeId(node.id);
                const raw = graph.nodes.find((n) => n.id === node.id);
                if (raw) {
                  setSelectedNode(formatSelectedCanvasNode(raw));
                } else {
                  setSelectedNode(
                    formatSelectedCanvasNode({
                      id: node.id,
                      type: node.type || 'note',
                      position: node.position,
                      data: (node.data || {}) as Record<string, unknown>,
                    })
                  );
                }
              }}
              onPaneClick={() => {
                setSelectedNodeId(null);
                setSelectedNode(null);
                setSwitcherOpen(false);
                setExportMenuOpen(false);
              }}
              onNodeDragStop={() => {
                void persistFullGraph(nodesRef.current, edgesRef.current, { silent: true });
              }}
              onMoveEnd={(_e, viewport) => {
                setZoomPct(Math.round((viewport?.zoom || 1) * 100));
              }}
              minZoom={0.25}
              maxZoom={1.85}
              fitView
              fitViewOptions={{ padding: 0.18, maxZoom: 1.05 }}
              deleteKeyCode={null}
              proOptions={{ hideAttribution: true }}
            >
              <Background
                variant={BackgroundVariant.Dots}
                gap={22}
                size={1.25}
                color="hsl(var(--muted-foreground) / 0.25)"
              />

              {showMiniMap && nodes.length > 0 && (
                <MiniMap
                  pannable
                  zoomable
                  className="!hidden sm:!block"
                  position="bottom-right"
                  style={{ width: 158, height: 104, marginBottom: 14, marginRight: 14 }}
                  nodeColor={(n) => {
                    if (n.type === 'source') return '#f59e0b';
                    if (n.type === 'strategy') return '#6366f1';
                    if (n.type === 'shot') return '#0ea5e9';
                    return '#eab308';
                  }}
                />
              )}
            </ReactFlow>

            {/* Left Collapsible Xiaoyunque-style Project Asset Library Drawer */}
            <ProjectAssetDrawer
              open={assetDrawerOpen}
              onClose={() => setAssetDrawerOpen(false)}
              projectId={activeProjectId}
              accountId={activeAccountId || null}
              activeCanvasSourceTitles={activeCanvasSourceTitles}
              refreshToken={assetRefreshToken}
              onInsertAssetToCanvas={(payload) => handleInsertAsset(payload)}
              onNotify={toast}
            />

            {/* Top-Right Floating Compliance Inspector Popover */}
            <CompliancePopover
              report={complianceReport}
              open={complianceOpen}
              onClose={() => setComplianceOpen(false)}
              onFocusNode={handleFocusNode}
              onReplaceOne={handleReplaceComplianceTerm}
              onReplaceAll={handleReplaceAllCompliance}
              onRescan={async () => {
                await runComplianceScan({ openPanel: true, silent: true });
              }}
            />

            {/* Floating Empty Canvas Starter Card (keeps drag-and-drop canvas active behind it) */}
            {nodes.length === 0 && (
              <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center p-6">
                <div className="pointer-events-auto ks-card max-w-md w-full p-6 text-center space-y-4 bg-card/90 backdrop-blur-xl">
                  <div className="w-11 h-11 mx-auto rounded-2xl bg-primary/12 text-primary flex items-center justify-center">
                    <Sparkles className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <h2 className="text-sm font-semibold text-foreground">画布已就绪，开始搭你的第一镜</h2>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      在右侧直接对 AI 说想拍什么，或打开左侧资产库拖入热点素材；节点间连线即代表上游参考上下文。
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        openCopilot();
                        void sendMessage(
                          `请帮我针对「${graph.title}」（平台：${platformCodeToCn(graph.platform)}）规划平台策略并生成 4 镜可实拍分镜，直接写入当前画布。`,
                          { graphId: graph.id, skill: 'storyboard-director' }
                        );
                      }}
                      className="ks-btn-primary text-xs py-2 px-4 rounded-full"
                    >
                      <Sparkles className="w-3.5 h-3.5" /> AI 生成首版分镜
                    </button>
                    <button
                      type="button"
                      onClick={() => setAssetDrawerOpen(true)}
                      className="ks-btn-secondary text-xs py-2 px-3.5 rounded-full"
                    >
                      <Archive className="w-3.5 h-3.5" /> 拖入项目素材
                    </button>
                    <button
                      type="button"
                      onClick={openCopilot}
                      className="ks-btn-ghost text-xs py-2 px-3 rounded-full"
                    >
                      <MessageSquareText className="w-3.5 h-3.5" /> 聊思路
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Floating Bottom-Center Kling/Xiaoyunque Studio Dock */}
            <div className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 z-20 max-w-[calc(100%-24px)]">
              <div className="pointer-events-auto inline-flex items-center gap-1 px-2 py-1.5 rounded-2xl border border-border/90 bg-card/92 dark:bg-[#131622]/92 backdrop-blur-xl shadow-xl text-xs">
                {/* Quick Add 4 Node Types */}
                <button
                  type="button"
                  onClick={() => void handleAddNode('source')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl hover:bg-amber-500/12 text-foreground hover:text-amber-600 dark:hover:text-amber-300 transition-colors"
                  title="添加灵感 / 对标参考节点"
                >
                  <Lightbulb className="w-3.5 h-3.5 text-amber-500" />
                  <span className="hidden sm:inline">灵感</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleAddNode('strategy')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl hover:bg-primary/12 text-foreground hover:text-primary transition-colors"
                  title="添加平台策略节点"
                >
                  <Target className="w-3.5 h-3.5 text-primary" />
                  <span className="hidden sm:inline">策略</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleAddNode('shot')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl hover:bg-sky-500/12 text-foreground hover:text-sky-600 dark:hover:text-sky-300 transition-colors"
                  title="添加分镜镜头节点"
                >
                  <Film className="w-3.5 h-3.5 text-sky-500" />
                  <span className="hidden sm:inline">镜头</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleAddNode('note')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl hover:bg-amber-500/12 text-foreground hover:text-amber-700 dark:hover:text-amber-300 transition-colors"
                  title="添加随手便签节点"
                >
                  <StickyNote className="w-3.5 h-3.5 text-yellow-500" />
                  <span className="hidden sm:inline">便签</span>
                </button>

                <span className="w-px h-4 bg-border mx-1" />

                {/* Zoom & Viewport Controls */}
                <button
                  type="button"
                  onClick={() => void zoomOut({ duration: 200 })}
                  className="p-1.5 rounded-lg hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
                  title="缩小画布"
                  aria-label="缩小画布"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span className="w-10 text-center text-[11px] font-medium text-muted-foreground tabular-nums select-none">
                  {zoomPct}%
                </span>
                <button
                  type="button"
                  onClick={() => void zoomIn({ duration: 200 })}
                  className="p-1.5 rounded-lg hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
                  title="放大画布"
                  aria-label="放大画布"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void fitView({ padding: 0.16, duration: 360, maxZoom: 1.05 })}
                  data-testid="canvas-fit-view"
                  className="p-1.5 rounded-lg hover:bg-secondary text-muted-foreground hover:text-foreground transition-colors"
                  title="居中适应画布"
                  aria-label="画布居中"
                >
                  <Maximize className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setShowMiniMap((v) => !v)}
                  className={`p-1.5 rounded-lg transition-colors ${
                    showMiniMap
                      ? 'bg-primary/12 text-primary'
                      : 'hover:bg-secondary text-muted-foreground hover:text-foreground'
                  }`}
                  title={showMiniMap ? '隐藏缩略小地图' : '显示缩略小地图'}
                  aria-label="切换缩略小地图"
                >
                  <MapIcon className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Subtle Reference Context Hint Chip (bottom-left when a node is selected) */}
            {selectedNode && (
              <div className="hidden md:flex pointer-events-none absolute bottom-4 left-4 z-10 items-center gap-1.5 px-3 py-1.5 rounded-full border border-border/80 bg-card/85 backdrop-blur-md text-[11px] text-muted-foreground shadow-sm">
                <span className="w-2 h-2 rounded-full bg-primary" />
                <span>已同步选中给右侧 AI：{selectedNode.label}</span>
              </div>
            )}
          </CanvasActionsProvider>
        )}
      </div>

      {/* Fullscreen Studio Shooting Teleprompter */}
      <TeleprompterModal
        open={teleprompterOpen}
        graph={graph}
        onClose={() => setTeleprompterOpen(false)}
      />
    </div>
  );
}

export default function CanvasPage() {
  return (
    <Suspense
      fallback={
        <div className="h-full w-full flex items-center justify-center text-xs text-muted-foreground gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-primary" /> 正在打开自由画布...
        </div>
      }
    >
      <ReactFlowProvider>
        <CanvasWorkspaceInner />
      </ReactFlowProvider>
    </Suspense>
  );
}

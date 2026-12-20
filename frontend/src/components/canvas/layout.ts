import dagre from '@dagrejs/dagre';
import type { Edge, Node } from '@xyflow/react';
import {
  CanvasGraphDetail,
  CanvasNode,
  SHOT_ROLE_META,
  SelectedCanvasNode,
  platformCodeToCn,
} from '@/lib/v3Types';

const NODE_DIMENSIONS: Record<string, { width: number; height: number }> = {
  source: { width: 304, height: 270 },
  strategy: { width: 318, height: 265 },
  shot: { width: 332, height: 280 },
  note: { width: 260, height: 185 },
};

export function computeDagreLayout(nodes: Node[], edges: Edge[]): Node[] {
  if (nodes.length === 0) return nodes;

  // Separate main narrative flow (source -> strategy -> main shots), AB branch shots, and notes
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const branchShots: Array<{ node: Node; parentId: string }> = [];
  const branchIds = new Set<string>();

  for (const n of nodes) {
    const bLabel = String((n.data as Record<string, unknown> | undefined)?.branchLabel || '').trim();
    if (n.type === 'shot' && bLabel) {
      const parentEdge = edges.find((e) => e.target === n.id && nodeMap.has(e.source));
      branchShots.push({ node: n, parentId: parentEdge?.source || '' });
      branchIds.add(n.id);
    }
  }

  const sources = nodes.filter((n) => n.type === 'source');
  const strategies = nodes.filter((n) => n.type === 'strategy');
  const notes = nodes.filter((n) => n.type === 'note');
  const mainShots = nodes
    .filter((n) => n.type === 'shot' && !branchIds.has(n.id))
    .sort((a, b) => {
      const ai = Number((a.data as Record<string, unknown>)?.shotIndex ?? 999);
      const bi = Number((b.data as Record<string, unknown>)?.shotIndex ?? 999);
      return ai - bi;
    });

  // For complex non-standard DAGs with no shots, fall back cleanly to Dagre LR
  if (mainShots.length === 0 && strategies.length === 0) {
    const g = new dagre.graphlib.Graph();
    g.setDefaultEdgeLabel(() => ({}));
    g.setGraph({ rankdir: 'LR', nodesep: 56, ranksep: 96, marginx: 48, marginy: 48 });
    for (const n of nodes) {
      const dim = NODE_DIMENSIONS[n.type || 'note'] || { width: 280, height: 220 };
      g.setNode(n.id, { width: dim.width, height: dim.height });
    }
    for (const e of edges) {
      if (g.hasNode(e.source) && g.hasNode(e.target)) {
        g.setEdge(e.source, e.target);
      }
    }
    dagre.layout(g);
    return nodes.map((n) => {
      const pos = g.node(n.id);
      const dim = NODE_DIMENSIONS[n.type || 'note'] || { width: 280, height: 220 };
      if (!pos) return n;
      return {
        ...n,
        position: {
          x: Math.round(pos.x - dim.width / 2),
          y: Math.round(pos.y - dim.height / 2),
        },
      };
    });
  }

  // Balanced multi-row studio storyboard flow so all cards stay large & crisp (65%-85% zoom!)
  const mainChain: Node[] = [...sources, ...strategies, ...mainShots];
  const colsPerRow = mainChain.length <= 6 ? 3 : 4;
  const colGap = 382;
  const rowGap = 344;
  const startX = 48;
  const startY = 48;

  // Group branches by parent row so we reserve extra vertical space below rows that have branches
  const mainIndexById = new Map<string, number>();
  mainChain.forEach((n, idx) => mainIndexById.set(n.id, idx));

  const branchesByParent = new Map<string, Node[]>();
  const rowExtraHeight = new Map<number, number>();
  for (const b of branchShots) {
    const pIdx = mainIndexById.get(b.parentId);
    const parentRow = pIdx !== undefined ? Math.floor(pIdx / colsPerRow) : 0;
    const list = branchesByParent.get(b.parentId) || [];
    list.push(b.node);
    branchesByParent.set(b.parentId, list);
    rowExtraHeight.set(
      parentRow,
      Math.max(rowExtraHeight.get(parentRow) || 0, list.length * 320)
    );
  }

  // Compute cumulative Y offset per row
  const totalRows = Math.max(1, Math.ceil(mainChain.length / colsPerRow));
  const rowY: number[] = [];
  let curY = startY;
  for (let r = 0; r < totalRows; r++) {
    rowY.push(curY);
    curY += rowGap + (rowExtraHeight.get(r) || 0);
  }

  const posMap = new Map<string, { x: number; y: number }>();
  mainChain.forEach((n, idx) => {
    const r = Math.floor(idx / colsPerRow);
    const c = idx % colsPerRow;
    posMap.set(n.id, { x: startX + c * colGap, y: rowY[r] });
  });

  // Place AB branch shots directly beneath their parent shot (clean vertical AB comparison!)
  branchesByParent.forEach((bNodes, parentId) => {
    const parentPos = posMap.get(parentId) || { x: startX, y: startY };
    bNodes.forEach((bn, bIdx) => {
      posMap.set(bn.id, {
        x: parentPos.x + 24,
        y: parentPos.y + 312 * (bIdx + 1),
      });
    });
  });

  // Place notes neatly along the bottom row
  notes.forEach((note, idx) => {
    posMap.set(note.id, {
      x: startX + idx * 300,
      y: curY + 12,
    });
  });

  return nodes.map((n) => {
    const pos = posMap.get(n.id);
    return pos ? { ...n, position: pos } : n;
  });
}

export function formatSelectedCanvasNode(node: CanvasNode): SelectedCanvasNode {
  const data = node.data || {};
  const upstreamContext = node.upstream_context || [];

  if (node.type === 'shot') {
    const idx = data.shotIndex ?? '?';
    const role = String(data.role || 'setup');
    const roleLabel = SHOT_ROLE_META[role]?.label || '分镜镜头';
    const branch = String(data.branchLabel || '').trim();
    const label = branch ? `第 ${idx} 镜 · ${branch}` : `第 ${idx} 镜 · ${roleLabel}`;
    return {
      id: node.id,
      type: 'shot',
      label,
      badge: `${data.durationSec ?? 5}s`,
      summary: String(data.spoken || data.camera || ''),
      upstreamContext,
    };
  }

  if (node.type === 'strategy') {
    const plat = platformCodeToCn(String(data.platform || 'douyin'));
    return {
      id: node.id,
      type: 'strategy',
      label: `平台策略节点 · ${plat}`,
      badge: String(data.recommendedDuration || ''),
      summary: String(data.coreMessage || data.formatName || ''),
      upstreamContext,
    };
  }

  if (node.type === 'source') {
    const title = String(data.title || '灵感参考');
    return {
      id: node.id,
      type: 'source',
      label: `灵感参考 · ${title.slice(0, 18)}`,
      badge: String(data.platform || ''),
      summary: String(data.summary || ''),
      upstreamContext,
    };
  }

  const noteTitle = String(data.title || '随手便签');
  return {
    id: node.id,
    type: 'note',
    label: `便签 · ${noteTitle.slice(0, 18)}`,
    summary: String(data.content || ''),
    upstreamContext,
  };
}

export interface OrderedShotBranchInfo {
  parentShotId: string;
  options: Array<{ nodeId: string; label: string; isBranch: boolean }>;
}

/**
 * Walk the canvas graph in narrative order to build the shooting sequence for
 * Teleprompter & Export. Handles AB branches gracefully by allowing caller to pick
 * a branch option per fork point.
 */
export function buildOrderedShotSequence(
  nodes: CanvasNode[],
  edges: Array<{ source: string; target: string; label?: string }>,
  branchChoiceByParent: Record<string, string> = {}
): {
  orderedShots: CanvasNode[];
  branchForks: OrderedShotBranchInfo[];
  allShotNodes: CanvasNode[];
} {
  const shotNodes = nodes.filter((n) => n.type === 'shot');
  if (shotNodes.length === 0) {
    return { orderedShots: [], branchForks: [], allShotNodes: [] };
  }

  const shotMap = new Map(shotNodes.map((n) => [n.id, n]));
  const outgoingShots = new Map<string, CanvasNode[]>();
  const incomingShotCount = new Map<string, number>();

  for (const s of shotNodes) {
    incomingShotCount.set(s.id, 0);
  }

  for (const e of edges) {
    const tgt = shotMap.get(e.target);
    if (!tgt) continue;
    const list = outgoingShots.get(e.source) || [];
    if (!list.some((x) => x.id === tgt.id)) {
      list.push(tgt);
      outgoingShots.set(e.source, list);
    }
    if (shotMap.has(e.source)) {
      incomingShotCount.set(tgt.id, (incomingShotCount.get(tgt.id) || 0) + 1);
    }
  }

  // Sort outgoing children: main line (empty branchLabel) first, then lower shotIndex
  outgoingShots.forEach((list) => {
    list.sort((a, b) => {
      const aBranch = String(a.data?.branchLabel || '').trim() ? 1 : 0;
      const bBranch = String(b.data?.branchLabel || '').trim() ? 1 : 0;
      if (aBranch !== bBranch) return aBranch - bBranch;
      return Number(a.data?.shotIndex ?? 999) - Number(b.data?.shotIndex ?? 999);
    });
  });

  // Collect fork choices where a node leads to multiple shot variants (e.g. Main vs Branch B)
  const branchForks: OrderedShotBranchInfo[] = [];
  outgoingShots.forEach((children, parentId) => {
    if (children.length > 1) {
      branchForks.push({
        parentShotId: parentId,
        options: children.map((c, idx) => {
          const bLabel = String(c.data?.branchLabel || '').trim();
          const sIdx = Number(c.data?.shotIndex ?? idx + 1);
          return {
            nodeId: c.id,
            label: bLabel || `主线 · 第${sIdx}镜`,
            isBranch: Boolean(bLabel),
          };
        }),
      });
    }
  });

  // Find starting shots: connected from strategy first, otherwise in-degree 0 shots sorted by shotIndex
  const strategyIds = nodes.filter((n) => n.type === 'strategy').map((n) => n.id);
  const startCandidates: CanvasNode[] = [];
  for (const sid of strategyIds) {
    for (const child of outgoingShots.get(sid) || []) {
      if (!startCandidates.some((x) => x.id === child.id)) {
        startCandidates.push(child);
      }
    }
  }
  if (startCandidates.length === 0) {
    const roots = shotNodes
      .filter((s) => (incomingShotCount.get(s.id) || 0) === 0)
      .sort((a, b) => Number(a.data?.shotIndex ?? 999) - Number(b.data?.shotIndex ?? 999));
    startCandidates.push(...(roots.length > 0 ? roots : [shotNodes[0]]));
  }

  const ordered: CanvasNode[] = [];
  const visited = new Set<string>();

  const pickChild = (parentId: string, children: CanvasNode[]): CanvasNode | undefined => {
    if (children.length === 0) return undefined;
    const chosenId = branchChoiceByParent[parentId];
    if (chosenId) {
      const found = children.find((c) => c.id === chosenId && !visited.has(c.id));
      if (found) return found;
    }
    return children.find((c) => !visited.has(c.id));
  };

  // Start traversal
  let cur: CanvasNode | undefined =
    startCandidates.length > 1
      ? pickChild(strategyIds[0] || '__root__', startCandidates)
      : startCandidates[0];

  while (cur && !visited.has(cur.id)) {
    visited.add(cur.id);
    ordered.push(cur);
    const nextList = outgoingShots.get(cur.id) || [];
    cur = pickChild(cur.id, nextList);
  }

  // Append any remaining non-branch unvisited shots sorted by shotIndex so nothing gets silently dropped
  const remaining = shotNodes
    .filter((s) => !visited.has(s.id) && !String(s.data?.branchLabel || '').trim())
    .sort((a, b) => Number(a.data?.shotIndex ?? 999) - Number(b.data?.shotIndex ?? 999));
  ordered.push(...remaining);

  return { orderedShots: ordered, branchForks, allShotNodes: shotNodes };
}

function sanitizeCsvCell(raw: unknown): string {
  const s = String(raw ?? '').replace(/\r?\n/g, ' ').trim();
  // Formula injection protection for Excel/Sheets
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  if (/[",]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildStoryboardMarkdown(graph: CanvasGraphDetail): string {
  const strategy = graph.nodes.find((n) => n.type === 'strategy');
  const sources = graph.nodes.filter((n) => n.type === 'source');
  const { orderedShots, allShotNodes } = buildOrderedShotSequence(graph.nodes, graph.edges);
  const branchShots = allShotNodes.filter((s) => !orderedShots.some((m) => m.id === s.id));
  const totalSec = orderedShots.reduce((acc, s) => acc + Number(s.data?.durationSec ?? 5), 0);

  const lines: string[] = [
    `# ${graph.title}`,
    '',
    `- **发布平台**：${platformCodeToCn(graph.platform)}`,
    `- **主线镜头**：${orderedShots.length} 镜（预计总时长约 ${totalSec} 秒）`,
  ];

  if (strategy?.data) {
    const d = strategy.data;
    if (d.coreMessage) lines.push(`- **核心主张**：${String(d.coreMessage)}`);
    if (d.targetAudience) lines.push(`- **目标观众**：${String(d.targetAudience)}`);
    if (d.formatName) lines.push(`- **表达形式**：${String(d.formatName)}`);
    if (Array.isArray(d.algorithmFocus) && d.algorithmFocus.length > 0) {
      lines.push(`- **平台推流侧重**：${(d.algorithmFocus as string[]).join(' / ')}`);
    }
  }

  if (sources.length > 0) {
    lines.push('', '## 上游灵感与对标参考');
    sources.forEach((s) => {
      const d = s.data || {};
      lines.push(`- **${String(d.title || '参考素材')}**（${String(d.platform || '公开参考')}）：${String(d.summary || '')}`);
    });
  }

  lines.push('', '## 实拍逐镜分镜清单');
  orderedShots.forEach((s, idx) => {
    const d = s.data || {};
    const roleLabel = SHOT_ROLE_META[String(d.role || 'setup')]?.label || String(d.role || '');
    lines.push(
      '',
      `### 第 ${d.shotIndex ?? idx + 1} 镜 · ${roleLabel}（${d.durationSec ?? 5}秒）`,
      `- **画面动作**：${String(d.camera || '（待补充）')}`,
      `- **口播台词**：${String(d.spoken || '（待补充）')}`,
      `- **屏幕大字**：${String(d.screenText || '—')}`,
      ...(d.tips ? [`- **拍摄提醒**：${String(d.tips)}`] : [])
    );
  });

  if (branchShots.length > 0) {
    lines.push('', '## AB 对比备选分支');
    branchShots.forEach((s, idx) => {
      const d = s.data || {};
      lines.push(
        '',
        `### ${String(d.branchLabel || `备选分支 ${idx + 1}`)}（${d.durationSec ?? 5}秒）`,
        `- **画面动作**：${String(d.camera || '（待补充）')}`,
        `- **口播台词**：${String(d.spoken || '（待补充）')}`,
        `- **屏幕大字**：${String(d.screenText || '—')}`
      );
    });
  }

  return lines.join('\n');
}

export function buildStoryboardCsv(graph: CanvasGraphDetail): string {
  const { orderedShots, allShotNodes } = buildOrderedShotSequence(graph.nodes, graph.edges);
  const branchShots = allShotNodes.filter((s) => !orderedShots.some((m) => m.id === s.id));
  const combined = [...orderedShots, ...branchShots];

  const headers = ['镜号', '版本分支', '叙事角色', '时长(秒)', '画面与景别动作', '口播台词', '屏幕大字', '拍摄提醒'];
  const rows = combined.map((s, idx) => {
    const d = s.data || {};
    const roleLabel = SHOT_ROLE_META[String(d.role || 'setup')]?.label || String(d.role || '');
    return [
      d.shotIndex ?? idx + 1,
      String(d.branchLabel || '主线'),
      roleLabel,
      d.durationSec ?? 5,
      d.camera || '',
      d.spoken || '',
      d.screenText || '',
      d.tips || '',
    ].map(sanitizeCsvCell);
  });

  // Prepend UTF-8 BOM so Windows Excel displays Chinese cleanly
  return '\uFEFF' + [headers.map(sanitizeCsvCell).join(','), ...rows.map((r) => r.join(','))].join('\r\n');
}

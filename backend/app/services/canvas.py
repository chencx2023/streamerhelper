from __future__ import annotations

import asyncio
import json
import uuid
from collections import defaultdict, deque
from typing import Any, AsyncGenerator

from sqlalchemy.orm import Session

from app.models import Asset, CanvasGraph, utcnow
from app.services.compliance import normalize_platform
from app.services.creator_memory import observe_canvas_user_edit


ALLOWED_NODE_TYPES = ("source", "strategy", "shot", "note")
ALLOWED_SHOT_ROLES = ("hook", "setup", "proof", "climax", "cta")


# ============================================================================
# 1. 画布实时 SSE 事件广播器（按 graph_id 隔离 + 环形版本回放缓冲）
# ============================================================================


class CanvasEventBroker:
    """In-process pub/sub + bounded version replay ring buffer for canvas SSE."""

    def __init__(self, max_history_per_graph: int = 40) -> None:
        self._subscribers: dict[str, set[asyncio.Queue[dict[str, Any]]]] = defaultdict(set)
        self._history: dict[str, deque[dict[str, Any]]] = defaultdict(lambda: deque(maxlen=max_history_per_graph))

    def publish(self, graph_id: str, event: dict[str, Any]) -> None:
        self._history[graph_id].append(event)
        dead: list[asyncio.Queue[dict[str, Any]]] = []
        for q in list(self._subscribers.get(graph_id, ())):
            try:
                q.put_nowait(event)
            except asyncio.QueueFull:
                dead.append(q)
        for q in dead:
            self._subscribers[graph_id].discard(q)

    def replay_since(self, graph_id: str, since_version: int) -> list[dict[str, Any]]:
        return [ev for ev in self._history.get(graph_id, ()) if int(ev.get("version", 0)) > since_version]

    def subscribe(self, graph_id: str) -> asyncio.Queue[dict[str, Any]]:
        q: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=64)
        self._subscribers[graph_id].add(q)
        return q

    def unsubscribe(self, graph_id: str, q: asyncio.Queue[dict[str, Any]]) -> None:
        if graph_id in self._subscribers:
            self._subscribers[graph_id].discard(q)
            if not self._subscribers[graph_id]:
                self._subscribers.pop(graph_id, None)


canvas_event_broker = CanvasEventBroker()


async def canvas_sse_stream(
    graph_id: str,
    project_id: str,
    current_version: int,
    since_version: int = 0,
    max_wait_seconds: float = 300.0,
    once: bool = False,
) -> AsyncGenerator[str, None]:
    """Yield SSE frames for real-time canvas updates with replay support."""
    connected_payload = {
        "graph_id": graph_id,
        "project_id": project_id,
        "version": current_version,
    }
    yield f"id: {current_version}\nevent: connected\ndata: {json.dumps(connected_payload, ensure_ascii=False)}\n\n"

    last_sent_version = since_version
    for missed in canvas_event_broker.replay_since(graph_id, since_version):
        ver = int(missed.get("version", current_version))
        last_sent_version = max(last_sent_version, ver)
        yield f"id: {ver}\nevent: graph_updated\ndata: {json.dumps(missed, ensure_ascii=False)}\n\n"

    if once:
        return

    q = canvas_event_broker.subscribe(graph_id)
    elapsed = 0.0
    keepalive_interval = 12.0
    try:
        while elapsed < max_wait_seconds:
            timeout = min(keepalive_interval, max_wait_seconds - elapsed)
            try:
                ev = await asyncio.wait_for(q.get(), timeout=timeout)
                ver = int(ev.get("version", current_version))
                if ver > last_sent_version:
                    last_sent_version = ver
                    yield f"id: {ver}\nevent: graph_updated\ndata: {json.dumps(ev, ensure_ascii=False)}\n\n"
            except asyncio.TimeoutError:
                elapsed += timeout
                if elapsed < max_wait_seconds:
                    yield ": keepalive\n\n"
    finally:
        canvas_event_broker.unsubscribe(graph_id, q)


# ============================================================================
# 2. 节点 Schema 归一化 & 上游引用链 (upstream_context) 解析
# ============================================================================


def _clean_str_list(val: Any) -> list[str]:
    if not isinstance(val, list):
        return []
    return [str(x).strip() for x in val if str(x).strip()]


def normalize_node(node: dict[str, Any], fallback_index: int = 0) -> dict[str, Any]:
    """Normalize a canvas node strictly into the V3_ARCHITECTURE.md §4.2 schema."""
    node_type = str(node.get("type") or "note").strip().lower()
    if node_type not in ALLOWED_NODE_TYPES:
        node_type = "note"

    node_id = str(node.get("id") or f"node_{node_type}_{uuid.uuid4().hex[:8]}").strip()
    pos_raw = node.get("position") if isinstance(node.get("position"), dict) else {}
    pos = {
        "x": float(pos_raw.get("x", 80 + fallback_index * 320)),
        "y": float(pos_raw.get("y", 160)),
    }
    raw_data = node.get("data") if isinstance(node.get("data"), dict) else {}

    if node_type == "source":
        data: dict[str, Any] = {
            "title": str(raw_data.get("title") or "灵感参考"),
            "platform": str(raw_data.get("platform") or ""),
            "coverUrl": str(raw_data.get("coverUrl") or ""),
            "summary": str(raw_data.get("summary") or ""),
            "hotComments": _clean_str_list(raw_data.get("hotComments")),
            "styleTags": _clean_str_list(raw_data.get("styleTags")),
            "url": str(raw_data.get("url") or ""),
        }
    elif node_type == "strategy":
        data = {
            "platform": normalize_platform(str(raw_data.get("platform") or "douyin")),
            "targetAudience": str(raw_data.get("targetAudience") or ""),
            "coreMessage": str(raw_data.get("coreMessage") or ""),
            "recommendedDuration": str(raw_data.get("recommendedDuration") or "45秒"),
            "algorithmFocus": _clean_str_list(raw_data.get("algorithmFocus")),
            "formatName": str(raw_data.get("formatName") or ""),
        }
    elif node_type == "shot":
        role = str(raw_data.get("role") or "setup").strip().lower()
        if role not in ALLOWED_SHOT_ROLES:
            role = "setup"
        try:
            shot_index = max(1, int(raw_data.get("shotIndex", fallback_index + 1)))
        except (TypeError, ValueError):
            shot_index = fallback_index + 1
        try:
            duration_sec = max(1, int(raw_data.get("durationSec", 6)))
        except (TypeError, ValueError):
            duration_sec = 6
        data = {
            "shotIndex": shot_index,
            "role": role,
            "durationSec": duration_sec,
            "camera": str(raw_data.get("camera") or ""),
            "spoken": str(raw_data.get("spoken") or ""),
            "screenText": str(raw_data.get("screenText") or ""),
            "tips": str(raw_data.get("tips") or ""),
            "branchLabel": str(raw_data.get("branchLabel") or ""),
        }
    else:
        data = {
            "title": str(raw_data.get("title") or "随手便签"),
            "content": str(raw_data.get("content") or ""),
        }

    # Preserve extra custom metadata keys (e.g. signalId/referenceId) if present without breaking schema
    for k, v in raw_data.items():
        if k not in data:
            data[k] = v

    return {
        "id": node_id,
        "type": node_type,
        "position": pos,
        "data": data,
    }


def normalize_edge(edge: dict[str, Any]) -> dict[str, Any] | None:
    src = str(edge.get("source") or "").strip()
    tgt = str(edge.get("target") or "").strip()
    if not src or not tgt or src == tgt:
        return None
    edge_id = str(edge.get("id") or f"edge_{src}_to_{tgt}").strip()
    out: dict[str, Any] = {
        "id": edge_id,
        "source": src,
        "target": tgt,
    }
    if edge.get("label"):
        out["label"] = str(edge["label"])
    if edge.get("type"):
        out["type"] = str(edge["type"])
    if edge.get("animated") is not None:
        out["animated"] = bool(edge["animated"])
    return out


def _summarize_node_for_context(node: dict[str, Any]) -> tuple[str, str]:
    ntype = node.get("type", "note")
    data = node.get("data") or {}
    if ntype == "source":
        title = str(data.get("title") or "参考素材")
        summary = str(data.get("skeletonSummary") or data.get("summary") or "")
        comments = data.get("hotComments") or []
        c_str = f"；热评：{' / '.join(comments[:2])}" if comments else ""
        rhythm = f"；镜头节奏：{str(data.get('cameraRhythm') or '')[:60]}" if data.get("cameraRhythm") else ""
        tone = f"；口播语气：{str(data.get('spokenTone') or '')[:60]}" if data.get("spokenTone") else ""
        return title, f"{title}（{data.get('platform') or '公开参考'}）：{summary[:240]}{rhythm}{tone}{c_str}".strip("：")
    if ntype == "strategy":
        fmt = str(data.get("formatName") or "平台策略")
        focus = "、".join((data.get("algorithmFocus") or [])[:4])
        return (
            f"策略·{data.get('platform', 'douyin')}",
            f"受众={data.get('targetAudience') or '未定'}；核心主张={data.get('coreMessage') or ''}；建议时长={data.get('recommendedDuration') or ''}；算法侧重={focus}；形式={fmt}",
        )
    if ntype == "shot":
        idx = data.get("shotIndex", "?")
        role = data.get("role", "shot")
        return (
            f"第{idx}镜({role})",
            f"画面：{data.get('camera') or ''}｜口播：{data.get('spoken') or ''}｜屏幕字：{data.get('screenText') or ''}",
        )
    title = str(data.get("title") or "便签")
    return title, f"{title}：{str(data.get('content') or '')[:140]}"


def compute_upstream_context(
    nodes: list[dict[str, Any]],
    edges: list[dict[str, Any]],
) -> dict[str, list[dict[str, Any]]]:
    """
    Build explicit upstream reference chains for every node along directed edges
    (source -> target means `source` is an upstream reference for `target`).
    BFS from each node backwards so depth=1 are direct upstream parents, depth=2 are grandparents, etc.
    """
    node_map = {str(n["id"]): n for n in nodes if isinstance(n, dict) and n.get("id")}
    incoming: dict[str, list[tuple[str, str]]] = defaultdict(list)
    for e in edges:
        src = str(e.get("source") or "")
        tgt = str(e.get("target") or "")
        lbl = str(e.get("label") or "")
        if src in node_map and tgt in node_map and src != tgt:
            incoming[tgt].append((src, lbl))

    result: dict[str, list[dict[str, Any]]] = {}
    for nid in node_map:
        chain: list[dict[str, Any]] = []
        visited = {nid}
        queue: deque[tuple[str, int, str]] = deque()
        for parent_id, edge_lbl in incoming.get(nid, []):
            if parent_id not in visited:
                visited.add(parent_id)
                queue.append((parent_id, 1, edge_lbl))

        while queue:
            cur_id, depth, rel = queue.popleft()
            cur_node = node_map[cur_id]
            label, summary = _summarize_node_for_context(cur_node)
            chain.append(
                {
                    "node_id": cur_id,
                    "type": cur_node.get("type"),
                    "depth": depth,
                    "edge_label": rel,
                    "label": label,
                    "summary": summary,
                    "data": cur_node.get("data") or {},
                }
            )
            for grand_id, grand_lbl in incoming.get(cur_id, []):
                if grand_id not in visited:
                    visited.add(grand_id)
                    queue.append((grand_id, depth + 1, grand_lbl))

        result[nid] = chain
    return result


def serialize_canvas_graph(graph: CanvasGraph, include_upstream: bool = True) -> dict[str, Any]:
    raw_nodes = json.loads(graph.nodes_json or "[]")
    raw_edges = json.loads(graph.edges_json or "[]")
    viewport = json.loads(graph.viewport_json or '{"x": 0, "y": 0, "zoom": 1}')

    nodes = [normalize_node(n, i) for i, n in enumerate(raw_nodes) if isinstance(n, dict)]
    edges = [ne for e in raw_edges if isinstance(e, dict) and (ne := normalize_edge(e)) is not None]

    if include_upstream:
        upstream_map = compute_upstream_context(nodes, edges)
        nodes_out = [{**n, "upstream_context": upstream_map.get(n["id"], [])} for n in nodes]
    else:
        nodes_out = nodes

    return {
        "id": graph.id,
        "project_id": graph.project_id,
        "account_id": graph.account_id,
        "title": graph.title,
        "platform": graph.platform,
        "dsh_session_id": graph.dsh_session_id,
        "nodes": nodes_out,
        "edges": edges,
        "viewport": viewport,
        "version": graph.version,
        "created_at": graph.created_at.isoformat(),
        "updated_at": graph.updated_at.isoformat(),
    }


def archive_source_nodes_to_assets(
    db: Session,
    project_id: str,
    account_id: str | None,
    nodes: list[dict[str, Any]],
) -> None:
    """Auto-sediment canvas source/reference nodes into project Assets so deleting from canvas never loses them."""
    if not project_id or not nodes:
        return
    for raw in nodes:
        if not isinstance(raw, dict) or str(raw.get("type") or "").lower() != "source":
            continue
        data = raw.get("data") if isinstance(raw.get("data"), dict) else {}
        title = str(data.get("title") or "").strip()[:200]
        if not title or title == "灵感参考":
            continue
        summary = str(data.get("summary") or "").strip()
        platform = str(data.get("platform") or "").strip()
        cover_url = str(data.get("coverUrl") or "").strip()
        url = str(data.get("url") or "").strip()
        hot_comments = _clean_str_list(data.get("hotComments"))[:5]
        style_tags = _clean_str_list(data.get("styleTags"))[:8]
        meta_blob = json.dumps(
            {
                "canvas_meta": {
                    "platform": platform,
                    "coverUrl": cover_url,
                    "url": url,
                    "hotComments": hot_comments,
                    "styleTags": style_tags,
                }
            },
            ensure_ascii=False,
        )
        source_ref = (url or platform or "画布参考")[:255]
        existing = (
            db.query(Asset)
            .filter(
                Asset.project_id == project_id,
                Asset.asset_type == "canvas_reference",
                Asset.title == title,
            )
            .first()
        )
        if existing:
            if summary and (not existing.content or existing.content == title):
                existing.content = summary
            existing.source_ref = source_ref or existing.source_ref
            existing.usage_conditions = meta_blob
            if style_tags:
                existing.tags_json = json.dumps(style_tags, ensure_ascii=False)
            existing.updated_at = utcnow()
        else:
            db.add(
                Asset(
                    project_id=project_id,
                    account_id=account_id,
                    asset_type="canvas_reference",
                    title=title,
                    content=summary or title,
                    source_ref=source_ref,
                    visibility="public_quotable",
                    usage_conditions=meta_blob,
                    tags_json=json.dumps(style_tags, ensure_ascii=False),
                    reusable_prep=False,
                    reuse_minutes_saved=0,
                )
            )


def _persist_and_broadcast(
    db: Session,
    graph: CanvasGraph,
    nodes: list[dict[str, Any]],
    edges: list[dict[str, Any]],
    *,
    action: str,
    changed_node_ids: list[str],
    actor: str = "ai",
    viewport: dict[str, Any] | None = None,
) -> CanvasGraph:
    # Strip derived upstream_context before saving into SQLite
    clean_nodes = [
        {k: v for k, v in normalize_node(n, i).items() if k != "upstream_context"}
        for i, n in enumerate(nodes)
    ]
    valid_ids = {n["id"] for n in clean_nodes}
    seen_edges: set[tuple[str, str, str]] = set()
    clean_edges: list[dict[str, Any]] = []
    for e in edges:
        ne = normalize_edge(e)
        if not ne:
            continue
        if ne["source"] not in valid_ids or ne["target"] not in valid_ids:
            continue
        dedup_key = (ne["source"], ne["target"], ne.get("label", ""))
        if dedup_key in seen_edges:
            continue
        seen_edges.add(dedup_key)
        clean_edges.append(ne)

    archive_source_nodes_to_assets(db, graph.project_id, graph.account_id, clean_nodes)
    graph.nodes_json = json.dumps(clean_nodes, ensure_ascii=False)
    graph.edges_json = json.dumps(clean_edges, ensure_ascii=False)
    if viewport is not None:
        graph.viewport_json = json.dumps(viewport, ensure_ascii=False)
    graph.version = int(graph.version or 1) + 1
    graph.updated_at = utcnow()
    db.commit()
    db.refresh(graph)

    canvas_event_broker.publish(
        graph.id,
        {
            "graph_id": graph.id,
            "project_id": graph.project_id,
            "version": graph.version,
            "action": action,
            "node_ids": changed_node_ids,
            "actor": actor,
            "updated_at": graph.updated_at.isoformat(),
        },
    )
    return graph


# ============================================================================
# 3. 画布高阶原子操作（供 REST API 与 dsh-plugin-canvas-tools 共享）
# ============================================================================


def apply_create_storyboard(
    db: Session,
    graph: CanvasGraph,
    *,
    platform: str,
    title: str | None,
    strategy: dict[str, Any],
    shots: list[dict[str, Any]],
    preserve_sources: bool = True,
    actor: str = "ai",
) -> tuple[CanvasGraph, list[str]]:
    """Build standard [existing sources -> strategy -> shot_1 -> shot_2 -> ...] storyboard layout."""
    norm_platform = normalize_platform(platform)
    existing_nodes = json.loads(graph.nodes_json or "[]")
    existing_edges = json.loads(graph.edges_json or "[]")

    kept_nodes: list[dict[str, Any]] = []
    kept_edges: list[dict[str, Any]] = []
    source_ids: list[str] = []
    if preserve_sources:
        for n in existing_nodes:
            if isinstance(n, dict) and n.get("type") in ("source", "note"):
                kept_nodes.append(n)
                if n.get("type") == "source":
                    source_ids.append(str(n["id"]))
        kept_ids = {str(n["id"]) for n in kept_nodes}
        kept_edges = [
            e for e in existing_edges if isinstance(e, dict) and e.get("source") in kept_ids and e.get("target") in kept_ids
        ]

    # Balanced multi-row studio grid coordinates (3 cols for <=6 nodes, 4 cols for >6 nodes)
    total_main = len(source_ids) + 1 + len(shots)
    cols_per_row = 3 if total_main <= 6 else 4
    col_gap = 382
    row_gap = 344
    start_x = 48
    start_y = 48

    def _grid_pos(slot: int) -> dict[str, int]:
        return {
            "x": start_x + (slot % cols_per_row) * col_gap,
            "y": start_y + (slot // cols_per_row) * row_gap,
        }

    # Reposition preserved source nodes cleanly into slots 0..len(source_ids)-1
    src_slot = 0
    for kn in kept_nodes:
        if kn.get("type") == "source":
            kn["position"] = _grid_pos(src_slot)
            src_slot += 1

    strategy_id = "node_strategy_main"
    strategy_node = normalize_node(
        {
            "id": strategy_id,
            "type": "strategy",
            "position": _grid_pos(src_slot),
            "data": {
                "platform": norm_platform,
                "targetAudience": strategy.get("targetAudience") or strategy.get("target_audience") or "",
                "coreMessage": strategy.get("coreMessage") or strategy.get("core_message") or "",
                "recommendedDuration": strategy.get("recommendedDuration") or strategy.get("recommended_duration") or (
                    "45秒" if norm_platform == "douyin" else "60秒 / 6图卡" if norm_platform == "xiaohongshu" else "3分钟"
                ),
                "algorithmFocus": strategy.get("algorithmFocus") or strategy.get("algorithm_focus") or (
                    ["前3秒留存", "完播率", "评论互动"] if norm_platform == "douyin"
                    else ["封面点击率", "搜索关键词", "干货收藏率"] if norm_platform == "xiaohongshu"
                    else ["信息密度", "章节完播", "弹幕与三连"]
                ),
                "formatName": strategy.get("formatName") or strategy.get("format_name") or "",
            },
        }
    )

    new_nodes: list[dict[str, Any]] = [*kept_nodes, strategy_node]
    new_edges: list[dict[str, Any]] = [*kept_edges]
    changed_ids: list[str] = [strategy_id]

    for sid in source_ids:
        new_edges.append({"id": f"edge_{sid}_to_{strategy_id}", "source": sid, "target": strategy_id, "label": "参考"})

    prev_id = strategy_id
    for idx, raw_shot in enumerate(shots, start=1):
        shot_id = str(raw_shot.get("id") or f"node_shot_{idx}")
        default_role = "hook" if idx == 1 else "setup" if idx == 2 else "proof" if idx == 3 else "cta" if idx == len(shots) else "climax"
        shot_node = normalize_node(
            {
                "id": shot_id,
                "type": "shot",
                "position": _grid_pos(src_slot + idx),
                "data": {
                    "shotIndex": raw_shot.get("shotIndex") or raw_shot.get("shot_index") or idx,
                    "role": raw_shot.get("role") or default_role,
                    "durationSec": raw_shot.get("durationSec") or raw_shot.get("duration_sec") or (4 if idx == 1 else 10),
                    "camera": raw_shot.get("camera") or "",
                    "spoken": raw_shot.get("spoken") or "",
                    "screenText": raw_shot.get("screenText") or raw_shot.get("screen_text") or "",
                    "tips": raw_shot.get("tips") or "",
                    "branchLabel": raw_shot.get("branchLabel") or raw_shot.get("branch_label") or "",
                },
            },
            fallback_index=idx - 1,
        )
        new_nodes.append(shot_node)
        changed_ids.append(shot_id)
        new_edges.append({"id": f"edge_{prev_id}_to_{shot_id}", "source": prev_id, "target": shot_id})
        prev_id = shot_id

    graph.platform = norm_platform
    if title and title.strip():
        graph.title = title.strip()[:240]

    updated = _persist_and_broadcast(
        db,
        graph,
        new_nodes,
        new_edges,
        action="create_storyboard",
        changed_node_ids=changed_ids,
        actor=actor,
    )
    return updated, changed_ids


def apply_update_node(
    db: Session,
    graph: CanvasGraph,
    node_id: str,
    patch: dict[str, Any],
    *,
    position: dict[str, float] | None = None,
    actor: str = "ai",
) -> tuple[CanvasGraph, list[str]]:
    """Patch a single node's data/position and trigger silent edit-habit learning for user edits."""
    nodes = json.loads(graph.nodes_json or "[]")
    edges = json.loads(graph.edges_json or "[]")

    found_idx = -1
    for i, n in enumerate(nodes):
        if isinstance(n, dict) and str(n.get("id")) == node_id:
            found_idx = i
            break
    if found_idx < 0:
        raise KeyError(f"节点不存在: {node_id}")

    before_node = normalize_node(nodes[found_idx], found_idx)
    merged_data = dict(before_node["data"])
    # Support camelCase or snake_case aliases gracefully
    alias_map = {
        "shot_index": "shotIndex",
        "duration_sec": "durationSec",
        "screen_text": "screenText",
        "branch_label": "branchLabel",
        "target_audience": "targetAudience",
        "core_message": "coreMessage",
        "recommended_duration": "recommendedDuration",
        "algorithm_focus": "algorithmFocus",
        "format_name": "formatName",
        "cover_url": "coverUrl",
        "hot_comments": "hotComments",
        "style_tags": "styleTags",
    }
    for k, v in (patch or {}).items():
        if v is None:
            continue
        target_key = alias_map.get(k, k)
        merged_data[target_key] = v

    after_raw = dict(before_node)
    after_raw["data"] = merged_data
    if position is not None:
        after_raw["position"] = {"x": float(position.get("x", before_node["position"]["x"])), "y": float(position.get("y", before_node["position"]["y"]))}

    after_node = normalize_node(after_raw, found_idx)
    nodes[found_idx] = after_node

    learned_facts: list[str] = []
    if actor == "user":
        learned_facts = observe_canvas_user_edit(db, graph.project_id, graph.account_id, before_node, after_node)

    updated = _persist_and_broadcast(
        db,
        graph,
        nodes,
        edges,
        action="update_node",
        changed_node_ids=[node_id],
        actor=actor,
    )
    return updated, learned_facts


def apply_add_branch(
    db: Session,
    graph: CanvasGraph,
    from_node_id: str,
    branch_label: str,
    shot_data: dict[str, Any],
    *,
    actor: str = "ai",
) -> tuple[CanvasGraph, dict[str, Any]]:
    """Create a branch shot node descending from `from_node_id` for AB comparison."""
    nodes = json.loads(graph.nodes_json or "[]")
    edges = json.loads(graph.edges_json or "[]")

    parent = next((n for n in nodes if isinstance(n, dict) and str(n.get("id")) == from_node_id), None)
    if parent is None:
        raise KeyError(f"起点节点不存在: {from_node_id}")

    parent_pos = parent.get("position") or {"x": 360, "y": 160}
    sibling_branches = sum(
        1
        for e in edges
        if isinstance(e, dict)
        and e.get("source") == from_node_id
        and str(e.get("label") or "").strip()
    )
    new_x = float(parent_pos.get("x", 360)) + 24
    new_y = float(parent_pos.get("y", 160)) + 312 * (sibling_branches + 1)

    existing_shot_indices = [
        int((n.get("data") or {}).get("shotIndex", 0))
        for n in nodes
        if isinstance(n, dict) and n.get("type") == "shot"
    ]
    next_index = (max(existing_shot_indices) + 1) if existing_shot_indices else 1
    new_id = f"node_branch_{uuid.uuid4().hex[:8]}"

    branch_node = normalize_node(
        {
            "id": new_id,
            "type": "shot",
            "position": {"x": new_x, "y": new_y},
            "data": {
                "shotIndex": shot_data.get("shotIndex") or shot_data.get("shot_index") or next_index,
                "role": shot_data.get("role") or (parent.get("data") or {}).get("role") or "setup",
                "durationSec": shot_data.get("durationSec") or shot_data.get("duration_sec") or 6,
                "camera": shot_data.get("camera") or "",
                "spoken": shot_data.get("spoken") or "",
                "screenText": shot_data.get("screenText") or shot_data.get("screen_text") or "",
                "tips": shot_data.get("tips") or "",
                "branchLabel": branch_label or shot_data.get("branchLabel") or "备选方案 B",
            },
        }
    )

    nodes.append(branch_node)
    edges.append(
        {
            "id": f"edge_{from_node_id}_to_{new_id}",
            "source": from_node_id,
            "target": new_id,
            "label": branch_label or "备选分支",
        }
    )

    updated = _persist_and_broadcast(
        db,
        graph,
        nodes,
        edges,
        action="add_branch",
        changed_node_ids=[new_id],
        actor=actor,
    )
    return updated, branch_node


def apply_delete_node(
    db: Session,
    graph: CanvasGraph,
    node_id: str,
    *,
    repair_edges: bool = True,
    actor: str = "ai",
) -> tuple[CanvasGraph, list[str]]:
    """Delete a node and automatically bridge incoming -> outgoing edges so chains stay intact."""
    nodes = json.loads(graph.nodes_json or "[]")
    edges = json.loads(graph.edges_json or "[]")

    target_node = next((n for n in nodes if isinstance(n, dict) and str(n.get("id")) == node_id), None)
    if target_node is None:
        raise KeyError(f"节点不存在: {node_id}")
    if str(target_node.get("type") or "").lower() == "source":
        archive_source_nodes_to_assets(db, graph.project_id, graph.account_id, [target_node])

    incoming_sources = [str(e["source"]) for e in edges if isinstance(e, dict) and str(e.get("target")) == node_id]
    outgoing_targets = [str(e["target"]) for e in edges if isinstance(e, dict) and str(e.get("source")) == node_id]

    remaining_nodes = [n for n in nodes if not (isinstance(n, dict) and str(n.get("id")) == node_id)]
    remaining_edges = [
        e
        for e in edges
        if isinstance(e, dict) and str(e.get("source")) != node_id and str(e.get("target")) != node_id
    ]

    repaired_ids: list[str] = []
    if repair_edges and incoming_sources and outgoing_targets:
        for src in incoming_sources:
            for tgt in outgoing_targets:
                if src != tgt:
                    remaining_edges.append({"id": f"edge_{src}_to_{tgt}", "source": src, "target": tgt})
                    repaired_ids.append(tgt)

    updated = _persist_and_broadcast(
        db,
        graph,
        remaining_nodes,
        remaining_edges,
        action="delete_node",
        changed_node_ids=[node_id, *repaired_ids],
        actor=actor,
    )
    return updated, repaired_ids

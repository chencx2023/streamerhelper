from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import Account, CanvasGraph, Project
from app.services.canvas import (
    _persist_and_broadcast,
    apply_add_branch,
    apply_create_storyboard,
    apply_delete_node,
    apply_update_node,
    archive_source_nodes_to_assets,
    canvas_sse_stream,
    normalize_edge,
    normalize_node,
    serialize_canvas_graph,
)
from app.services.compliance import normalize_platform, scan_canvas_compliance, scan_text_compliance
from app.services.creator_memory import (
    delete_creator_preference,
    list_creator_memory,
    observe_canvas_user_edit,
    remember_creator_preference,
)

router = APIRouter(prefix="/api", tags=["canvases-and-memory"])


# ============================================================================
# Pydantic Schemas
# ============================================================================


class CanvasGraphCreate(BaseModel):
    title: str = Field(default="未命名创作画布", min_length=1, max_length=240)
    platform: str = "douyin"
    account_id: str | None = None
    dsh_session_id: str = ""
    nodes: list[dict[str, Any]] = Field(default_factory=list)
    edges: list[dict[str, Any]] = Field(default_factory=list)
    viewport: dict[str, Any] = Field(default_factory=lambda: {"x": 0, "y": 0, "zoom": 1})


class CanvasGraphUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=240)
    platform: str | None = None
    account_id: str | None = None
    dsh_session_id: str | None = None
    nodes: list[dict[str, Any]] | None = None
    edges: list[dict[str, Any]] | None = None
    viewport: dict[str, Any] | None = None
    expected_version: int | None = None
    actor: str = "user"


class CanvasStoryboardCreate(BaseModel):
    platform: str = "douyin"
    title: str | None = None
    strategy: dict[str, Any] = Field(default_factory=dict)
    shots: list[dict[str, Any]] = Field(..., min_length=1, max_length=20)
    preserve_sources: bool = True
    actor: str = "ai"


class CanvasNodePatch(BaseModel):
    patch: dict[str, Any] = Field(default_factory=dict)
    position: dict[str, float] | None = None
    actor: str = "ai"


class CanvasBranchCreate(BaseModel):
    branch_label: str = "备选方案 B"
    shot_data: dict[str, Any] = Field(default_factory=dict)
    actor: str = "ai"


class ComplianceTextRequest(BaseModel):
    text: str = Field(..., min_length=1)
    platform: str = "douyin"


class CreatorPreferenceCreate(BaseModel):
    fact: str = Field(..., min_length=1, max_length=160)
    account_id: str | None = None
    source: str = "chat"
    category: str = "style"


# ============================================================================
# Helpers
# ============================================================================


def _require_project(db: Session, project_id: str) -> Project:
    proj = db.query(Project).filter(Project.id == project_id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="项目不存在")
    return proj


def _require_graph(db: Session, project_id: str, graph_id: str) -> CanvasGraph:
    graph = (
        db.query(CanvasGraph)
        .filter(CanvasGraph.id == graph_id, CanvasGraph.project_id == project_id)
        .first()
    )
    if not graph:
        raise HTTPException(status_code=404, detail="画布不存在或不属于当前项目")
    return graph


# ============================================================================
# Canvas CRUD & Reference Graph Endpoints
# ============================================================================


@router.get("/projects/{project_id}/canvases")
def list_canvases(project_id: str, db: Session = Depends(get_db)):
    _require_project(db, project_id)
    rows = (
        db.query(CanvasGraph)
        .filter(CanvasGraph.project_id == project_id)
        .order_by(CanvasGraph.updated_at.desc())
        .all()
    )
    items = []
    for g in rows:
        nodes = json.loads(g.nodes_json or "[]")
        shot_count = sum(1 for n in nodes if isinstance(n, dict) and n.get("type") == "shot")
        items.append(
            {
                "id": g.id,
                "project_id": g.project_id,
                "account_id": g.account_id,
                "title": g.title,
                "platform": g.platform,
                "dsh_session_id": g.dsh_session_id,
                "node_count": len(nodes),
                "shot_count": shot_count,
                "version": g.version,
                "created_at": g.created_at.isoformat(),
                "updated_at": g.updated_at.isoformat(),
            }
        )
    return items


@router.post("/projects/{project_id}/canvases")
def create_canvas(project_id: str, payload: CanvasGraphCreate, db: Session = Depends(get_db)):
    _require_project(db, project_id)
    account_id = payload.account_id
    if account_id:
        acc = db.query(Account).filter(Account.id == account_id, Account.project_id == project_id).first()
        if not acc:
            raise HTTPException(status_code=404, detail="指定账号不属于当前项目")
    else:
        first_acc = (
            db.query(Account)
            .filter(Account.project_id == project_id)
            .order_by(Account.created_at.asc())
            .first()
        )
        account_id = first_acc.id if first_acc else None

    clean_nodes = [normalize_node(n, i) for i, n in enumerate(payload.nodes)]
    valid_ids = {n["id"] for n in clean_nodes}
    clean_edges = [
        ne
        for e in payload.edges
        if (ne := normalize_edge(e)) is not None and ne["source"] in valid_ids and ne["target"] in valid_ids
    ]

    graph = CanvasGraph(
        project_id=project_id,
        account_id=account_id,
        title=payload.title.strip(),
        platform=normalize_platform(payload.platform),
        dsh_session_id=(payload.dsh_session_id or "").strip(),
        nodes_json=json.dumps(clean_nodes, ensure_ascii=False),
        edges_json=json.dumps(clean_edges, ensure_ascii=False),
        viewport_json=json.dumps(payload.viewport or {"x": 0, "y": 0, "zoom": 1}, ensure_ascii=False),
        version=1,
    )
    db.add(graph)
    archive_source_nodes_to_assets(db, project_id, account_id, clean_nodes)
    db.commit()
    db.refresh(graph)
    return serialize_canvas_graph(graph, include_upstream=True)


@router.get("/projects/{project_id}/canvases/{graph_id}")
def get_canvas(
    project_id: str,
    graph_id: str,
    include_upstream: bool = Query(default=True),
    db: Session = Depends(get_db),
):
    graph = _require_graph(db, project_id, graph_id)
    return serialize_canvas_graph(graph, include_upstream=include_upstream)


@router.put("/projects/{project_id}/canvases/{graph_id}")
def update_canvas(
    project_id: str,
    graph_id: str,
    payload: CanvasGraphUpdate,
    db: Session = Depends(get_db),
):
    graph = _require_graph(db, project_id, graph_id)
    if payload.expected_version is not None and payload.expected_version != graph.version:
        raise HTTPException(
            status_code=409,
            detail=f"画布版本已更新（当前版本 {graph.version}，提交版本 {payload.expected_version}），请刷新后重试",
        )

    old_nodes = json.loads(graph.nodes_json or "[]")
    old_map = {str(n.get("id")): n for n in old_nodes if isinstance(n, dict) and n.get("id")}

    if payload.title is not None:
        graph.title = payload.title.strip()
    if payload.platform is not None:
        graph.platform = normalize_platform(payload.platform)
    if payload.account_id is not None:
        if payload.account_id == "":
            graph.account_id = None
        else:
            acc = db.query(Account).filter(Account.id == payload.account_id, Account.project_id == project_id).first()
            if not acc:
                raise HTTPException(status_code=404, detail="指定账号不属于当前项目")
            graph.account_id = acc.id
    if payload.dsh_session_id is not None:
        graph.dsh_session_id = payload.dsh_session_id.strip()

    nodes = payload.nodes if payload.nodes is not None else old_nodes
    edges = payload.edges if payload.edges is not None else json.loads(graph.edges_json or "[]")

    changed_ids: list[str] = []
    learned_facts: list[str] = []
    if payload.nodes is not None:
        for i, raw_n in enumerate(nodes):
            norm_n = normalize_node(raw_n, i)
            nid = norm_n["id"]
            prev = old_map.get(nid)
            if prev is None or prev.get("data") != norm_n.get("data"):
                changed_ids.append(nid)
                if payload.actor == "user" and prev is not None:
                    learned_facts.extend(
                        observe_canvas_user_edit(db, project_id, graph.account_id, prev, norm_n)
                    )

    updated = _persist_and_broadcast(
        db,
        graph,
        nodes,
        edges,
        action="update_graph",
        changed_node_ids=changed_ids,
        actor=payload.actor or "user",
        viewport=payload.viewport,
    )
    res = serialize_canvas_graph(updated, include_upstream=True)
    if learned_facts:
        res["learned_preferences"] = learned_facts
    return res


@router.delete("/projects/{project_id}/canvases/{graph_id}")
def delete_canvas(project_id: str, graph_id: str, db: Session = Depends(get_db)):
    graph = _require_graph(db, project_id, graph_id)
    db.delete(graph)
    db.commit()
    return {"deleted": True, "id": graph_id}


# ============================================================================
# Atomic Tool Operations (used by dsh-plugin-canvas-tools & frontend)
# ============================================================================


@router.post("/projects/{project_id}/canvases/{graph_id}/storyboard")
def create_canvas_storyboard(
    project_id: str,
    graph_id: str,
    payload: CanvasStoryboardCreate,
    db: Session = Depends(get_db),
):
    graph = _require_graph(db, project_id, graph_id)
    updated, changed_ids = apply_create_storyboard(
        db,
        graph,
        platform=payload.platform,
        title=payload.title,
        strategy=payload.strategy,
        shots=payload.shots,
        preserve_sources=payload.preserve_sources,
        actor=payload.actor,
    )
    res = serialize_canvas_graph(updated, include_upstream=True)
    res["changed_node_ids"] = changed_ids
    return res


@router.patch("/projects/{project_id}/canvases/{graph_id}/nodes/{node_id}")
def patch_canvas_node(
    project_id: str,
    graph_id: str,
    node_id: str,
    payload: CanvasNodePatch,
    db: Session = Depends(get_db),
):
    graph = _require_graph(db, project_id, graph_id)
    try:
        updated, learned = apply_update_node(
            db,
            graph,
            node_id,
            payload.patch,
            position=payload.position,
            actor=payload.actor,
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    res = serialize_canvas_graph(updated, include_upstream=True)
    res["changed_node_ids"] = [node_id]
    if learned:
        res["learned_preferences"] = learned
    return res


@router.post("/projects/{project_id}/canvases/{graph_id}/nodes/{from_node_id}/branch")
def add_canvas_branch(
    project_id: str,
    graph_id: str,
    from_node_id: str,
    payload: CanvasBranchCreate,
    db: Session = Depends(get_db),
):
    graph = _require_graph(db, project_id, graph_id)
    try:
        updated, branch_node = apply_add_branch(
            db,
            graph,
            from_node_id,
            payload.branch_label,
            payload.shot_data,
            actor=payload.actor,
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    res = serialize_canvas_graph(updated, include_upstream=True)
    res["created_node"] = branch_node
    res["changed_node_ids"] = [branch_node["id"]]
    return res


@router.delete("/projects/{project_id}/canvases/{graph_id}/nodes/{node_id}")
def delete_canvas_node(
    project_id: str,
    graph_id: str,
    node_id: str,
    repair_edges: bool = Query(default=True),
    actor: str = Query(default="ai"),
    db: Session = Depends(get_db),
):
    graph = _require_graph(db, project_id, graph_id)
    try:
        updated, repaired_ids = apply_delete_node(
            db,
            graph,
            node_id,
            repair_edges=repair_edges,
            actor=actor,
        )
    except KeyError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    res = serialize_canvas_graph(updated, include_upstream=True)
    res["deleted_node_id"] = node_id
    res["repaired_target_ids"] = repaired_ids
    return res


# ============================================================================
# Compliance Scanner & Real-time SSE Events
# ============================================================================


@router.post("/projects/{project_id}/canvases/{graph_id}/compliance-check")
def check_canvas_compliance(project_id: str, graph_id: str, db: Session = Depends(get_db)):
    graph = _require_graph(db, project_id, graph_id)
    nodes = json.loads(graph.nodes_json or "[]")
    report = scan_canvas_compliance(nodes, platform=graph.platform)
    report["graph_id"] = graph.id
    report["project_id"] = graph.project_id
    return report


@router.post("/compliance/scan")
def scan_standalone_text(payload: ComplianceTextRequest):
    findings = scan_text_compliance(payload.text, platform=payload.platform, field_name="text")
    high_cnt = sum(1 for f in findings if f["severity"] == "high")
    med_cnt = sum(1 for f in findings if f["severity"] == "medium")
    low_cnt = sum(1 for f in findings if f["severity"] == "low")
    return {
        "platform": normalize_platform(payload.platform),
        "passed": high_cnt == 0,
        "counts": {"total": len(findings), "high": high_cnt, "medium": med_cnt, "low": low_cnt},
        "findings": findings,
    }


@router.get("/projects/{project_id}/canvases/{graph_id}/events")
async def stream_canvas_events(
    project_id: str,
    graph_id: str,
    since_version: int = Query(default=0, ge=0),
    once: bool = Query(default=False),
    max_wait_seconds: float = Query(default=300.0, ge=0.1, le=600.0),
    last_event_id: str | None = Header(default=None, alias="Last-Event-ID"),
    db: Session = Depends(get_db),
):
    graph = _require_graph(db, project_id, graph_id)
    cursor = since_version
    if last_event_id and last_event_id.isdigit():
        cursor = max(cursor, int(last_event_id))
    return StreamingResponse(
        canvas_sse_stream(
            graph_id=graph.id,
            project_id=project_id,
            current_version=graph.version,
            since_version=cursor,
            max_wait_seconds=max_wait_seconds,
            once=once,
        ),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


# ============================================================================
# Creator Memory Endpoints (for dsh-plugin-creator-memory & Light Profile)
# ============================================================================


@router.get("/projects/{project_id}/creator-memory")
def get_creator_memory(
    project_id: str,
    account_id: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    _require_project(db, project_id)
    return list_creator_memory(db, project_id, account_id=account_id)


@router.post("/projects/{project_id}/creator-memory/preferences")
def add_creator_preference(
    project_id: str,
    payload: CreatorPreferenceCreate,
    db: Session = Depends(get_db),
):
    _require_project(db, project_id)
    try:
        return remember_creator_preference(
            db,
            project_id,
            fact=payload.fact,
            account_id=payload.account_id,
            source=payload.source,
            category=payload.category,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.delete("/projects/{project_id}/creator-memory/preferences/{memory_id}")
def remove_creator_preference(
    project_id: str,
    memory_id: str,
    account_id: str | None = Query(default=None),
    db: Session = Depends(get_db),
):
    _require_project(db, project_id)
    removed = delete_creator_preference(db, project_id, memory_id=memory_id, account_id=account_id)
    if not removed:
        raise HTTPException(status_code=404, detail="未找到该条偏好记忆")
    return {"deleted": True, "id": memory_id}

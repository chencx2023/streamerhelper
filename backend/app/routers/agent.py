from __future__ import annotations

import json
from typing import Any, AsyncGenerator

import httpx
from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app import db as app_db
from app.config import ROOT_DIR, settings
from app.db import get_db
from app.models import CanvasGraph, Project, utcnow
from app.services.canvas import serialize_canvas_graph
from app.services.compliance import normalize_platform

router = APIRouter(prefix="/api", tags=["dsh-agent"])


class AgentChatRequest(BaseModel):
    message: str = Field(..., min_length=1)
    project_id: str = Field(..., min_length=1)
    graph_id: str | None = None
    account_id: str | None = None
    session_id: str | None = None
    platform: str | None = None
    selected_node_id: str | None = None
    active_skill: str | None = None
    model: str | None = None


class CanvasChatRequest(BaseModel):
    message: str = Field(..., min_length=1)
    account_id: str | None = None
    session_id: str | None = None
    platform: str | None = None
    selected_node_id: str | None = None
    active_skill: str | None = None
    model: str | None = None


class SessionForkRequest(BaseModel):
    boundary_seq: int | None = None
    project_id: str | None = None
    graph_id: str | None = None
    account_id: str | None = None
    platform: str | None = None
    model: str | None = None
    clone_canvas: bool = False
    new_canvas_title: str | None = None


def _dsh_base() -> str:
    return settings.dsh_internal_url.rstrip("/")


def _scan_local_skills_fallback() -> list[dict[str, Any]]:
    """Fallback skill catalog reader when DSH runtime is offline (reads dsh-workspace/skills/*/SKILL.md)."""
    skills_dir = ROOT_DIR / "dsh-workspace" / "skills"
    if not skills_dir.exists():
        return []
    out: list[dict[str, Any]] = []
    for skill_md in sorted(skills_dir.glob("*/SKILL.md")):
        name = skill_md.parent.name
        desc = ""
        try:
            text = skill_md.read_text(encoding="utf-8")
            if text.startswith("---"):
                parts = text.split("---", 2)
                if len(parts) >= 3:
                    for line in parts[1].splitlines():
                        if line.strip().startswith("description:"):
                            desc = line.split(":", 1)[1].strip().strip('"').strip("'")
                            break
        except OSError:
            pass
        out.append(
            {
                "name": name,
                "description": desc,
                "when_to_use": "",
                "source": "custom",
                "model_invocable": True,
                "user_invocable": True,
            }
        )
    return out


def _sync_graph_session_id(project_id: str, graph_id: str, session_id: str) -> None:
    if not (project_id and graph_id and session_id):
        return
    db = app_db.SessionLocal()
    try:
        graph = (
            db.query(CanvasGraph)
            .filter(CanvasGraph.id == graph_id, CanvasGraph.project_id == project_id)
            .first()
        )
        if graph and graph.dsh_session_id != session_id:
            graph.dsh_session_id = session_id
            graph.updated_at = utcnow()
            db.commit()
    finally:
        db.close()


async def _proxy_dsh_chat_stream(payload: dict[str, Any]) -> AsyncGenerator[str, None]:
    url = f"{_dsh_base()}/chat/stream"
    project_id = str(payload.get("project_id") or "")
    graph_id = str(payload.get("graph_id") or "")

    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(180.0, connect=10.0), trust_env=False) as client:
            async with client.stream("POST", url, json=payload, headers={"Accept": "text/event-stream"}) as resp:
                if resp.status_code >= 400:
                    raw_err = await resp.aread()
                    detail = raw_err.decode("utf-8", errors="replace")
                    try:
                        parsed = json.loads(detail)
                        detail = str(parsed.get("detail") or detail)
                    except Exception:
                        pass
                    yield f"event: error\ndata: {json.dumps({'message': detail, 'status': resp.status_code}, ensure_ascii=False)}\n\n"
                    return

                current_event = ""
                async for line in resp.aiter_lines():
                    if line.startswith("event:"):
                        current_event = line.split(":", 1)[1].strip()
                    elif line.startswith("data:") and current_event == "session" and graph_id:
                        try:
                            data_obj = json.loads(line.split(":", 1)[1].strip())
                            sid = str(data_obj.get("session_id") or "")
                            if sid:
                                _sync_graph_session_id(project_id, graph_id, sid)
                        except Exception:
                            pass
                    yield f"{line}\n"
    except httpx.ConnectError:
        err = {"message": "DSH Agent 运行时未启动，请确认 127.0.0.1:3080 服务已运行", "code": "DSH_OFFLINE"}
        yield f"event: error\ndata: {json.dumps(err, ensure_ascii=False)}\n\n"
    except Exception as exc:
        err = {"message": f"DSH 对话桥接异常: {exc}", "code": "DSH_BRIDGE_ERROR"}
        yield f"event: error\ndata: {json.dumps(err, ensure_ascii=False)}\n\n"


@router.get("/agent/health")
async def agent_health():
    try:
        async with httpx.AsyncClient(timeout=3.0, trust_env=False) as client:
            resp = await client.get(f"{_dsh_base()}/health")
            if resp.status_code == 200:
                return resp.json()
            return {"status": "degraded", "http_status": resp.status_code, "dsh_url": _dsh_base()}
    except Exception as exc:
        return {
            "status": "offline",
            "runtime": "deepseek-harness",
            "dsh_url": _dsh_base(),
            "detail": str(exc),
        }


@router.get("/agent/skills")
async def list_agent_skills():
    try:
        async with httpx.AsyncClient(timeout=4.0, trust_env=False) as client:
            resp = await client.get(f"{_dsh_base()}/skills")
            if resp.status_code == 200:
                data = resp.json()
                data["source_mode"] = "dsh_live"
                return data
    except Exception:
        pass
    return {"skills": _scan_local_skills_fallback(), "source_mode": "filesystem_fallback"}


@router.get("/agent/tools")
async def list_agent_tools():
    try:
        async with httpx.AsyncClient(timeout=4.0, trust_env=False) as client:
            resp = await client.get(f"{_dsh_base()}/tools")
            if resp.status_code == 200:
                return resp.json()
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"DSH 服务暂不可用: {exc}") from exc
    raise HTTPException(status_code=502, detail="DSH 工具列表读取失败")


@router.get("/agent/sessions/{session_id}/messages")
async def get_agent_session_messages(session_id: str):
    try:
        async with httpx.AsyncClient(timeout=6.0, trust_env=False) as client:
            resp = await client.get(f"{_dsh_base()}/sessions/{session_id}/messages")
            if resp.status_code == 404:
                raise HTTPException(status_code=404, detail="DSH 会话不存在")
            resp.raise_for_status()
            return resp.json()
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"无法读取 DSH 会话记录: {exc}") from exc


@router.post("/agent/sessions/{session_id}/fork")
async def fork_agent_session(
    session_id: str,
    payload: SessionForkRequest,
    db: Session = Depends(get_db),
):
    new_graph_id = payload.graph_id
    if payload.clone_canvas and payload.project_id and payload.graph_id:
        src = (
            db.query(CanvasGraph)
            .filter(CanvasGraph.id == payload.graph_id, CanvasGraph.project_id == payload.project_id)
            .first()
        )
        if not src:
            raise HTTPException(status_code=404, detail="待分叉的源画布不存在")
        cloned = CanvasGraph(
            project_id=src.project_id,
            account_id=src.account_id,
            title=(payload.new_canvas_title or f"{src.title}（分支）")[:240],
            platform=normalize_platform(payload.platform or src.platform),
            dsh_session_id="",
            nodes_json=src.nodes_json,
            edges_json=src.edges_json,
            viewport_json=src.viewport_json,
            version=1,
        )
        db.add(cloned)
        db.commit()
        db.refresh(cloned)
        new_graph_id = cloned.id

    req_body = {
        "boundary_seq": payload.boundary_seq,
        "project_id": payload.project_id,
        "graph_id": new_graph_id,
        "account_id": payload.account_id,
        "platform": payload.platform,
        "model": payload.model,
    }
    try:
        async with httpx.AsyncClient(timeout=15.0, trust_env=False) as client:
            resp = await client.post(f"{_dsh_base()}/sessions/{session_id}/fork", json=req_body)
            if resp.status_code == 404:
                raise HTTPException(status_code=404, detail="源 DSH 会话不存在或为空，无法分叉")
            resp.raise_for_status()
            data = resp.json()
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"DSH 会话分叉失败: {exc}") from exc

    new_sid = str(data.get("session_id") or "")
    if new_sid and payload.project_id and new_graph_id:
        _sync_graph_session_id(payload.project_id, new_graph_id, new_sid)
        data["graph_id"] = new_graph_id
    return data


def _build_selected_node_context(graph: CanvasGraph, selected_node_id: str) -> str:
    """Summarize the selected canvas node and its upstream reference chain for DSH."""
    if not selected_node_id:
        return ""
    detail = serialize_canvas_graph(graph, include_upstream=True)
    node = next((n for n in detail.get("nodes", []) if n.get("id") == selected_node_id), None)
    if not node:
        return ""
    ntype = str(node.get("type") or "")
    data = node.get("data") or {}
    lines: list[str] = []
    if ntype == "shot":
        idx = data.get("shotIndex", "?")
        role = data.get("role", "shot")
        branch = f"｜分支:{data.get('branchLabel')}" if data.get("branchLabel") else ""
        lines.append(
            f"选中节点：id={selected_node_id}｜第{idx}镜({role}，{data.get('durationSec', 5)}s{branch})"
        )
        if data.get("camera"):
            lines.append(f"  画面：{str(data['camera'])[:140]}")
        if data.get("spoken"):
            lines.append(f"  口播：{str(data['spoken'])[:180]}")
        if data.get("screenText"):
            lines.append(f"  屏幕字：{str(data['screenText'])[:80]}")
        if data.get("tips"):
            lines.append(f"  提示：{str(data['tips'])[:80]}")
    elif ntype == "strategy":
        focus = "、".join((data.get("algorithmFocus") or [])[:4])
        lines.append(
            f"选中节点：id={selected_node_id}｜平台策略({data.get('platform', graph.platform)}，{data.get('recommendedDuration', '')})"
        )
        if data.get("coreMessage"):
            lines.append(f"  核心主张：{str(data['coreMessage'])[:140]}")
        if data.get("targetAudience"):
            lines.append(f"  受众：{str(data['targetAudience'])[:100]}")
        if focus:
            lines.append(f"  算法重点：{focus}")
    elif ntype == "source":
        lines.append(
            f"选中节点：id={selected_node_id}｜灵感/对标({data.get('platform') or '公开参考'})《{data.get('title', '')}》"
        )
        if data.get("skeletonFormula"):
            lines.append(f"  爆款骨架公式：{str(data['skeletonFormula'])[:120]}")
        if data.get("skeletonSummary"):
            lines.append(f"  时间轴骨架：{str(data['skeletonSummary'])[:240]}")
        elif data.get("summary"):
            lines.append(f"  摘要：{str(data['summary'])[:180]}")
        if data.get("cameraRhythm"):
            lines.append(f"  镜头节奏：{str(data['cameraRhythm'])[:100]}")
        if data.get("spokenTone"):
            lines.append(f"  口播语气：{str(data['spokenTone'])[:100]}")
        comments = data.get("hotComments") or []
        if comments:
            lines.append(f"  热评：{' / '.join(str(c)[:60] for c in comments[:2])}")
    else:
        lines.append(
            f"选中节点：id={selected_node_id}｜便签《{data.get('title', '便签')}》：{str(data.get('content') or '')[:160]}"
        )

    upstream = node.get("upstream_context") or []
    if upstream:
        lines.append("上游连线参考（沿连线反向读取，改写/生成时必须尊重并吸收）：")
        for u in upstream[:6]:
            rel = f"[{u['edge_label']}]" if u.get("edge_label") else ""
            lines.append(
                f"  - depth={u.get('depth', 1)} {rel} {u.get('label', u.get('node_id'))}：{str(u.get('summary') or '')[:140]}"
            )
    return "\n".join(lines)[:960]


@router.post("/agent/chat/stream")
async def stream_agent_chat(payload: AgentChatRequest, db: Session = Depends(get_db)):
    proj = db.query(Project).filter(Project.id == payload.project_id).first()
    if not proj:
        raise HTTPException(status_code=404, detail="项目不存在")

    resolved_session_id = (payload.session_id or "").strip() or None
    resolved_account_id = payload.account_id
    resolved_platform = payload.platform
    selected_node_context = ""

    if payload.graph_id:
        graph = (
            db.query(CanvasGraph)
            .filter(CanvasGraph.id == payload.graph_id, CanvasGraph.project_id == payload.project_id)
            .first()
        )
        if not graph:
            raise HTTPException(status_code=404, detail="画布不存在或不属于当前项目")
        if not resolved_session_id and graph.dsh_session_id:
            resolved_session_id = graph.dsh_session_id
        if not resolved_account_id and graph.account_id:
            resolved_account_id = graph.account_id
        if not resolved_platform:
            resolved_platform = graph.platform
        if payload.selected_node_id:
            selected_node_context = _build_selected_node_context(graph, payload.selected_node_id)

    upstream_body = {
        "message": payload.message,
        "project_id": payload.project_id,
        "graph_id": payload.graph_id,
        "account_id": resolved_account_id,
        "session_id": resolved_session_id,
        "platform": normalize_platform(resolved_platform) if resolved_platform else "douyin",
        "selected_node_id": payload.selected_node_id,
        "selected_node_context": selected_node_context or None,
        "active_skill": payload.active_skill,
        "model": payload.model,
        "skip_graph_bind": True,  # FastAPI owns syncing canvas_graphs.dsh_session_id
    }

    return StreamingResponse(
        _proxy_dsh_chat_stream(upstream_body),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/projects/{project_id}/canvases/{graph_id}/chat/stream")
async def stream_canvas_chat(
    project_id: str,
    graph_id: str,
    payload: CanvasChatRequest,
    db: Session = Depends(get_db),
):
    merged = AgentChatRequest(
        message=payload.message,
        project_id=project_id,
        graph_id=graph_id,
        account_id=payload.account_id,
        session_id=payload.session_id,
        platform=payload.platform,
        selected_node_id=payload.selected_node_id,
        active_skill=payload.active_skill,
        model=payload.model,
    )
    return await stream_agent_chat(merged, db=db)


@router.post("/projects/{project_id}/canvases/{graph_id}/chat/fork")
async def fork_canvas_chat(
    project_id: str,
    graph_id: str,
    payload: SessionForkRequest,
    db: Session = Depends(get_db),
):
    graph = (
        db.query(CanvasGraph)
        .filter(CanvasGraph.id == graph_id, CanvasGraph.project_id == project_id)
        .first()
    )
    if not graph:
        raise HTTPException(status_code=404, detail="画布不存在或不属于当前项目")
    if not graph.dsh_session_id:
        raise HTTPException(status_code=400, detail="当前画布尚未绑定 DSH 对话会话，无法分叉")

    req = SessionForkRequest(
        boundary_seq=payload.boundary_seq,
        project_id=project_id,
        graph_id=graph_id,
        account_id=payload.account_id or graph.account_id,
        platform=payload.platform or graph.platform,
        model=payload.model,
        clone_canvas=payload.clone_canvas,
        new_canvas_title=payload.new_canvas_title,
    )
    return await fork_agent_session(graph.dsh_session_id, req, db=db)

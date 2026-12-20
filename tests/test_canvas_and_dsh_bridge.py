from __future__ import annotations

import json
from typing import Any

import httpx
import pytest


def _first_project_id(client) -> str:
    projects = client.get("/api/projects").json()
    assert projects
    return projects[0]["id"]


def test_canvas_crud_upstream_context_and_project_isolation(client):
    pid = _first_project_id(client)
    other_proj = client.post("/api/projects", json={"name": "隔离测试项目"}).json()
    other_pid = other_proj["id"]

    # Create canvas with an initial source node
    created = client.post(
        f"/api/projects/{pid}/canvases",
        json={
            "title": "高中做题王二创拓展",
            "platform": "douyin",
            "nodes": [
                {
                    "id": "node_src_1",
                    "type": "source",
                    "position": {"x": 40, "y": 160},
                    "data": {
                        "title": "高中做题王二创爆款拆解",
                        "platform": "抖音",
                        "summary": "高能卡点+夸张解题爽感反转",
                        "hotComments": ["看爽了，求职场版", "这个节奏太上头了"],
                        "styleTags": ["高能反转", "短平快"],
                    },
                }
            ],
        },
    )
    assert created.status_code == 200
    graph = created.json()
    gid = graph["id"]
    assert graph["version"] == 1
    assert graph["platform"] == "douyin"

    # Cross-project access must be blocked (404)
    assert client.get(f"/api/projects/{other_pid}/canvases/{gid}").status_code == 404

    # Create storyboard via atomic endpoint (preserves source node & wires source -> strategy -> shots)
    sb_resp = client.post(
        f"/api/projects/{pid}/canvases/{gid}/storyboard",
        json={
            "platform": "douyin",
            "title": "打工人改PPT版做题王",
            "strategy": {
                "targetAudience": "每天被甲方改稿折磨的职场打工人",
                "coreMessage": "把做题王爽感节奏搬进职场反杀改稿现场",
                "recommendedDuration": "45秒",
                "algorithmFocus": ["前3秒留存", "完播率", "评论互动"],
                "formatName": "反差爽感实景口播",
            },
            "shots": [
                {
                    "shotIndex": 1,
                    "role": "hook",
                    "durationSec": 4,
                    "camera": "近景俯拍键盘，红笔圈出第18版文件名",
                    "spoken": "周五晚六点甲方让你再改第18版，你是忍还是掀桌？",
                    "screenText": "第18版最终不改版.pptx",
                    "tips": "第一秒无寒暄直接敲键盘进动作",
                },
                {
                    "shotIndex": 2,
                    "role": "setup",
                    "durationSec": 10,
                    "camera": "手部特写打开对比表格",
                    "spoken": "普通人只会通宵硬改，但做题王选手直接套三步模板。",
                    "screenText": "硬改3小时 vs 套模版5分钟",
                },
                {
                    "shotIndex": 3,
                    "role": "proof",
                    "durationSec": 16,
                    "camera": "屏幕录屏演示3个快捷键自动对齐",
                    "spoken": "第一步锁定母版字体，第二步一键批改配色，第三步把改动记录甩回群里。",
                    "screenText": "3步反杀改稿",
                },
                {
                    "shotIndex": 4,
                    "role": "cta",
                    "durationSec": 6,
                    "camera": "合上电脑起身下班",
                    "spoken": "你最多被改过几版？评论区报个数，我挑最离谱的出下期。",
                    "screenText": "评论区报改稿次数",
                },
            ],
        },
    )
    assert sb_resp.status_code == 200
    sb = sb_resp.json()
    assert sb["version"] == 2
    assert len(sb["nodes"]) == 6  # 1 source + 1 strategy + 4 shots

    # Verify explicit upstream_context reference chain on shot 2 -> [shot_1 (d=1), strategy (d=2), source (d=3)]
    nodes_by_id = {n["id"]: n for n in sb["nodes"]}
    shot2_upstream = nodes_by_id["node_shot_2"]["upstream_context"]
    upstream_ids = [(u["node_id"], u["depth"]) for u in shot2_upstream]
    assert ("node_shot_1", 1) in upstream_ids
    assert ("node_strategy_main", 2) in upstream_ids
    assert ("node_src_1", 3) in upstream_ids

    # Add AB branch from shot 1
    branch_resp = client.post(
        f"/api/projects/{pid}/canvases/{gid}/nodes/node_shot_1/branch",
        json={
            "branch_label": "方案B：算账开场",
            "shot_data": {
                "role": "hook",
                "durationSec": 4,
                "camera": "俯拍白纸写下 18版=6小时",
                "spoken": "改一版PPT亏掉你半顿火锅钱，这笔账你算过没？",
                "screenText": "18版 = 白干6小时",
            },
        },
    )
    assert branch_resp.status_code == 200
    branch_data = branch_resp.json()
    branch_node_id = branch_data["created_node"]["id"]
    assert branch_data["version"] == 3

    # Delete shot 2 and verify automatic edge repair bridges node_shot_1 -> node_shot_3
    del_resp = client.delete(f"/api/projects/{pid}/canvases/{gid}/nodes/node_shot_2")
    assert del_resp.status_code == 200
    del_data = del_resp.json()
    assert del_data["version"] == 4
    edges_pairs = {(e["source"], e["target"]) for e in del_data["edges"]}
    assert ("node_shot_1", "node_shot_3") in edges_pairs
    assert branch_node_id in {n["id"] for n in del_data["nodes"]}

    # Optimistic lock conflict on stale expected_version
    stale = client.put(
        f"/api/projects/{pid}/canvases/{gid}",
        json={"title": "冲突标题", "expected_version": 1},
    )
    assert stale.status_code == 409

    # Verify source node was auto-sedimented into project Asset Library and survives deletion
    assets_before = client.get(f"/api/projects/{pid}/assets?asset_type=canvas_reference").json()
    assert any(a["title"] == "高中做题王二创爆款拆解" for a in assets_before)

    del_src = client.delete(f"/api/projects/{pid}/canvases/{gid}/nodes/node_src_1")
    assert del_src.status_code == 200
    assert "node_src_1" not in {n["id"] for n in del_src.json()["nodes"]}
    assets_after = client.get(f"/api/projects/{pid}/assets?asset_type=canvas_reference").json()
    assert any(a["title"] == "高中做题王二创爆款拆解" for a in assets_after)

    # SSE replay delivers graph_updated events with node_ids
    sse_resp = client.get(f"/api/projects/{pid}/canvases/{gid}/events?since_version=1&once=true")
    assert sse_resp.status_code == 200
    sse_body = sse_resp.text
    assert "event: connected" in sse_body
    assert "event: graph_updated" in sse_body
    assert "create_storyboard" in sse_body


def test_compliance_scanner_and_creator_memory_silent_learning(client):
    pid = _first_project_id(client)
    graph = client.post(
        f"/api/projects/{pid}/canvases",
        json={
            "title": "合规扫雷测试画布",
            "platform": "douyin",
            "nodes": [
                {
                    "id": "shot_risk",
                    "type": "shot",
                    "position": {"x": 100, "y": 100},
                    "data": {
                        "shotIndex": 1,
                        "role": "hook",
                        "durationSec": 5,
                        "camera": "真人出镜对镜头说话",
                        "spoken": "家人们谁懂啊，这款全网第一的工具100%省时间，赶紧加微信领取！",
                        "screenText": "全网最低 100%有效",
                    },
                }
            ],
        },
    ).json()
    gid = graph["id"]

    # Compliance check catches high-risk ad law + off-platform redirect + AI cliché
    report = client.post(f"/api/projects/{pid}/canvases/{gid}/compliance-check").json()
    assert report["passed"] is False
    assert report["risk_level"] == "high"
    assert report["counts"]["high"] >= 3
    matched_terms = {f["term"] for n in report["nodes"] for f in n["findings"]}
    assert "全网第一" in matched_terms
    assert "100%" in matched_terms
    assert "加微信" in matched_terms
    assert "家人们谁懂啊" in matched_terms

    # Standalone compliance scan works too
    quick = client.post(
        "/api/compliance/scan",
        json={"text": "保过稳赚不赔", "platform": "xiaohongshu"},
    ).json()
    assert quick["passed"] is False
    assert quick["counts"]["high"] == 2

    # User manually edits the shot: deletes cliché, shortens spoken text, switches from face-showing to hand-shot
    patch_resp = client.patch(
        f"/api/projects/{pid}/canvases/{gid}/nodes/shot_risk",
        json={
            "actor": "user",
            "patch": {
                "camera": "手部俯拍桌面与录屏",
                "spoken": "三步省下两小时，直接看操作。",
            },
        },
    )
    assert patch_resp.status_code == 200
    learned = patch_resp.json().get("learned_preferences") or []
    assert len(learned) >= 2

    # Creator memory prompt snippet stays compact (<= 300 chars) and includes learned habits
    mem = client.get(f"/api/projects/{pid}/creator-memory").json()
    assert mem["prompt_char_count"] <= 300
    assert any("家人们谁懂啊" in m["fact"] for m in mem["memories"])
    assert any("不露脸" in m["fact"] for m in mem["memories"])

    # Explicit preference add + deduplicate + delete
    add1 = client.post(
        f"/api/projects/{pid}/creator-memory/preferences",
        json={"fact": "我语速偏快，喜欢犀利吐槽", "category": "pacing"},
    ).json()
    assert add1["saved"] is True
    assert add1["deduplicated"] is False
    add2 = client.post(
        f"/api/projects/{pid}/creator-memory/preferences",
        json={"fact": "我语速偏快，喜欢犀利吐槽", "category": "pacing"},
    ).json()
    assert add2["deduplicated"] is True

    mem_id = add1["memory"]["id"]
    del_mem = client.delete(f"/api/projects/{pid}/creator-memory/preferences/{mem_id}")
    assert del_mem.status_code == 200


def test_agent_bridge_skills_stream_and_fork(client, monkeypatch: pytest.MonkeyPatch):
    pid = _first_project_id(client)
    graph = client.post(
        f"/api/projects/{pid}/canvases",
        json={"title": "DSH 桥接测试画布", "platform": "bilibili"},
    ).json()
    gid = graph["id"]

    # Skills endpoint returns all 5 core skills even when DSH process is offline (filesystem fallback)
    skills_resp = client.get("/api/agent/skills")
    assert skills_resp.status_code == 200
    skill_names = {s["name"] for s in skills_resp.json()["skills"]}
    assert {
        "idea-clarifier",
        "platform-strategy",
        "storyboard-director",
        "style-imitation",
        "compliance-and-review",
    }.issubset(skill_names)

    # Add wired source -> shot nodes so we can verify selected_node_context upstream propagation
    client.put(
        f"/api/projects/{pid}/canvases/{gid}",
        json={
            "nodes": [
                {
                    "id": "src_ctx",
                    "type": "source",
                    "position": {"x": 40, "y": 100},
                    "data": {
                        "title": "职场反差爆款参考",
                        "platform": "B站",
                        "summary": "用真实时间对比打脸无效加班",
                        "hotComments": ["太真实了每周五都这样"],
                    },
                },
                {
                    "id": "shot_ctx_2",
                    "type": "shot",
                    "position": {"x": 420, "y": 100},
                    "data": {
                        "shotIndex": 2,
                        "role": "setup",
                        "durationSec": 8,
                        "camera": "近景拍电脑桌面",
                        "spoken": "周五六点又改需求",
                        "screenText": "第18版",
                    },
                },
            ],
            "edges": [{"id": "e_ctx", "source": "src_ctx", "target": "shot_ctx_2", "label": "参考"}],
            "actor": "user",
        },
    )

    captured_stream_payloads: list[dict[str, Any]] = []

    # Mock httpx.AsyncClient to test FastAPI SSE streaming proxy + automatic dsh_session_id binding + fork
    class _FakeStreamResponse:
        status_code = 200

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def aiter_lines(self):
            lines = [
                "event: session",
                f'data: {json.dumps({"session_id": "dsh_mock_abc123", "project_id": pid, "graph_id": gid})}',
                "",
                "event: text_delta",
                'data: {"delta": "先问你两个小问题：想发在哪个平台？"}',
                "",
                "event: done",
                'data: {"session_id": "dsh_mock_abc123", "final_text": "先问你两个小问题：想发在哪个平台？", "tool_calls": []}',
                "",
            ]
            for line in lines:
                yield line

    class _FakePostResponse:
        status_code = 200

        def __init__(self, payload: dict[str, Any]):
            self._payload = payload

        def raise_for_status(self):
            return None

        def json(self):
            return self._payload

    class _FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        def stream(self, method: str, url: str, **kwargs):
            assert method == "POST"
            assert url.endswith("/chat/stream")
            if "json" in kwargs and isinstance(kwargs["json"], dict):
                captured_stream_payloads.append(kwargs["json"])
            return _FakeStreamResponse()

        async def post(self, url: str, **kwargs):
            assert "/fork" in url
            return _FakePostResponse(
                {
                    "session_id": "dsh_mock_forked_456",
                    "parent_session_id": "dsh_mock_abc123",
                    "inherited_event_count": 6,
                }
            )

    monkeypatch.setattr(httpx, "AsyncClient", _FakeAsyncClient)

    stream_resp = client.post(
        f"/api/projects/{pid}/canvases/{gid}/chat/stream",
        json={
            "message": "把第 2 镜改得更接地气",
            "selected_node_id": "shot_ctx_2",
        },
    )
    assert stream_resp.status_code == 200
    assert "dsh_mock_abc123" in stream_resp.text
    assert "先问你两个小问题" in stream_resp.text
    assert captured_stream_payloads
    sent_ctx = captured_stream_payloads[-1].get("selected_node_context") or ""
    assert "shot_ctx_2" in sent_ctx
    assert "职场反差爆款参考" in sent_ctx
    assert "太真实了每周五都这样" in sent_ctx

    # Verify canvas_graphs.dsh_session_id was persisted automatically
    refreshed = client.get(f"/api/projects/{pid}/canvases/{gid}").json()
    assert refreshed["dsh_session_id"] == "dsh_mock_abc123"

    # Fork canvas chat + clone canvas
    fork_resp = client.post(
        f"/api/projects/{pid}/canvases/{gid}/chat/fork",
        json={"clone_canvas": True, "new_canvas_title": "B站深度版分支", "platform": "bilibili"},
    )
    assert fork_resp.status_code == 200
    fork_data = fork_resp.json()
    assert fork_data["session_id"] == "dsh_mock_forked_456"
    assert fork_data["graph_id"] != gid

    cloned = client.get(f"/api/projects/{pid}/canvases/{fork_data['graph_id']}").json()
    assert cloned["dsh_session_id"] == "dsh_mock_forked_456"
    assert cloned["title"] == "B站深度版分支"

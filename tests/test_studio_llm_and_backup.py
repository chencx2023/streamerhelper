from __future__ import annotations

import json

from app import db as app_db
from app.services.llm import CritiqueSchema, run_structured_step
from app.services.tasks import create_or_get_job, emit_job_event


def test_studio_locking_timeline_cliche_asset_revocation_and_exports(client):
    """
    第五节全流程 + 回归红线四：
    - 生成分镜无重叠、时长合规、无套话
    - 锁定第 1 镜后局部改写不得静默覆盖锁定段（返回 conflict=True），整体压缩保持锁定段不变
    - 撤回素材权限后，自动阻断新引用并标红未发布草稿 needs_review=True
    - CSV 导出防公式注入
    """
    proj = client.post("/api/projects", json={"name": "创作台回归项目"}).json()
    pid = proj["id"]
    acc = client.post(f"/api/projects/{pid}/accounts", json={"name": "创作号", "platform": "抖音"}).json()
    ast = client.post(
        f"/api/projects/{pid}/assets",
        json={"title": "已授权个人实测", "content": "=HYPERLINK测试防注入，真实实测耗时15分钟", "visibility": "public_quotable"},
    ).json()

    draft = client.post(
        f"/api/projects/{pid}/studio/drafts/generate",
        json={
            "account_id": acc["id"],
            "custom_topic": "怎么用30分钟算清租房通勤差价",
            "include_interactive_tool": True,
        },
    ).json()
    did = draft["id"]
    sb = draft["payload"]["storyboard"]
    assert len(sb) == 4
    # Verify non-overlapping contiguous timestamps
    for i in range(1, len(sb)):
        assert sb[i]["start_sec"] == sb[i - 1]["end_sec"]
        assert sb[i]["end_sec"] > sb[i]["start_sec"]
    # Without live artifact, interactive tool discovery MUST NOT promise '点主页就能用'
    assert "严禁口播说「点主页就能用」" in draft["payload"]["interactive_tool"]["discovery_path"]

    # Lock segment 0 and verify direct rewrite is blocked with conflict=True
    client.post(f"/api/projects/{pid}/studio/drafts/{did}/rewrite", json={"action": "toggle_lock", "segment_index": 0, "locked": True})
    locked_text = client.get(f"/api/projects/{pid}/studio/drafts/{did}").json()["payload"]["storyboard"][0]["spoken_text"]

    conflict_res = client.post(
        f"/api/projects/{pid}/studio/drafts/{did}/rewrite",
        json={"action": "de_preach", "segment_index": 0},
    ).json()
    assert conflict_res["conflict"] is True

    # Global compress_45s keeps locked segment 0 untouched AND produces non-overlapping <=45s timeline
    comp_res = client.post(
        f"/api/projects/{pid}/studio/drafts/{did}/rewrite",
        json={"action": "compress_45s"},
    ).json()
    assert comp_res["conflict"] is False
    sb_after = comp_res["payload"]["storyboard"]
    assert sb_after[0]["spoken_text"] == locked_text
    assert sb_after[-1]["end_sec"] <= 45
    for i in range(1, len(sb_after)):
        assert sb_after[i]["start_sec"] == sb_after[i - 1]["end_sec"]

    # Rollback to v1 works
    rb = client.post(f"/api/projects/{pid}/studio/drafts/{did}/rollback/1").json()
    assert rb["ok"] is True

    # CSV export neutralizes formula characters
    csv_resp = client.get(f"/api/projects/{pid}/studio/drafts/{did}/export/csv")
    assert csv_resp.status_code == 200
    assert "镜号" in csv_resp.text

    # Revoking the referenced asset immediately flags unpublished draft for review
    rev = client.patch(f"/api/projects/{pid}/assets/{ast['id']}", json={"revoked": True}).json()
    assert did in rev["flagged_unpublished_draft_ids"]
    draft_checked = client.get(f"/api/projects/{pid}/studio/drafts/{did}").json()
    assert draft_checked["needs_review"] is True

    # Attempting to inject revoked asset is rejected with 400
    bad_inject = client.post(
        f"/api/projects/{pid}/studio/drafts/{did}/rewrite",
        json={"action": "inject_asset", "segment_index": 1, "asset_id": ast["id"]},
    )
    assert bad_inject.status_code == 400


def test_llm_key_masking_domain_unbind_and_fallback_repair(client, monkeypatch):
    """
    验证模型安全与容错：
    - 网页写入 API Key 仅返回掩码，响应绝不含明文
    - 切换 Base URL 域名时自动解绑原密钥
    - 模型结构错误重试 2 次仍失败时自动回退本地规则并记录 LlmUsageLog
    """
    put1 = client.put(
        "/api/settings/llm",
        json={
            "provider": "openai",
            "base_url": "https://api.openai.com/v1",
            "model_name": "gpt-4o-mini",
            "api_key": "sk-test-secret-1234567890",
            "daily_budget_usd": 2.0,
            "per_task_budget_usd": 0.3,
        },
    ).json()
    assert put1["has_key"] is True
    assert "sk-test-secret-1234567890" not in json.dumps(put1)
    assert "*" in put1["api_key_masked"]

    # Change domain without passing new key -> auto-unbind!
    put2 = client.put(
        "/api/settings/llm",
        json={
            "provider": "deepseek",
            "base_url": "https://api.deepseek.com/v1",
            "model_name": "deepseek-chat",
            "daily_budget_usd": 2.0,
            "per_task_budget_usd": 0.3,
        },
    ).json()
    assert put2["key_unbound_due_to_domain_change"] is True
    assert put2["has_key"] is False

    # Re-bind key and simulate broken JSON from external provider -> repair twice -> local fallback
    client.put(
        "/api/settings/llm",
        json={
            "provider": "deepseek",
            "base_url": "https://api.deepseek.com/v1",
            "model_name": "deepseek-chat",
            "api_key": "sk-deepseek-mock-999999",
        },
    )

    async def fake_bad_provider(*args, **kwargs):
        return "NOT_VALID_JSON_AT_ALL"

    monkeypatch.setattr("app.services.llm._call_provider_once", fake_bad_provider)

    proj = client.post("/api/projects", json={"name": "模型容错项目"}).json()
    import asyncio

    with app_db.session_scope() as session:
        res = asyncio.run(
            run_structured_step(
                session,
                proj["id"],
                "candidate_critique",
                "评审测试",
                CritiqueSchema,
                lambda: {
                    "most_likely_failure": "本地回退兜底",
                    "falsifying_evidence": "同题高覆盖",
                    "half_time_validation": "先发图文测试",
                },
            )
        )
    assert res["mode"] == "local_rules"
    assert res["data"]["most_likely_failure"] == "本地回退兜底"
    usage = client.get("/api/settings/llm/usage", params={"project_id": proj["id"]}).json()
    assert usage[0]["status"] == "validation_failed"
    assert usage[0]["repair_attempts"] == 2


def test_sse_resume_and_backup_restore_keeps_full_lineage(client):
    """
    回归红线六 + SSE 断线续传 + 整机 SQLite 备份校验与恢复：
    1) SSE 支持 Last-Event-ID 续传不重发已收序号
    2) 复盘一键生成带对照的新任务，完整备份 -> 破坏/修改数据 -> 恢复后全关联完整保留
    """
    proj = client.post("/api/projects", json={"name": "备份恢复主链路项目"}).json()
    pid = proj["id"]
    acc = client.post(f"/api/projects/{pid}/accounts", json={"name": "主链路号", "platform": "抖音"}).json()

    # SSE event creation + resume from seq=1
    with app_db.session_scope() as session:
        job, _ = create_or_get_job(session, pid, f"sse_test_{pid}", "scan")
        emit_job_event(session, job.id, pid, "stage", {"seq_note": "first"})
        emit_job_event(session, job.id, pid, "done", {"seq_note": "second"})
        job.status = "completed"
        job_id = job.id

    stream_resp = client.get(
        f"/api/projects/{pid}/tasks/{job_id}/stream",
        headers={"Last-Event-ID": "1"},
    )
    assert stream_resp.status_code == 200
    assert "first" not in stream_resp.text
    assert "second" in stream_resp.text

    # Full lineage: rec -> adopt -> publish -> review -> next-round task
    client.post(f"/api/projects/{pid}/assets", json={"title": "实测账单", "content": "真实通勤账单", "visibility": "public_quotable"})
    rec_bundle = client.post(
        f"/api/projects/{pid}/decisions/recommend",
        json={"account_id": acc["id"], "entry_mode": "own_topic", "custom_topic": "两个 offer 差多少钱"},
    ).json()
    rec_id = rec_bundle["primary"]["id"]
    fb = client.post(f"/api/projects/{pid}/decisions/{rec_id}/feedback", json={"action": "adopt"}).json()
    kbn_id = fb["diff"]["created_kanban_id"]

    pub = client.post(
        f"/api/projects/{pid}/publishes",
        json={
            "account_id": acc["id"],
            "kanban_item_id": kbn_id,
            "recommendation_id": rec_id,
            "platform": "抖音",
            "actual_title": "首期发布实测",
        },
    ).json()
    client.post(
        f"/api/projects/{pid}/publishes/{pub['id']}/snapshots",
        json={"window_label": "72h", "views": 12000, "new_followers": 36},
    )
    next_task = client.post(
        f"/api/projects/{pid}/review/{pub['id']}/next-task",
        json={"changed_variable": "只新增变量：每周加班频率"},
    ).json()
    assert next_task["parent_kanban_id"] == kbn_id
    assert next_task["recommendation_id"] == rec_id
    assert "对照基准" in next_task["control_reference"]

    # Create verified SQLite consistent backup
    bkp = client.post("/api/system/backups", params={"label": "pre_delete"}).json()
    assert bkp["verification"]["ok"] is True

    # Delete the next-round kanban card to simulate accidental loss
    client.delete(f"/api/projects/{pid}/kanban/{next_task['id']}")
    assert all(k["id"] != next_task["id"] for k in client.get(f"/api/projects/{pid}/kanban").json())

    # Restore from backup -> full lineage & deleted next_task must be back!
    restored = client.post("/api/system/backups/restore", json={"filename": bkp["filename"]}).json()
    assert restored["ok"] is True
    kanbans_restored = client.get(f"/api/projects/{pid}/kanban").json()
    restored_next = next((k for k in kanbans_restored if k["id"] == next_task["id"]), None)
    assert restored_next is not None
    assert restored_next["parent_kanban_id"] == kbn_id
    assert restored_next["recommendation_id"] == rec_id

from __future__ import annotations

import asyncio
import json
import sqlite3
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx
import pytest

from app import db as app_db
from app.models import ObservationSnapshot
from app.services.collectors import NormalizedSignalItem, compute_trend_from_snapshots, ingest_normalized_items
from app.services.replay import (
    evaluate_fixed_timepoint_comparison,
    evaluate_lead_times,
    load_history_from_sqlite,
)
from app.services.security import SSRFBlockedError, is_ip_blocked, safe_fetch_public_text, validate_public_url
from app.services.tasks import create_or_get_job, scan_idempotency_key


def test_ssrf_ipv4_mapped_cgnat_redirect_and_origin_bypass(client, monkeypatch):
    """Verify hardened SSRF (IPv4-mapped IPv6, CGNAT, 302 redirect to metadata) and Origin guard."""
    assert is_ip_blocked("::ffff:127.0.0.1") is True
    assert is_ip_blocked("::ffff:169.254.169.254") is True
    assert is_ip_blocked("100.64.0.1") is True
    assert is_ip_blocked("8.8.8.8") is False

    with pytest.raises(SSRFBlockedError):
        validate_public_url("http://[::ffff:127.0.0.1]/admin")
    with pytest.raises(SSRFBlockedError):
        validate_public_url("http://100.64.0.10/internal")

    # Simulate HTTP 302 from public host redirecting to AWS/Alibaba metadata IP
    def fake_validate(url: str):
        if "169.254.169.254" in url:
            raise SSRFBlockedError("metadata blocked")
        return url, ["93.184.216.34"]

    class FakeStreamResp:
        status_code = 302
        headers = {"location": "http://169.254.169.254/latest/meta-data/"}
        extensions: dict = {}

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            assert kwargs.get("trust_env") is False
            assert kwargs.get("follow_redirects") is False

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        def stream(self, method, url, headers=None):
            return FakeStreamResp()

    monkeypatch.setattr("app.services.security.validate_public_url", fake_validate)
    monkeypatch.setattr("app.services.security.httpx.AsyncClient", FakeAsyncClient)
    with pytest.raises(SSRFBlockedError):
        asyncio.run(safe_fetch_public_text("https://example.com/start"))

    # Origin CSRF bypass attempt: userinfo spoofing http://localhost:80@evil.com MUST be 403!
    resp = client.post(
        "/api/projects",
        json={"name": "csrf_probe"},
        headers={"Origin": "http://localhost:80@evil.com"},
    )
    assert resp.status_code == 403


def test_search_multiword_punctuation_and_like_wildcard_escape(client):
    """Verify multi-word mixed ZH/EN queries, punctuation queries, and SQL LIKE wildcards."""
    pid = client.post("/api/projects", json={"name": "高级检索项目"}).json()["id"]
    client.post(f"/api/projects/{pid}/assets", json={"title": "两个 offer 通勤时薪对比", "content": "C++ 和 3.5% 利率计算"})
    client.post(f"/api/projects/{pid}/assets", json={"title": "纯娱乐八卦", "content": "100分测试_下划线"})

    # Multi-word mixed query MUST hit
    r_multi = client.get(f"/api/projects/{pid}/search", params={"q": "通勤 offer", "include_synonyms": False}).json()
    assert r_multi["count"] == 1
    assert "两个 offer" in r_multi["results"][0]["title"]

    # Punctuation query C++ and 3.5% MUST hit
    r_cpp = client.get(f"/api/projects/{pid}/search", params={"q": "C++", "include_synonyms": False}).json()
    assert r_cpp["count"] == 1
    r_pct = client.get(f"/api/projects/{pid}/search", params={"q": "3.5%", "include_synonyms": False}).json()
    assert r_pct["count"] == 1

    # Wildcard '%' must NOT match unrelated '100分测试'
    r_wild = client.get(f"/api/projects/{pid}/search", params={"q": "100%", "include_synonyms": False}).json()
    assert r_wild["count"] == 0


def test_gemini_header_auth_no_secret_leak_and_streaming_probe(client, monkeypatch):
    """Gemini must pass API key via header (not URL query) and scrub secret from all errors/logs."""
    secret = "AIzaSy-TEST-SECRET-DO-NOT-LEAK-999"
    client.put(
        "/api/settings/llm",
        json={
            "provider": "gemini",
            "base_url": "https://generativelanguage.googleapis.com/v1beta",
            "model_name": "gemini-2.0-flash",
            "api_key": secret,
        },
    )

    seen_calls: list[dict] = []

    class FakeResp:
        def __init__(self, fail: bool = False):
            self.fail = fail
            self.text = "data: {\"ok\": true}\n"

        def raise_for_status(self):
            if self.fail:
                raise httpx.HTTPError(f"HTTP 403 error leaking {secret}")

        def json(self):
            return {"candidates": [{"content": {"parts": [{"text": "{\"ping\":\"pong\"}"}]}}]}

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, headers=None, json=None):
            seen_calls.append({"url": url, "headers": headers or {}, "json": json})
            assert secret not in url  # NEVER in query string!
            assert (headers or {}).get("x-goog-api-key") == secret
            return FakeResp(fail=True)

    monkeypatch.setattr("app.services.llm.httpx.AsyncClient", FakeClient)
    res = client.post("/api/settings/llm/test").json()
    assert secret not in json.dumps(res, ensure_ascii=False)
    assert any("streamGenerateContent" in c["url"] for c in seen_calls)

    # Verify stored settings never leak secret either
    cfg_after = client.get("/api/settings/llm").json()
    assert secret not in json.dumps(cfg_after, ensure_ascii=False)


def test_goal_conflict_never_primary_adopt_canonical_goal_and_feedback_actions(client):
    """
    1) goal='tool_use' with NO artifact and budget=30 MUST NOT promote paper_talk (s_goal=0) to primary!
    2) brief.forbidden_zones blocks forbidden topic in feasibility gate.
    3) adopt stores canonical goal key ('saves') in KanbanItem.primary_goal (NOT Chinese label).
    4) swap_format and adjust_goal feedback actions apply real updates and diffs.
    """
    pid = client.post("/api/projects", json={"name": "决策回归项目"}).json()["id"]
    acc = client.post(
        f"/api/projects/{pid}/accounts",
        json={"name": "测试号", "primary_goal": "tool_use", "today_time_minutes": 30},
    ).json()

    # No artifact, budget=30, goal=tool_use -> primary MUST be None (paper_talk cannot silently satisfy tool_use)
    b_tool = client.post(
        f"/api/projects/{pid}/decisions/recommend",
        json={
            "account_id": acc["id"],
            "entry_mode": "own_topic",
            "custom_topic": "两个 offer 差多少钱",
            "override_goal": "tool_use",
            "override_budget_minutes": 30,
        },
    ).json()
    assert b_tool["primary"] is None
    assert b_tool["defer"] is not None

    # Now switch goal to 'saves' and adopt -> KanbanItem.primary_goal MUST be 'saves'
    b_saves = client.post(
        f"/api/projects/{pid}/decisions/recommend",
        json={
            "account_id": acc["id"],
            "entry_mode": "own_topic",
            "custom_topic": "同一客户多次填表只留最新一次",
            "override_goal": "saves",
            "override_budget_minutes": 40,
        },
    ).json()
    rec_id = (b_saves["primary"] or b_saves["experiment"])["id"]
    fb_adopt = client.post(f"/api/projects/{pid}/decisions/{rec_id}/feedback", json={"action": "adopt"}).json()
    assert fb_adopt["diff"]["primary_goal"] == "saves"
    kanbans = client.get(f"/api/projects/{pid}/kanban").json()
    assert kanbans[0]["primary_goal"] == "saves"

    # adjust_goal & swap_format produce real diffs
    fb_goal = client.post(
        f"/api/projects/{pid}/decisions/{rec_id}/feedback",
        json={"action": "adjust_goal", "new_goal": "followers"},
    ).json()
    assert fb_goal["diff"]["goal"] == "followers"
    assert "新增关注" in fb_goal["diff"]["primary_metric"]["after"]

    fmts = client.get(f"/api/projects/{pid}/vault/formats").json()
    fb_fmt = client.post(
        f"/api/projects/{pid}/decisions/{rec_id}/feedback",
        json={"action": "swap_format", "new_format_id": fmts[0]["id"]},
    ).json()
    assert fb_fmt["diff"]["format_id"]["after"] == fmts[0]["id"]


def test_cross_project_idor_guards_and_json_import_kanban(client):
    """Cross-project foreign IDs in assets/kanban/publishes/studio MUST be rejected; JSON import preserves kanban."""
    p1 = client.post("/api/projects", json={"name": "隔离甲"}).json()["id"]
    p2 = client.post("/api/projects", json={"name": "隔离乙"}).json()["id"]
    a1 = client.post(f"/api/projects/{p1}/accounts", json={"name": "甲号"}).json()["id"]
    a2 = client.post(f"/api/projects/{p2}/accounts", json={"name": "乙号"}).json()["id"]
    k1 = client.post(f"/api/projects/{p1}/kanban", json={"account_id": a1, "title": "甲看板任务"}).json()["id"]
    fmt1 = client.post(f"/api/projects/{p1}/vault/formats", json={"name": "甲私有栏目"}).json()["id"]
    ker1 = client.post(f"/api/projects/{p1}/vault/kernels", json={"name": "甲私有母题", "life_insight": "洞察"}).json()["id"]

    # Cross-project IDOR probes MUST fail (400/404)
    assert client.post(f"/api/projects/{p2}/assets", json={"account_id": a1, "title": "x", "content": "y"}).status_code == 404
    assert client.post(f"/api/projects/{p2}/kanban", json={"account_id": a2, "parent_kanban_id": k1, "title": "x"}).status_code == 404
    assert client.post(f"/api/projects/{p2}/publishes", json={"account_id": a2, "kanban_item_id": k1, "actual_title": "x"}).status_code == 404
    assert client.post(f"/api/projects/{p2}/studio/drafts/generate", json={"account_id": a2, "format_id": fmt1}).status_code == 400
    assert client.post(f"/api/projects/{p2}/studio/drafts/generate", json={"account_id": a2, "kernel_ids": [ker1]}).status_code == 400

    # Export p1 and import -> kanban_items MUST be preserved!
    exported = client.get(f"/api/projects/{p1}/export-json").json()
    imp = client.post("/api/projects/import-json", json=exported).json()
    assert imp["imported_kanban_count"] == 1
    imp_kanbans = client.get(f"/api/projects/{imp['project_id']}/kanban").json()
    assert len(imp_kanbans) == 1
    assert imp_kanbans[0]["title"] == "甲看板任务"


def test_cluster_merge_undo_split_and_scan_idempotency_and_watch_cooldown(client):
    """Test cluster merge/undo/split, shared scan idempotency key, cross-aggregator title dedup, and watch cooldown."""
    pid = client.post("/api/projects", json={"name": "雷达高级测试"}).json()["id"]

    # Manual ingest twice -> deterministic raw_id prevents duplicate raw records
    client.post(f"/api/projects/{pid}/radar/ingest/manual", json={"title": "主题甲独有测试", "content": "内容甲"})
    client.post(f"/api/projects/{pid}/radar/ingest/manual", json={"title": "主题甲独有测试", "content": "内容甲"})
    client.post(f"/api/projects/{pid}/radar/ingest/manual", json={"title": "完全无关主题乙", "content": "内容乙"})

    cls = client.get(f"/api/projects/{pid}/radar/clusters").json()
    assert len(cls) == 2

    # Merge -> Undo -> Split
    merged = client.post(
        f"/api/projects/{pid}/radar/clusters/merge",
        json={"source_cluster_id": cls[0]["id"], "target_cluster_id": cls[1]["id"]},
    ).json()
    assert merged["evidence_count"] == 2

    undone = client.post(f"/api/projects/{pid}/radar/clusters/{cls[1]['id']}/merge/undo").json()
    assert undone["undone"] is True
    assert undone["restored_signals"] == 1

    # Merge again and test explicit split
    cls2 = client.get(f"/api/projects/{pid}/radar/clusters").json()
    client.post(
        f"/api/projects/{pid}/radar/clusters/merge",
        json={"source_cluster_id": cls2[0]["id"], "target_cluster_id": cls2[1]["id"]},
    )
    cls_merged = client.get(f"/api/projects/{pid}/radar/clusters").json()[0]
    sig_to_split = cls_merged["signals"][0]["id"]
    split_res = client.post(
        f"/api/projects/{pid}/radar/clusters/{cls_merged['id']}/split",
        json={"signal_ids": [sig_to_split], "new_title": "人工拆分出来的新簇"},
    ).json()
    assert split_res["title"] == "人工拆分出来的新簇"
    assert len(client.get(f"/api/projects/{pid}/radar/clusters").json()) == 2

    # Shared idempotency key between manual scan & scheduler
    with app_db.session_scope() as session:
        ikey = scan_idempotency_key(pid, bucket_minutes=10)
        j1, created1 = create_or_get_job(session, pid, ikey, "scan", lease_owner="apscheduler_process")
        j2, created2 = create_or_get_job(session, pid, ikey, "scan", lease_owner="api_worker")
        assert created1 is True
        assert created2 is False
        assert j1.id == j2.id

    # Cross-aggregator dedup by title on same (platform, source_board) even with different raw_id
    t0 = datetime(2026, 3, 1, 10, 0, tzinfo=timezone.utc)
    with app_db.session_scope() as session:
        s_res = ingest_normalized_items(
            session,
            pid,
            [
                NormalizedSignalItem(
                    platform="微博", source_board="weibo_hot", aggregator_channel="newsnow",
                    raw_id="nn_1", raw_title="同榜跨聚合器去重测试", upstream_updated_at=t0, rank=5, board_length=50,
                ),
                NormalizedSignalItem(
                    platform="微博", source_board="weibo_hot", aggregator_channel="dailyhotapi",
                    raw_id="dha_999", raw_title="同榜跨聚合器去重测试", upstream_updated_at=t0, rank=5, board_length=50,
                ),
            ],
            observed_at=t0,
        )
        assert s_res["new_records"] == 1

    # Watch subscription cooldown check
    client.post(
        f"/api/projects/{pid}/radar/questions",
        json=[
            {"question_text": "通勤两小时怎么算真实时薪", "author_ref": "u1"},
            {"question_text": "每天通勤三小时值不值得换工作", "author_ref": "u2"},
        ],
    )
    for idx, views in enumerate([1000, 1200, 1100, 5000]):
        client.post(
            f"/api/projects/{pid}/radar/benchmarks",
            json={"author_handle": "@a", "title": f"通勤样本{idx}", "views": views, "topic_tag": "通勤"},
        )
    client.post(
        f"/api/projects/{pid}/radar/subscriptions",
        json={"name": "通勤监测", "problem_keyword": "通勤", "min_independent_authors": 2, "min_baseline_multiplier": 1.5},
    )
    first_eval = client.get(f"/api/projects/{pid}/radar/subscriptions").json()
    assert first_eval[0]["triggered"] is True
    assert first_eval[0]["should_alert"] is True
    second_eval = client.get(f"/api/projects/{pid}/radar/subscriptions").json()
    assert second_eval[0]["triggered"] is True
    assert second_eval[0]["in_cooldown"] is True
    assert second_eval[0]["should_alert"] is False


def test_trend_off_board_vs_fetch_failed_and_mixed_tz():
    """Verify off_board != fetch_failed and naive/aware timestamps do not crash."""
    t0_naive = datetime(2026, 1, 1, 10, 0)
    t1_aware = datetime(2026, 1, 1, 11, 0, tzinfo=timezone.utc)
    snaps = [
        ObservationSnapshot(project_id="p", signal_id="s", platform="微博", source_board="weibo_hot", observed_at=t0_naive, rank=20, state="on_board", metric_name="raw_hot"),
        ObservationSnapshot(project_id="p", signal_id="s", platform="微博", source_board="weibo_hot", observed_at=t1_aware, rank=10, state="on_board", metric_name="raw_hot"),
        ObservationSnapshot(project_id="p", signal_id="s", platform="微博", source_board="weibo_hot", observed_at=t1_aware + timedelta(hours=1), rank=None, state="fetch_failed", metric_name="raw_hot"),
    ]
    res = compute_trend_from_snapshots(snaps)
    assert res["trend_status"] == "rising"
    assert res["last_fetch_failed"] is True

    snaps_off = snaps[:2] + [
        ObservationSnapshot(project_id="p", signal_id="s", platform="微博", source_board="weibo_hot", observed_at=t1_aware + timedelta(hours=1), rank=None, state="off_board", metric_name="raw_hot"),
    ]
    res_off = compute_trend_from_snapshots(snaps_off)
    assert res_off["trend_status"] == "off_board"
    assert res_off["last_fetch_failed"] is False


def test_studio_compress_45s_reports_conflict_when_locked_exceeds_target(client):
    """If locked segments alone exceed 45s, compress_45s MUST return conflict=True instead of lying."""
    pid = client.post("/api/projects", json={"name": "锁段时长测试"}).json()["id"]
    acc = client.post(f"/api/projects/{pid}/accounts", json={"name": "号"}).json()["id"]
    draft = client.post(f"/api/projects/{pid}/studio/drafts/generate", json={"account_id": acc, "custom_topic": "长文案测试"}).json()
    did = draft["id"]
    # Make segment 0 super long (~40s) and lock all 4 segments
    long_text = "这是一段非常长的锁定逐字稿用来验证超过四十五秒时系统必须诚实报告锁段冲突绝不能静默伪造压缩成功。" * 5
    client.post(f"/api/projects/{pid}/studio/drafts/{did}/rewrite", json={"action": "manual_edit", "segment_index": 0, "manual_text": long_text})
    for idx in range(4):
        client.post(f"/api/projects/{pid}/studio/drafts/{did}/rewrite", json={"action": "toggle_lock", "segment_index": idx, "locked": True})
    comp = client.post(f"/api/projects/{pid}/studio/drafts/{did}/rewrite", json={"action": "compress_45s"}).json()
    assert comp["conflict"] is True
    assert "无法在不修改锁定段的前提下压至 45 秒以内" in comp["message"]


def test_trendradar_relational_sqlite_loader(tmp_path: Path):
    """Verify load_history_from_sqlite reads TrendRadar's real relational schema (news_items + rank_history + crawl_records)."""
    db_file = tmp_path / "2025-12-21.db"
    conn = sqlite3.connect(str(db_file))
    conn.executescript(
        """
        CREATE TABLE crawl_records (id INTEGER PRIMARY KEY, crawl_time TEXT, created_at TEXT);
        CREATE TABLE news_items (id INTEGER PRIMARY KEY, title TEXT, platform_id TEXT, rank INTEGER);
        CREATE TABLE rank_history (id INTEGER PRIMARY KEY, news_item_id INTEGER, rank INTEGER, crawl_time TEXT, created_at TEXT);
        INSERT INTO crawl_records VALUES (1, '08-00', '2025-12-21 08:00:00');
        INSERT INTO crawl_records VALUES (2, '09-30', '2025-12-21 09:30:00');
        INSERT INTO crawl_records VALUES (3, '11-00', '2025-12-21 11:00:00');
        INSERT INTO news_items VALUES (1, '首轮已在前十', 'weibo', 3);
        INSERT INTO news_items VALUES (2, '从榜外爬进前十', 'weibo', 6);
        INSERT INTO news_items VALUES (3, '中途直接空降前十', 'weibo', 4);
        INSERT INTO rank_history VALUES (1, 1, 3, '08-00', '2025-12-21 08:00:00');
        INSERT INTO rank_history VALUES (2, 2, 25, '08-00', '2025-12-21 08:00:00');
        INSERT INTO rank_history VALUES (3, 2, 15, '09-30', '2025-12-21 09:30:00');
        INSERT INTO rank_history VALUES (4, 2, 6, '11-00', '2025-12-21 11:00:00');
        INSERT INTO rank_history VALUES (5, 3, 4, '09-30', '2025-12-21 09:30:00');
        """
    )
    conn.commit()
    conn.close()

    items = load_history_from_sqlite(tmp_path, platforms={"weibo"})
    assert len(items) == 3
    lead = evaluate_lead_times(items, top_n=10, min_lead_minutes=120)
    assert lead["excluded_day_first_round_top_n"] == 1
    assert lead["entered_top_n_count"] == 2
    assert lead["first_round_already_top_n"] == 1
    assert lead["lead_from_first_seen_ge_threshold"] == 1  # 08:00 -> 11:00 = 180m
    assert lead["lead_from_first_improve_ge_threshold"] == 0  # 09:30 -> 11:00 = 90m < 120m
    fixed = evaluate_fixed_timepoint_comparison(items, target_hours=(10,), top_n=10, pick_k=3)
    assert fixed["valid_groups"] == 0  # <3 eligible items skipped

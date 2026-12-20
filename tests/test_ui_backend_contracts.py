from __future__ import annotations

from datetime import datetime, timedelta, timezone

from app import db as app_db
from app.services.collectors import NormalizedSignalItem, ingest_normalized_items


def test_source_config_update_and_scheduler_interval(client):
    sources = client.get("/api/sources").json()
    assert len(sources) >= 8
    target = sources[0]["id"]

    # Toggle enabled off & update rate limit / timeout
    upd = client.patch(
        f"/api/sources/{target}",
        json={"enabled": False, "rate_limit_seconds": 3.5, "timeout_seconds": 15.0, "reset_circuit": True},
    )
    assert upd.status_code == 200
    body = upd.json()
    assert body["enabled"] is False
    assert body["rate_limit_seconds"] == 3.5
    assert body["timeout_seconds"] == 15.0

    # Restore enabled=True
    restored = client.patch(f"/api/sources/{target}", json={"enabled": True})
    assert restored.status_code == 200
    assert restored.json()["enabled"] is True

    # Scheduler interval validation & update
    bad = client.put("/api/settings/scheduler", json={"poll_interval_minutes": 2})
    assert bad.status_code == 400
    good = client.put("/api/settings/scheduler", json={"poll_interval_minutes": 45})
    assert good.status_code == 200
    assert good.json()["poll_interval_minutes"] == 45
    assert client.get("/api/settings/scheduler").json()["poll_interval_minutes"] == 45


def test_studio_angles_preview_and_version_diff_with_isolation(client):
    p1 = client.post("/api/projects", json={"name": "创作台测试甲"}).json()["id"]
    p2 = client.post("/api/projects", json={"name": "创作台测试乙"}).json()["id"]
    acc1 = client.post(f"/api/projects/{p1}/accounts", json={"name": "甲博主"}).json()["id"]

    prev = client.post(
        f"/api/projects/{p1}/studio/angles/preview",
        json={"account_id": acc1, "custom_topic": "两个 offer 差多少钱"},
    )
    assert prev.status_code == 200
    assert len(prev.json()["angles"]) == 3

    draft = client.post(
        f"/api/projects/{p1}/studio/drafts/generate",
        json={
            "account_id": acc1,
            "custom_topic": "两个 offer 差多少钱",
            "selected_angle_index": 1,
            "include_visual_prompts": True,
        },
    ).json()
    did = draft["id"]
    assert draft["payload"]["selected_angle"]["index"] == 1
    assert draft["payload"]["storyboard"][0]["ai_prompts"]["jimeng"]

    # Rewrite segment 1 to create v2
    rw = client.post(
        f"/api/projects/{p1}/studio/drafts/{did}/rewrite",
        json={"action": "manual_edit", "segment_index": 1, "manual_text": "修改后的第2镜实测口播内容，短句直给。"},
    )
    assert rw.status_code == 200

    # Diff v1 -> v2
    diff = client.get(f"/api/projects/{p1}/studio/drafts/{did}/diff", params={"from_ver": 1, "to_ver": 2})
    assert diff.status_code == 200
    djson = diff.json()
    assert djson["changed_segment_count"] >= 1
    seg2 = next(s for s in djson["segments"] if s["index"] == 2)
    assert seg2["changed"] is True
    assert "短句直给" in seg2["after"]["spoken_text"]

    # Cross-project isolation on diff endpoint
    leak = client.get(f"/api/projects/{p2}/studio/drafts/{did}/diff", params={"from_ver": 1, "to_ver": 2})
    assert leak.status_code == 404


def test_dashboard_trend_drilldown_and_feedback_returns_updated_rec(client):
    pid = client.post("/api/projects", json={"name": "首页下钻与反馈项目"}).json()["id"]
    acc = client.post(
        f"/api/projects/{pid}/accounts",
        json={"name": "测试博主", "today_time_minutes": 60, "primary_goal": "followers"},
    ).json()["id"]

    t0 = datetime(2026, 4, 1, 10, 0, tzinfo=timezone.utc)
    t1 = t0 + timedelta(hours=1)
    with app_db.session_scope() as session:
        ingest_normalized_items(
            session,
            pid,
            [
                NormalizedSignalItem(
                    platform="微博",
                    source_board="weibo_hot",
                    aggregator_channel="direct",
                    raw_id="w_1",
                    raw_title="通勤两小时如何折算真实时薪",
                    upstream_updated_at=t0,
                    rank=12,
                    board_length=50,
                )
            ],
            observed_at=t0,
        )
        ingest_normalized_items(
            session,
            pid,
            [
                NormalizedSignalItem(
                    platform="微博",
                    source_board="weibo_hot",
                    aggregator_channel="direct",
                    raw_id="w_1",
                    raw_title="通勤两小时如何折算真实时薪",
                    upstream_updated_at=t1,
                    rank=6,
                    board_length=50,
                ),
                NormalizedSignalItem(
                    platform="B站",
                    source_board="bilibili_hot",
                    aggregator_channel="direct",
                    raw_id="b_1",
                    raw_title="通勤两小时如何折算真实时薪",
                    upstream_updated_at=t1,
                    rank=8,
                    board_length=30,
                ),
            ],
            observed_at=t1,
        )

    dash = client.get(f"/api/projects/{pid}/dashboard", params={"account_id": acc}).json()
    assert len(dash["trend_chart"]) == 2
    assert dash["trend_chart"][1]["samples"][0]["title"] == "通勤两小时如何折算真实时薪"
    assert "覆盖扩大" in dash["trend_chart"][1]["coverage_annotation"]

    # Cluster evidence_strength filter & raw_title
    strong_cls = client.get(f"/api/projects/{pid}/radar/clusters", params={"evidence_strength": "strong"}).json()
    assert len(strong_cls) >= 1
    assert strong_cls[0]["signals"][0]["raw_title"] == "通勤两小时如何折算真实时薪"

    # Feedback swap_format / adjust_goal / score_override returns serialized recommendation
    bundle = client.post(
        f"/api/projects/{pid}/decisions/recommend",
        json={"account_id": acc, "entry_mode": "own_topic", "custom_topic": "两个 offer 通勤时薪对比"},
    ).json()
    rec_id = (bundle["primary"] or bundle["experiment"] or bundle["defer"])["id"]
    fmts = client.get(f"/api/projects/{pid}/vault/formats").json()
    fb = client.post(
        f"/api/projects/{pid}/decisions/{rec_id}/feedback",
        json={"action": "swap_format", "new_format_id": fmts[0]["id"]},
    ).json()
    assert fb["ok"] is True
    assert fb["recommendation"]["format_id"] == fmts[0]["id"]

    fb_goal = client.post(
        f"/api/projects/{pid}/decisions/{rec_id}/feedback",
        json={"action": "adjust_goal", "new_goal": "saves"},
    ).json()
    assert fb_goal["recommendation"]["primary_metric"] == "每千播放收藏数"

    fb_score = client.post(
        f"/api/projects/{pid}/decisions/{rec_id}/feedback",
        json={"action": "score_override", "score_overrides": {"problem_specificity": 2}},
    ).json()
    assert fb_score["recommendation"]["score_breakdown"]["dimensions"]["problem_specificity"]["score"] == 2


def test_account_extracted_style_confirmation_persists(client):
    pid = client.post("/api/projects", json={"name": "档案风格测试"}).json()["id"]
    acc = client.post(f"/api/projects/{pid}/accounts", json={"name": "风格号"}).json()["id"]

    r1 = client.patch(
        f"/api/projects/{pid}/accounts/{acc}",
        json={
            "liked_drafts": ["两千块买你55小时，卖吗？", "先画时间条再做决定。"],
            "disliked_drafts": ["家人们谁懂啊，赋能底层逻辑。"],
        },
    ).json()
    assert r1["extracted_style"]["confirmed"] is False
    assert r1["extracted_style"]["avg_sentence_chars"] > 0

    confirmed = {**r1["extracted_style"], "confirmed": True}
    r2 = client.patch(
        f"/api/projects/{pid}/accounts/{acc}",
        json={"extracted_style": confirmed},
    ).json()
    assert r2["extracted_style"]["confirmed"] is True


def test_source_circuit_open_accuracy_and_scheduler_persistence(client):
    from app.config import settings as app_settings
    from app.models import SourceConfig

    sources = client.get("/api/sources").json()
    sid = sources[0]["id"]

    # Force circuit breaker open in DB
    with app_db.session_scope() as session:
        row = session.query(SourceConfig).filter(SourceConfig.id == sid).first()
        assert row is not None
        row.circuit_open_until = datetime.now(timezone.utc) + timedelta(minutes=10)
        row.failure_count = 3

    # Updating enabled without reset_circuit MUST still report circuit_open=True
    r_still_open = client.patch(f"/api/sources/{sid}", json={"enabled": False}).json()
    assert r_still_open["circuit_open"] is True
    assert r_still_open["enabled"] is False

    # Resetting circuit MUST report circuit_open=False
    r_reset = client.patch(f"/api/sources/{sid}", json={"enabled": True, "reset_circuit": True}).json()
    assert r_reset["circuit_open"] is False
    assert r_reset["failure_count"] == 0

    # Scheduler interval persists in SQLite even if in-memory setting is reset
    put = client.put("/api/settings/scheduler", json={"poll_interval_minutes": 60})
    assert put.status_code == 200
    app_settings.poll_interval_minutes = 30  # simulate process restart resetting in-memory default
    got = client.get("/api/settings/scheduler").json()
    assert got["poll_interval_minutes"] == 60


def test_cluster_merge_split_undo_recompute_platforms_and_forbid_empty_split(client):
    pid = client.post("/api/projects", json={"name": "聚类聚合一致性测试"}).json()["id"]
    with app_db.session_scope() as session:
        ingest_normalized_items(
            session,
            pid,
            [
                NormalizedSignalItem(
                    platform="B站",
                    source_board="bilibili_hot",
                    aggregator_channel="direct",
                    raw_id="b_alpha",
                    raw_title="独立话题甲：秋招租房通勤计算",
                ),
                NormalizedSignalItem(
                    platform="小红书",
                    source_board="xhs_manual",
                    aggregator_channel="manual",
                    raw_id="x_beta",
                    raw_title="独立话题乙：运营表格去重步骤",
                ),
            ],
        )

    cls = client.get(f"/api/projects/{pid}/radar/clusters").json()
    assert len(cls) == 2
    src_cl, dst_cl = cls[0], cls[1]

    # Merge -> dst MUST contain both platforms
    m = client.post(
        f"/api/projects/{pid}/radar/clusters/merge",
        json={"source_cluster_id": src_cl["id"], "target_cluster_id": dst_cl["id"]},
    )
    assert m.status_code == 200
    assert set(m.json()["platforms"]) == {"B站", "小红书"}

    # Splitting ALL signals out of a cluster MUST be rejected with 400
    merged = client.get(f"/api/projects/{pid}/radar/clusters").json()[0]
    all_sig_ids = [s["id"] for s in merged["signals"]]
    bad_split = client.post(
        f"/api/projects/{pid}/radar/clusters/{merged['id']}/split",
        json={"signal_ids": all_sig_ids},
    )
    assert bad_split.status_code == 400

    # Undo merge -> remaining cluster platforms recomputed back to single platform
    undone = client.post(f"/api/projects/{pid}/radar/clusters/{merged['id']}/merge/undo")
    assert undone.status_code == 200
    assert len(undone.json()["remaining_platforms"]) == 1


def test_batch_ingest_and_metric_csv_validation_bom_and_full_columns(client):
    pid = client.post("/api/projects", json={"name": "导入校验测试"}).json()["id"]
    acc = client.post(f"/api/projects/{pid}/accounts", json={"name": "校验号"}).json()["id"]

    # Malformed JSON -> 400 (not 500)
    bad_json = client.post(f"/api/projects/{pid}/radar/ingest/batch", json={"format": "json", "content": "{broken"})
    assert bad_json.status_code == 400

    # Non-dict JSON array element -> 400
    bad_elem = client.post(f"/api/projects/{pid}/radar/ingest/batch", json={"format": "json", "content": '["not_an_object"]'})
    assert bad_elem.status_code == 400

    # Publish + metric CSV with UTF-8 BOM + tool & discussion metrics
    pub = client.post(
        f"/api/projects/{pid}/publishes",
        json={"account_id": acc, "platform": "抖音", "actual_title": "CSV校验测试视频", "primary_goal": "tool_use"},
    ).json()
    bom_csv = (
        "\ufeffwindow_label,views,new_followers,saves,tool_unique_opens,tool_first_completions,valid_discussions,discussion_sample_denominator\n"
        "72h,5000,15,200,100,45,12,20\n"
    )
    ok_csv = client.post(f"/api/projects/{pid}/publishes/{pub['id']}/snapshots/import-csv", json={"csv_text": bom_csv})
    assert ok_csv.status_code == 200
    assert ok_csv.json()["imported_windows"] == 1

    pubs = client.get(f"/api/projects/{pid}/publishes").json()
    snap72 = pubs[0]["snapshots"][0]
    assert snap72["tool_completion_rate"] == 0.45
    assert snap72["valid_discussion_rate"] == 0.6

    # Non-numeric CSV cell -> 400 (not 500)
    bad_csv = client.post(
        f"/api/projects/{pid}/publishes/{pub['id']}/snapshots/import-csv",
        json={"csv_text": "window_label,views\n72h,not_a_number\n"},
    )
    assert bad_csv.status_code == 400


def test_score_override_updates_unknown_fields_kernel_timeline_and_studio_format(client):
    pid = client.post("/api/projects", json={"name": "未知项与形式测试"}).json()["id"]
    acc = client.post(f"/api/projects/{pid}/accounts", json={"name": "零素材新号", "today_time_minutes": 60}).json()["id"]

    # Score override on unknown creator_evidence removes it from unknown_fields
    bundle = client.post(
        f"/api/projects/{pid}/decisions/recommend",
        json={"account_id": acc, "entry_mode": "own_topic", "custom_topic": "无素材新号选题测试"},
    ).json()
    card = bundle["experiment"] or bundle["primary"] or bundle["defer"]
    assert "creator_evidence" in card["score_breakdown"]["unknown_fields"]

    fb = client.post(
        f"/api/projects/{pid}/decisions/{card['id']}/feedback",
        json={"action": "score_override", "score_overrides": {"creator_evidence": 2}},
    ).json()
    assert "creator_evidence" not in fb["recommendation"]["score_breakdown"]["unknown_fields"]
    assert fb["recommendation"]["score_breakdown"]["dimensions"]["creator_evidence"]["score"] == 2

    # Kernel PATCH persists custom timeline_note
    krn = client.post(
        f"/api/projects/{pid}/vault/kernels",
        json={"name": "测试母题", "life_insight": "具体洞察", "scenarios": ["场景A", "场景B", "场景C"]},
    ).json()
    patched = client.patch(
        f"/api/projects/{pid}/vault/kernels/{krn['id']}",
        json={"annotations": "新批注", "timeline_note": "秋招季复验收藏率翻倍"},
    ).json()
    assert patched["timeline"][-1]["note"] == "秋招季复验收藏率翻倍"

    # Studio generation honors selected custom format_id
    fmt = client.post(
        f"/api/projects/{pid}/vault/formats",
        json={
            "name": "黑板算账体",
            "fixed_opening": "先擦黑板写两个数字",
            "visual_rules": "俯拍黑板与粉笔特写",
            "minimal_shoot_method": "一块小黑板加粉笔",
            "default_cost_minutes": 28,
        },
    ).json()
    draft = client.post(
        f"/api/projects/{pid}/studio/drafts/generate",
        json={"account_id": acc, "custom_topic": "对比两个方案", "format_id": fmt["id"]},
    ).json()
    assert draft["payload"]["estimated_minutes"] == 28
    assert "俯拍黑板与粉笔特写" in draft["payload"]["storyboard"][0]["camera_action"]
    assert "先擦黑板写两个数字" in draft["payload"]["hooks"][0]["text"]
    assert any("一块小黑板加粉笔" in line for line in draft["payload"]["prep_checklist"])

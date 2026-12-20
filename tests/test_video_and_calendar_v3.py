from __future__ import annotations

import pytest


def _first_project_and_account(client) -> tuple[str, str]:
    projects = client.get("/api/projects").json()
    assert projects
    pid = projects[0]["id"]
    accounts = client.get(f"/api/projects/{pid}/accounts").json()
    assert accounts
    return pid, accounts[0]["id"]


def test_video_extract_bilibili_subtitle_and_graceful_fallback_and_to_canvas(client, monkeypatch):
    from app.services import video_analyzer

    pid, acc_id = _first_project_and_account(client)

    # 1. Media capabilities endpoint always returns structured guidance without crashing
    caps_resp = client.get("/api/video-tools/capabilities")
    assert caps_resp.status_code == 200
    caps = caps_resp.json()
    assert "has_ffmpeg" in caps and "has_whisper" in caps and "summary_note" in caps

    # 2. SSRF guard must reject private/loopback video URLs
    ssrf_resp = client.post(
        f"/api/projects/{pid}/video-references/extract",
        json={"url": "http://127.0.0.1:8000/internal-video"},
    )
    assert ssrf_resp.status_code == 400
    assert "拦截" in ssrf_resp.json()["detail"]

    # 3. Mock Bilibili extraction WITH official subtitle segments -> pure transcript + 4-stage skeleton
    async def _fake_bili_with_sub(url: str, timeout: float = 10.0):
        return {
            "platform": "B站",
            "url": "https://www.bilibili.com/video/BV1TestSub001",
            "title": "为什么普通人总存不下钱？3分钟算清隐形消费",
            "author_name": "清醒算账菌",
            "cover_url": "https://i0.hdslb.com/bfs/archive/fake_cover.jpg",
            "duration_sec": 68,
            "description": "用一张表拆清每个月莫名消失的三千块。",
            "category_tag": "知识",
            "tags": ["攒钱", "消费避坑", "个人理财"],
            "pages": [],
            "hot_comments": [
                {"text": "外卖满减凑单那条直接把我照镜子了", "likes": 950, "author": "路人甲"},
                {"text": "求做成每周记账打卡模板", "likes": 420, "author": "路人乙"},
            ],
            "danmaku": {"total_count": 320, "peak_sec": 34, "peak_time": "00:34", "peak_density": 48, "peak_samples": ["太真实了"]},
            "segments": [
                {"start_sec": 0.0, "end_sec": 3.0, "text": "月薪八千为什么月底只剩两百块？"},
                {"start_sec": 3.0, "end_sec": 18.0, "text": "很多人以为是房租贵，其实是被每天三笔小额自动扣款偷走了。"},
                {"start_sec": 18.0, "end_sec": 45.0, "text": "结果我把半年账单导出来一看，反转来了：咖啡加外卖凑单一年花掉一万四！"},
                {"start_sec": 45.0, "end_sec": 68.0, "text": "你每个月最隐蔽的一笔开销是什么？报在评论区，下期我按大家账单做极简预算表。"},
            ],
            "subtitle_track_label": "中文官方字幕",
            "stats": {"bvid": "BV1TestSub001", "views": 180000, "views_text": "18.0万播放", "likes": 12000, "low_follower_hit": True},
        }

    monkeypatch.setattr(video_analyzer, "fetch_bilibili_video_bundle", _fake_bili_with_sub)

    ext_resp = client.post(
        f"/api/projects/{pid}/video-references/extract",
        json={"url": "【强烈推荐】https://www.bilibili.com/video/BV1TestSub001", "extract_keyframes": False},
    )
    assert ext_resp.status_code == 200
    vref = ext_resp.json()
    ref_id = vref["id"]
    assert vref["platform"] == "B站"
    assert vref["transcript"]["source"] == "bilibili_subtitle"
    assert "月薪八千为什么月底只剩两百块" in vref["transcript"]["text"]
    assert len(vref["transcript"]["segments"]) == 4

    style = vref["style_analysis"]
    assert style["hook_0_3s"]["time_range"] == "00:00 - 00:03"
    assert "月薪八千" in style["hook_0_3s"]["original_line"]
    assert len(style["timeline_beats"]) == 4
    assert style["camera_rhythm"]
    assert style["spoken_tone"]["summary"]
    assert len(style["adaptation_suggestions"]) >= 2

    # 4. Verify saved in library & cross-project IDOR isolation
    list_resp = client.get(f"/api/projects/{pid}/video-references")
    assert list_resp.status_code == 200
    assert any(r["id"] == ref_id for r in list_resp.json())

    other_pid = client.post("/api/projects", json={"name": "隔离测试项目V4"}).json()["id"]
    assert client.get(f"/api/projects/{other_pid}/video-references/{ref_id}").status_code == 404

    # 5. Send to canvas as `source` benchmark node and verify auto-wiring when storyboard exists
    to_canvas = client.post(
        f"/api/projects/{pid}/video-references/{ref_id}/to-canvas",
        json={"platform": "douyin", "account_id": acc_id},
    )
    assert to_canvas.status_code == 200
    canvas_data = to_canvas.json()
    gid = canvas_data["id"]
    attached_nid = canvas_data["attached_node_id"]
    src_node = next(n for n in canvas_data["nodes"] if n["id"] == attached_nid)
    assert src_node["type"] == "source"
    assert src_node["data"]["referenceId"] == ref_id
    assert "爆款骨架" in src_node["data"]["styleTags"]
    assert src_node["data"]["skeletonFormula"]

    # Add storyboard on top -> source node is preserved and wired into upstream_context!
    sb = client.post(
        f"/api/projects/{pid}/canvases/{gid}/storyboard",
        json={
            "platform": "douyin",
            "title": "程序员下班省钱版复刻",
            "strategy": {"targetAudience": "一线城市程序员", "coreMessage": "保留反转骨架换程序员省钱主题"},
            "shots": [
                {"shotIndex": 1, "role": "hook", "durationSec": 4, "camera": "特写外卖订单", "spoken": "月薪两万怎么月底还是月光？"},
                {"shotIndex": 2, "role": "setup", "durationSec": 10, "camera": "中景算账", "spoken": "你以为是电子产品贵，其实是深夜加餐凑满减。"},
                {"shotIndex": 3, "role": "proof", "durationSec": 15, "camera": "白纸对比", "spoken": "结果拉出半年账单一看，凑单花掉一万二。"},
                {"shotIndex": 4, "role": "cta", "durationSec": 6, "camera": "定格提问", "spoken": "你最坑的一笔自动扣款是什么？评论区报个数。"},
            ],
        },
    )
    assert sb.status_code == 200
    nodes_by_id = {n["id"]: n for n in sb.json()["nodes"]}
    shot1_up = nodes_by_id["node_shot_1"]["upstream_context"]
    assert any(u["node_id"] == attached_nid and "爆款骨架" in u["summary"] for u in shot1_up)

    # 6. Mock Bilibili extraction WITHOUT subtitles (graceful degradation with danmaku + comments + manual reanalyze)
    async def _fake_bili_no_sub(url: str, timeout: float = 10.0):
        return {
            "platform": "B站",
            "url": "https://www.bilibili.com/video/BV1NoSub00002",
            "title": "县城 100 元逛吃挑战！结果最后一家彻底封神",
            "author_name": "探店阿强",
            "cover_url": "",
            "duration_sec": 240,
            "description": "带 100 块走进宝藏小县城连吃六家老字号。",
            "category_tag": "美食",
            "tags": ["美食探店", "县城生活"],
            "pages": [],
            "hot_comments": [{"text": "最后那碗牛肉面才 12 块我直接订高铁票了", "likes": 2400, "author": "吃货小王"}],
            "danmaku": {
                "total_count": 500,
                "peak_sec": 185,
                "peak_time": "03:05",
                "peak_density": 75,
                "opening_samples": ["开局直接看饿了"],
                "peak_samples": ["12块这么大碗？！", "老板不赚钱吗"],
                "ending_samples": ["求定位！"],
            },
            "segments": [],
            "subtitle_track_label": "",
            "stats": {"bvid": "BV1NoSub00002", "views": 95000, "likes": 8200, "low_follower_hit": True},
        }

    monkeypatch.setattr(video_analyzer, "fetch_bilibili_video_bundle", _fake_bili_no_sub)
    monkeypatch.setattr(
        video_analyzer,
        "detect_media_capabilities",
        lambda: {
            "has_ffmpeg": False,
            "has_ffprobe": False,
            "has_whisper": False,
            "whisper_backend": "",
            "has_ytdlp": False,
            "can_asr": False,
            "can_keyframes": False,
            "missing_items": ["ffmpeg", "faster-whisper"],
            "install_guide": [{"tool": "ffmpeg", "purpose": "抽帧", "command": "winget install Gyan.FFmpeg"}],
            "summary_note": "开箱降级",
        },
    )
    deg_resp = client.post(
        f"/api/projects/{pid}/video-references/extract",
        json={"url": "https://www.bilibili.com/video/BV1NoSub00002"},
    )
    assert deg_resp.status_code == 200
    deg = deg_resp.json()
    assert deg["transcript"]["source"] == "description_and_comments"
    assert deg["transcript"]["degraded_reason"]
    assert "03:05" in deg["style_analysis"]["core_twist"]["summary"]

    # Manual paste update triggers reanalysis cleanly
    patch_resp = client.patch(
        f"/api/projects/{pid}/video-references/{deg['id']}",
        json={"transcript_text": "100块钱在县城能吃几顿？结果第六家只要12块直接把我看傻了！评论区告诉我你老家必吃小店。"},
    )
    assert patch_resp.status_code == 200
    patched = patch_resp.json()
    assert patched["transcript"]["source"] == "manual_paste"
    assert "100块钱" in patched["style_analysis"]["hook_0_3s"]["original_line"]

    # Delete reference cleanly
    del_resp = client.delete(f"/api/projects/{pid}/video-references/{deg['id']}")
    assert del_resp.status_code == 200
    assert client.get(f"/api/projects/{pid}/video-references/{deg['id']}").status_code == 404


def test_calendar_from_canvas_quick_publish_4_layer_funnel_and_next_canvas(client):
    pid, acc_id = _first_project_and_account(client)

    # 1. Create a canvas and one-click add to release calendar
    cv = client.post(
        f"/api/projects/{pid}/canvases",
        json={"title": "职场拒绝背锅 3 句话模板", "platform": "douyin", "account_id": acc_id},
    ).json()
    gid = cv["id"]

    add_cal = client.post(
        f"/api/projects/{pid}/kanban/from-canvas/{gid}",
        json={"scheduled_date": "2026-12-22", "column_status": "to_shoot", "cover_color": "violet"},
    )
    assert add_cal.status_code == 200
    card = add_cal.json()
    assert card["canvas_graph_id"] == gid
    assert card["scheduled_date"] == "2026-12-22"
    assert card["already_existed"] is False

    # Idempotent second call updates instead of duplicating
    add_cal2 = client.post(
        f"/api/projects/{pid}/kanban/from-canvas/{gid}",
        json={"scheduled_date": "2026-12-23"},
    )
    assert add_cal2.status_code == 200
    assert add_cal2.json()["id"] == card["id"]
    assert add_cal2.json()["already_existed"] is True

    # 2. Quick publish + fill 4 funnel metrics -> low completion rate triggers Layer 2 bottleneck!
    qp = client.post(
        f"/api/projects/{pid}/kanban/{card['id']}/quick-publish",
        json={
            "window_label": "72h",
            "impressions": 15000,
            "views": 2400,
            "completion_rate": 16.5,
            "likes": 95,
            "comments": 14,
            "new_followers": 6,
            "saves": 32,
        },
    )
    assert qp.status_code == 200
    qp_data = qp.json()
    pub_id = qp_data["publish_id"]
    diag = qp_data["diagnosis"]
    assert diag["has_metrics"] is True
    assert len(diag["layers"]) == 4
    assert [ly["name"] for ly in diag["layers"]] == ["曝光点击", "前3秒完播", "情绪互动", "转粉留存"]
    assert diag["bottleneck_key"] == "retention_completion"
    assert "前3秒完播" in diag["bottleneck_title"]
    assert "完播" in diag["plain_reason"]
    assert "前 3 秒" in diag["next_single_change"]

    # 3. Verify GET funnel-diagnosis matches and card moved to published_review
    diag_get = client.get(f"/api/projects/{pid}/review/{pub_id}/funnel-diagnosis")
    assert diag_get.status_code == 200
    assert diag_get.json()["bottleneck_key"] == "retention_completion"

    cards = client.get(f"/api/projects/{pid}/kanban").json()
    matched_card = next(c for c in cards if c["id"] == card["id"])
    assert matched_card["column_status"] == "published_review"
    assert matched_card["canvas_graph_id"] == gid

    # 4. One-click turn optimization direction into a brand-new Canvas starting point + linked calendar card
    next_cv = client.post(
        f"/api/projects/{pid}/review/{pub_id}/next-canvas",
        json={
            "optimization_focus": "砍掉前5秒铺垫，第1秒直接演出被甩锅反杀金句，把完播率拉到35%以上",
            "title": "【二版优化】职场反杀甩锅 3 句话",
            "platform": "douyin",
            "create_calendar_card": True,
        },
    )
    assert next_cv.status_code == 200
    nc_data = next_cv.json()
    new_canvas = nc_data["canvas"]
    assert new_canvas["title"] == "【二版优化】职场反杀甩锅 3 句话"
    assert len(new_canvas["nodes"]) == 2  # source review ref + strategy node
    assert len(new_canvas["edges"]) == 1
    strat_node = next(n for n in new_canvas["nodes"] if n["type"] == "strategy")
    assert "砍掉前5秒铺垫" in strat_node["data"]["coreMessage"]
    assert len(strat_node["upstream_context"]) == 1
    assert nc_data["kanban_item_id"] is not None


@pytest.mark.parametrize(
    "metrics,expected_bottleneck",
    [
        ({"views": 320, "completion_rate": 40.0, "likes": 25, "comments": 8, "new_followers": 5, "saves": 12}, "exposure_click"),
        ({"views": 8000, "completion_rate": 42.0, "likes": 45, "comments": 1, "new_followers": 15, "saves": 20}, "emotion_interaction"),
        ({"views": 12000, "completion_rate": 45.0, "likes": 620, "comments": 58, "new_followers": 2, "saves": 35}, "follow_retention"),
        ({"views": 18000, "completion_rate": 48.0, "likes": 950, "comments": 90, "new_followers": 65, "saves": 420}, "healthy"),
    ],
)
def test_funnel_diagnosis_identifies_each_layer_accurately(client, metrics, expected_bottleneck):
    pid, acc_id = _first_project_and_account(client)
    card = client.post(
        f"/api/projects/{pid}/kanban",
        json={"account_id": acc_id, "title": f"漏斗测试-{expected_bottleneck}", "platform": "抖音"},
    ).json()
    qp = client.post(
        f"/api/projects/{pid}/kanban/{card['id']}/quick-publish",
        json={"window_label": "72h", **metrics},
    )
    assert qp.status_code == 200
    assert qp.json()["diagnosis"]["bottleneck_key"] == expected_bottleneck

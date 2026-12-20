from __future__ import annotations

import json
from datetime import timedelta

from app import db as app_db
from app.models import utcnow
from app.services.collectors import NormalizedSignalItem, ingest_normalized_items
from app.services.decision import compute_offer_commute_example


def test_scenario_1_offer_commute_math_and_three_creator_variants(client):
    """
    验收例一：两个 offer 到底差多少钱
    1) 精确校验教学算例数字：A=49.59元/h，B=53.48元/h，增量=36.36元/h，标明教学口径
    2) 互动工具号（有可用成品计算器，目标=工具使用）-> 首选互动小工具演示，下期加「加班频率」
    3) 职场口播号（目标=涨粉，纸笔+30分钟）-> 首选纸笔/口播，主指标每千播涨粉，禁止推荐开发网页
    4) 互动工具号撤掉成品且工时降到 20 分钟，仍坚持工具使用 -> 明确暂缓，绝不把评论数换算成工具使用数
    """
    calc = compute_offer_commute_example()
    assert calc["is_teaching_example"] is True
    assert calc["extra_salary"] == 2000.0
    assert calc["extra_hours"] == 55.0
    assert calc["hourly_a"] == 49.59
    assert calc["hourly_b"] == 53.48
    assert calc["incremental_hourly"] == 36.36

    # Create clean real project (isolated from demo)
    proj = client.post("/api/projects", json={"name": "验收项目一"}).json()
    pid = proj["id"]

    # Variant 1A: Tool creator with live calculator artifact
    acc_tool = client.post(
        f"/api/projects/{pid}/accounts",
        json={
            "name": "工具博主A",
            "platform": "B站",
            "target_audience": "正在对比两个 offer 的职场人",
            "primary_goal": "tool_use",
            "today_time_minutes": 60,
            "camera_privacy_limits": "仅手部与录屏",
        },
    ).json()
    calc_asset = client.post(
        f"/api/projects/{pid}/assets",
        json={
            "account_id": acc_tool["id"],
            "asset_type": "artifact",
            "title": "Offer通勤真实时薪计算器成品",
            "content": "单文件HTML交互计算器，支持两条时间条实时对比",
            "visibility": "public_quotable",
        },
    ).json()

    r1a = client.post(
        f"/api/projects/{pid}/decisions/recommend",
        json={
            "account_id": acc_tool["id"],
            "entry_mode": "own_topic",
            "custom_topic": "两个 offer 到底差多少钱：月薪12000通勤3h vs 月薪10000通勤0.5h",
            "override_goal": "tool_use",
            "override_budget_minutes": 60,
        },
    ).json()
    assert r1a["primary"] is not None
    assert "工具" in r1a["primary"]["format_name"]
    assert "加班频率" in r1a["primary"]["next_test"]
    assert "工具" in r1a["primary"]["primary_metric"] or "完成" in r1a["primary"]["primary_metric"]
    assert "两千块，买你 55 小时" in r1a["primary"]["card_payload"]["how_to_shoot"]["hook_3s"]

    # Variant 1B: Career talking-head creator, goal=followers, 30 min + paper/pen only
    acc_career = client.post(
        f"/api/projects/{pid}/accounts",
        json={
            "name": "职场口播号B",
            "platform": "抖音",
            "target_audience": "求职跳槽的职场新人",
            "primary_goal": "followers",
            "today_time_minutes": 30,
            "available_resources": "纸笔和面试带队经验",
            "camera_privacy_limits": "可出镜",
        },
    ).json()
    r1b = client.post(
        f"/api/projects/{pid}/decisions/recommend",
        json={
            "account_id": acc_career["id"],
            "entry_mode": "own_topic",
            "custom_topic": "两个 offer 到底差多少钱：月薪12000通勤3h vs 月薪10000通勤0.5h",
            "override_goal": "followers",
            "override_budget_minutes": 30,
            "exclude_asset_ids": [calc_asset["id"]],
        },
    ).json()
    assert r1b["primary"] is not None
    assert "互动小工具" not in r1b["primary"]["format_name"]
    assert "每千播放" in r1b["primary"]["primary_metric"]
    assert r1b["primary"]["cost_minutes"] <= 30
    assert "55" in r1b["primary"]["card_payload"]["how_to_shoot"]["first_frame"]

    # Variant 1C: Revoke calculator artifact + drop budget to 20 min while keeping goal=tool_use
    client.patch(f"/api/projects/{pid}/assets/{calc_asset['id']}", json={"revoked": True})
    r1c = client.post(
        f"/api/projects/{pid}/decisions/recommend",
        json={
            "account_id": acc_tool["id"],
            "entry_mode": "own_topic",
            "custom_topic": "两个 offer 到底差多少钱",
            "override_goal": "tool_use",
            "override_budget_minutes": 20,
        },
    ).json()
    assert r1c["defer"] is not None
    defer_text = " ".join(r1c["defer"]["reasons"])
    assert "工具使用" in defer_text or "暂缓" in defer_text or "预算" in defer_text
    assert r1c["primary"] is None  # Must not pretend tool_use is feasible without live artifact in 20 min!


def test_scenario_2_practical_tutorial_no_forced_ideology(client):
    """验收例二：教程无需强行升华（同一客户多次填表只留最新一次），目标=收藏，无虚构评论或职场规训"""
    proj = client.post("/api/projects", json={"name": "验收项目二"}).json()
    pid = proj["id"]
    acc = client.post(
        f"/api/projects/{pid}/accounts",
        json={
            "name": "运营教程号",
            "platform": "小红书",
            "primary_goal": "saves",
            "today_time_minutes": 40,
            "camera_privacy_limits": "纯录屏不出镜",
        },
    ).json()
    client.post(
        f"/api/projects/{pid}/assets",
        json={
            "account_id": acc["id"],
            "asset_type": "table",
            "title": "脱敏3行客户填表样例",
            "content": "演示客户C01多次填表及同时间戳排序去重",
            "visibility": "public_quotable",
        },
    )

    res = client.post(
        f"/api/projects/{pid}/decisions/recommend",
        json={
            "account_id": acc["id"],
            "entry_mode": "own_topic",
            "custom_topic": "同一客户有多次填表记录，只留最新一次",
            "override_goal": "saves",
            "override_budget_minutes": 40,
        },
    ).json()
    primary = res["primary"]
    assert primary is not None
    assert "收藏" in primary["primary_metric"]
    payload_str = json.dumps(primary["card_payload"], ensure_ascii=False)
    assert "3 行" in payload_str or "三行" in payload_str
    assert "时间" in payload_str
    assert "职场规训" not in payload_str
    assert "家人们谁懂啊" not in payload_str


def test_scenario_3_conflicting_signals_dedup_and_no_fake_acceleration(client):
    """
    验收例三：信号相互矛盾与聚合去重
    1) 两聚合器返回同一榜单同一条目且命中重复缓存 -> 仅计 1 份证据，趋势=unknown
    2) 加入多位受众相似提问 + 低覆盖同类作品供给抽样 -> 允许推荐方案，但绝不能显示「全网正在加速」
    """
    proj = client.post("/api/projects", json={"name": "验收项目三"}).json()
    pid = proj["id"]
    acc = client.post(
        f"/api/projects/{pid}/accounts",
        json={"name": "实测号", "platform": "B站", "primary_goal": "saves", "today_time_minutes": 45},
    ).json()
    client.post(
        f"/api/projects/{pid}/assets",
        json={"asset_type": "skill", "title": "通勤门到门实测表", "content": "个人记录的通勤耗时明细", "visibility": "public_quotable"},
    )

    fixed_ts = utcnow()
    # Two different aggregators return the exact same Weibo board item & cached timestamp
    with app_db.session_scope() as session:
        item_agg1 = NormalizedSignalItem(
            platform="微博",
            source_board="weibo_hot",
            aggregator_channel="newsnow",
            raw_id="wb_commute_001",
            raw_title="通勤两小时值不值得",
            canonical_url="https://s.weibo.com/weibo?q=commute",
            upstream_updated_at=fixed_ts,
            board_length=50,
            rank=18,
            metric_name="raw_hot",
            metric_value=420000.0,
        )
        item_agg2 = NormalizedSignalItem(
            platform="微博",
            source_board="weibo_hot",
            aggregator_channel="dailyhotapi",
            raw_id="wb_commute_001",
            raw_title="通勤两小时值不值得",
            canonical_url="https://s.weibo.com/weibo?q=commute",
            upstream_updated_at=fixed_ts,
            board_length=50,
            rank=18,
            metric_name="raw_hot",
            metric_value=420000.0,
        )
        s1 = ingest_normalized_items(session, pid, [item_agg1], observed_at=fixed_ts)
        s2 = ingest_normalized_items(session, pid, [item_agg2], observed_at=fixed_ts + timedelta(minutes=2))
        assert s1["new_records"] == 1
        assert s2["new_records"] == 0
        assert s2["cached_duplicates"] == 1

    clusters = client.get(f"/api/projects/{pid}/radar/clusters").json()
    assert len(clusters) == 1
    assert clusters[0]["evidence_count"] == 1
    assert clusters[0]["snapshot_count"] == 1
    assert clusters[0]["trend_status"] == "unknown"

    # Now add multiple audience questions + low-verifiable supply samples
    client.post(
        f"/api/projects/{pid}/radar/questions",
        json=[
            {"question_text": "通勤两小时月薪多两千到底怎么算划不划算？", "source_type": "comment", "author_ref": "u1"},
            {"question_text": "通勤两小时多两千块怎么算值不值？", "source_type": "qa", "author_ref": "u2"},
        ],
    )
    for i in range(4):
        client.post(
            f"/api/projects/{pid}/radar/benchmarks",
            json={
                "author_handle": "@peer1",
                "platform": "B站",
                "title": f"通勤两小时焦虑吐槽 {i}",
                "views": 5000 + i * 200,
                "gives_verifiable_answer": "no",
                "topic_tag": "通勤",
            },
        )
    audit = client.post(
        f"/api/projects/{pid}/radar/supply-audit",
        json={"keyword": "通勤", "platform": "B站"},
    ).json()
    assert audit["competition_level"] == "low_verifiable"

    rec = client.post(
        f"/api/projects/{pid}/decisions/recommend",
        json={"account_id": acc["id"], "entry_mode": "rising_opportunity"},
    ).json()
    assert rec["primary"] is not None
    assert rec["primary"]["score_breakdown"]["trend_status"] == "unknown"
    assert "全网正在加速" not in json.dumps(rec["primary"], ensure_ascii=False)


def test_scenario_4_review_reversal_and_attribution_boundary(client):
    """
    验收例四：复盘反转
    甲：10万播放 +20关注 (0.2/千播) vs 乙：1万播放 +30关注 (3.0/千播)
    - 切换触达(reach) vs 涨粉(followers)时，优胜者反转（甲 vs 乙）
    - 切换为账号日增粉(account_level)时，取消单条涨粉归因
    - 仅有两条记录时，明确 suggest_reverify=True
    """
    proj = client.post("/api/projects", json={"name": "验收项目四"}).json()
    pid = proj["id"]
    acc = client.post(f"/api/projects/{pid}/accounts", json={"name": "复盘测试号", "platform": "抖音"}).json()

    p_a = client.post(
        f"/api/projects/{pid}/publishes",
        json={"account_id": acc["id"], "platform": "抖音", "actual_title": "甲作品", "primary_goal": "followers"},
    ).json()
    p_b = client.post(
        f"/api/projects/{pid}/publishes",
        json={"account_id": acc["id"], "platform": "抖音", "actual_title": "乙作品", "primary_goal": "followers"},
    ).json()

    m_a = client.post(
        f"/api/projects/{pid}/publishes/{p_a['id']}/snapshots",
        json={"window_label": "72h", "views": 100000, "new_followers": 20, "account_daily_new_followers": 40},
    ).json()
    m_b = client.post(
        f"/api/projects/{pid}/publishes/{p_b['id']}/snapshots",
        json={"window_label": "72h", "views": 10000, "new_followers": 30, "account_daily_new_followers": 35},
    ).json()
    assert m_a["followers_per_1k_views"] == 0.2
    assert m_b["followers_per_1k_views"] == 3.0

    cmp_followers = client.get(
        f"/api/projects/{pid}/review/compare",
        params={"account_id": acc["id"], "goal": "followers", "window_label": "72h"},
    ).json()
    assert cmp_followers["winner"]["publish_id"] == p_b["id"]
    assert cmp_followers["suggest_reverify"] is True

    cmp_reach = client.get(
        f"/api/projects/{pid}/review/compare",
        params={"account_id": acc["id"], "goal": "reach", "window_label": "72h"},
    ).json()
    assert cmp_reach["winner"]["publish_id"] == p_a["id"]

    cmp_account_level = client.get(
        f"/api/projects/{pid}/review/compare",
        params={
            "account_id": acc["id"],
            "goal": "followers",
            "window_label": "72h",
            "attribution_override": "account_level",
        },
    ).json()
    assert cmp_account_level["winner"] is None
    for row in cmp_account_level["ranked_organic"]:
        assert row["computed"]["followers_per_1k_views"] is None
        assert any("取消单条" in f for f in row["computed"]["flags"])


def test_scenario_5_prepped_assets_deadline_reversal_and_contradicting_evidence(client):
    """
    验收例五：提前准备能否改变决定
    - 距截止仅剩 45 分钟，从头深度实测需 120 分钟 -> 深度方案暂缓
    - 加入获准复用的提前实测录屏（节省 95 分钟 -> 补拍仅 25 分钟）-> 允许重排进入可行方案
    - 若新证据推翻原结论 -> 即使来得及也必须强制更正内容 (must_correct_content=True)
    """
    proj = client.post("/api/projects", json={"name": "验收项目五"}).json()
    pid = proj["id"]
    acc = client.post(
        f"/api/projects/{pid}/accounts",
        json={"name": "时效测试号", "platform": "B站", "primary_goal": "followers", "today_time_minutes": 120},
    ).json()
    client.post(
        f"/api/projects/{pid}/assets",
        json={"asset_type": "opinion", "title": "原判断记录", "content": "原有判断：长通勤必然亏损", "visibility": "public_quotable"},
    )

    # Without prepped recording, 120-min deep_verify cannot fit 45-min deadline -> goes to defer
    r_before = client.post(
        f"/api/projects/{pid}/decisions/recommend",
        json={
            "account_id": acc["id"],
            "entry_mode": "own_topic",
            "custom_topic": "通勤实测复盘",
            "override_budget_minutes": 120,
            "override_deadline_minutes": 45,
        },
    ).json()
    assert r_before["defer"] is not None
    assert r_before["defer"]["cost_minutes"] == 120

    # Add authorized reusable prepped recording saving 95 minutes (120 - 95 = 25 <= 45)
    client.post(
        f"/api/projects/{pid}/assets",
        json={
            "asset_type": "prepped_recording",
            "title": "提前录制的通勤实测录屏底材",
            "content": "已获准复用，补拍开头与核对新事实仅需 25 分钟",
            "visibility": "public_quotable",
            "reusable_prep": True,
            "reuse_minutes_saved": 95,
        },
    )

    r_after = client.post(
        f"/api/projects/{pid}/decisions/recommend",
        json={
            "account_id": acc["id"],
            "entry_mode": "own_topic",
            "custom_topic": "通勤实测复盘",
            "override_budget_minutes": 120,
            "override_deadline_minutes": 45,
            "new_contradicting_evidence": "最新官方班车直达后实际往返缩短为 40 分钟，原结论不再成立",
        },
    ).json()
    assert r_after["primary"] is not None
    assert r_after["primary"]["cost_minutes"] <= 45
    assert r_after["primary"]["feasibility"]["must_correct_content"] is True
    assert "更正" in r_after["primary"]["card_payload"]["what_to_shoot"]["title"]

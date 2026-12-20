from __future__ import annotations

from app.config import settings


def test_chinese_fts5_commute_exact_synonyms_single_char_english_update_delete(client):
    """
    回归红线二：
    「通勤」在「我拒绝了通勤两小时的工作」「通勤时间怎么算」「通勤」「租房和市区通勤」中全部命中；
    「用 Excel 做报价单」不命中；并验证同义词、单字、英文、修改与删除后索引实时更新。
    """
    proj = client.post("/api/projects", json={"name": "中文检索回归项目"}).json()
    pid = proj["id"]

    docs = [
        ("我拒绝了通勤两小时的工作", "实测记录"),
        ("通勤时间怎么算", "门到门拆解"),
        ("通勤", "关键词条目"),
        ("租房和市区通勤", "成本对比"),
        ("用 Excel 做报价单", "办公表格技巧"),
    ]
    ids = []
    for title, content in docs:
        r = client.post(f"/api/projects/{pid}/assets", json={"title": title, "content": content}).json()
        ids.append(r["id"])

    # Exact query '通勤'
    res = client.get(f"/api/projects/{pid}/search", params={"q": "通勤", "include_synonyms": False}).json()
    hit_titles = {item["title"] for item in res["results"]}
    assert hit_titles == {
        "我拒绝了通勤两小时的工作",
        "通勤时间怎么算",
        "通勤",
        "租房和市区通勤",
    }
    assert "用 Excel 做报价单" not in hit_titles

    # English query 'Excel' (case-insensitive)
    res_en = client.get(f"/api/projects/{pid}/search", params={"q": "excel", "include_synonyms": False}).json()
    assert [i["title"] for i in res_en["results"]] == ["用 Excel 做报价单"]

    # Single CJK character '租'
    res_1c = client.get(f"/api/projects/{pid}/search", params={"q": "租", "include_synonyms": False}).json()
    assert "租房和市区通勤" in {i["title"] for i in res_1c["results"]}

    # Synonym query '上下班路上' -> expands to '通勤'
    res_syn = client.get(f"/api/projects/{pid}/search", params={"q": "上下班路上", "include_synonyms": True}).json()
    assert len(res_syn["results"]) >= 4

    # Update & Delete index sync
    client.patch(f"/api/projects/{pid}/assets/{ids[2]}", json={"title": "改成做饭备菜", "content": "无相关词"})
    res_after_upd = client.get(f"/api/projects/{pid}/search", params={"q": "通勤", "include_synonyms": False}).json()
    assert "通勤" not in {i["title"] for i in res_after_upd["results"]}

    client.delete(f"/api/projects/{pid}/assets/{ids[0]}")
    res_after_del = client.get(f"/api/projects/{pid}/search", params={"q": "通勤", "include_synonyms": False}).json()
    assert "我拒绝了通勤两小时的工作" not in {i["title"] for i in res_after_del["results"]}


def test_strict_multi_project_isolation_and_immutable_publish_snapshot(client):
    """
    回归红线三：
    1) 更换客户后无法通过检索、旧 ID、任务 ID、SSE 或项目 JSON 导出拿到另一客户的私有资料
    2) 克隆空白模板默认去除原客户故事、数据与姓名
    3) 编辑账号档案不篡改历史发布记录的冻结档案快照
    """
    p_a = client.post("/api/projects", json={"name": "客户甲机密项目", "client_label": "张三真实客户"}).json()
    p_b = client.post("/api/projects", json={"name": "客户乙项目", "client_label": "李四客户"}).json()

    acc_a = client.post(
        f"/api/projects/{p_a['id']}/accounts",
        json={"name": "甲主号", "target_audience": "甲初始受众", "value_promise": "甲初始承诺"},
    ).json()
    secret_asset = client.post(
        f"/api/projects/{p_a['id']}/assets",
        json={
            "title": "甲机密内部报价单SECRET999",
            "content": "客户甲未公开核心配方 SECRET999",
            "visibility": "private_only",
        },
    ).json()
    draft_a = client.post(
        f"/api/projects/{p_a['id']}/studio/drafts/generate",
        json={"account_id": acc_a["id"], "custom_topic": "甲专属选题"},
    ).json()
    scan_a = client.post(
        f"/api/projects/{p_a['id']}/radar/scan",
        json={"source_ids": ["bilibili_hot"], "force_offline": True},
    ).json()

    # Cross-project search must return 0
    s_b = client.get(f"/api/projects/{p_b['id']}/search", params={"q": "SECRET999"}).json()
    assert s_b["count"] == 0

    # Cross-project direct URL access by IDs must return 404
    assert client.get(f"/api/projects/{p_b['id']}/studio/drafts/{draft_a['id']}").status_code == 404
    assert client.get(f"/api/projects/{p_b['id']}/tasks/{scan_a['job_id']}").status_code == 404
    assert client.get(f"/api/projects/{p_b['id']}/tasks/{scan_a['job_id']}/stream").status_code == 404
    assert client.patch(f"/api/projects/{p_b['id']}/assets/{secret_asset['id']}", json={"title": "hack"}).status_code == 404

    # Default JSON export excludes private_only assets and redacts client_label
    exp_a = client.get(f"/api/projects/{p_a['id']}/export-json").json()
    assert "SECRET999" not in str(exp_a)
    assert "张三真实客户" not in str(exp_a)

    # Clone blank template strips original stories/names/assets
    cloned = client.post(f"/api/projects/{p_a['id']}/clone-blank", params={"new_name": "客户丙空白"}).json()
    cloned_assets = client.get(f"/api/projects/{cloned['id']}/assets").json()
    cloned_accs = client.get(f"/api/projects/{cloned['id']}/accounts").json()
    assert len(cloned_assets) == 0
    assert cloned_accs[0]["target_audience"] == ""
    assert "甲主号" not in cloned_accs[0]["name"]

    # Freeze persona snapshot on publish; later account edits MUST NOT mutate historical PublishRecord
    pub = client.post(
        f"/api/projects/{p_a['id']}/publishes",
        json={"account_id": acc_a["id"], "platform": "抖音", "actual_title": "历史已发作品"},
    ).json()
    assert pub["persona_snapshot"]["target_audience"] == "甲初始受众"

    client.patch(
        f"/api/projects/{p_a['id']}/accounts/{acc_a['id']}",
        json={"target_audience": "完全改写后的新受众", "value_promise": "新承诺"},
    )
    pubs_after = client.get(f"/api/projects/{p_a['id']}/publishes").json()
    assert pubs_after[0]["persona_snapshot"]["target_audience"] == "甲初始受众"
    assert pubs_after[0]["persona_snapshot"]["value_promise"] == "甲初始承诺"


def test_offline_home_does_not_show_live_hot_boards(client):
    """回归红线一：断网离线模式下首页不显示实时热榜，但用户可依靠个人素材完成决策"""
    settings.offline_mode = True
    proj = client.post("/api/projects", json={"name": "离线首屏项目"}).json()
    pid = proj["id"]
    acc = client.post(
        f"/api/projects/{pid}/accounts",
        json={"name": "离线新人", "target_audience": "自由职业者", "today_time_minutes": 40},
    ).json()
    client.post(
        f"/api/projects/{pid}/assets",
        json={"title": "个人报价踩坑账单", "content": "真实项目分阶段收款踩坑经验", "visibility": "public_quotable"},
    )
    dash = client.get(f"/api/projects/{pid}/dashboard", params={"account_id": acc["id"]}).json()
    assert dash["offline_mode"] is True
    assert all(s["status"] == "offline" for s in dash["source_statuses"])
    assert dash["decision_bundle"]["primary"] is not None

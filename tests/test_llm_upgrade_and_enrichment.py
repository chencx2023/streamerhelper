from __future__ import annotations

import asyncio
import json
from pathlib import Path

from app.config import settings
from app.services.collectors import BilibiliPopularCollector, DoubanDiscussionCollector, ZhihuHotCollector
from app.services.llm import ProviderText, reset_llm_memory_cache


def test_llm_encrypted_persistence_across_restart_and_health_status(client):
    """API key is encrypted in local vault (no plaintext on disk), survives restart, and reflects in /api/health."""
    secret = "sk-deepseek-persist-verify-987654321"
    h0 = client.get("/api/health").json()
    assert h0["llm_status"]["mode"] == "local_rules"
    assert h0["llm_status"]["badge_text"] == "本地模板降级中"

    put = client.put(
        "/api/settings/llm",
        json={
            "provider": "deepseek",
            "base_url": "https://api.deepseek.com/v1",
            "model_name": "deepseek-chat",
            "api_key": secret,
        },
    ).json()
    assert put["has_key"] is True
    assert put["persisted"] is True
    assert secret not in json.dumps(put)

    # Vault file exists beside DB and MUST NOT store plaintext secret
    vault_file = Path(settings.resolved_db_path).parent / ".llm_vault.json"
    assert vault_file.exists()
    assert secret not in vault_file.read_text(encoding="utf-8")

    # Simulate backend process restart by clearing in-memory cache
    reset_llm_memory_cache()

    h1 = client.get("/api/health").json()
    assert h1["llm_status"]["mode"] == "llm"
    assert h1["llm_status"]["provider"] == "deepseek"
    assert h1["llm_status"]["persisted"] is True
    assert "DeepSeek" in h1["llm_status"]["badge_text"]

    cfg_after = client.get("/api/settings/llm").json()
    assert cfg_after["has_key"] is True
    assert cfg_after["persisted"] is True
    assert secret not in json.dumps(cfg_after)


def test_real_llm_three_layer_kernel_extract_and_real_token_cost(client, monkeypatch):
    """When live LLM is configured, radar ingest calls three_layer_kernel_extract and logs real usage-based cost."""
    client.put(
        "/api/settings/llm",
        json={
            "provider": "deepseek",
            "base_url": "https://api.deepseek.com/v1",
            "model_name": "deepseek-chat",
            "api_key": "sk-deepseek-live-kernel-12345",
        },
    )

    llm_kernel_json = json.dumps(
        {
            "entities": ["通勤", "假装体面", "时间账本"],
            "amateur_friendly": True,
            "celebrity_downweighted": False,
            "lifecycle": "rising",
            "l1": {
                "event_summary": "打工人吐槽月薪涨两千却每天多通勤两小时半",
                "surface_meme": "两千块买断你每月五十五小时自由时间",
                "half_life": "常青职场痛点，每逢春招秋招反复爆发",
                "verified_facts": ["来自用户手动投喂与高赞评论"],
                "title_only_inferences": [],
                "lifecycle": "rising",
                "remaining_window_note": "常青职场决策痛点，无短命时效限制",
            },
            "l2": {
                "conflict_type": "旧规训 vs 新共识冲突",
                "old_norm_vs_new_consensus": "旧规训：月薪高就是好工作；新共识：扣除隐性通勤耗损后的真实时薪才是命",
                "audience_wants": "3 分钟算清手里两个 offer 哪个不亏",
                "blocked_by": "只盯月薪数字，不敢面对每天 3 小时在路上的消耗",
                "cost_if_wrong": "入职三个月被通勤拖垮精力",
            },
            "l3": {
                "demand_type": "情绪母题",
                "kernel_name": "体面数字背后的隐性时间被白嫖感",
                "evergreen_emotion_motif": "识破表面高薪陷阱后的清醒掌控欲",
                "life_insight": "让人窒息的不是工资低，而是多赚的那点钱刚好拿去续命和买通勤焦虑。",
                "psych_mechanism": "把抽象委屈折算成具体时薪数字，瞬间完成自我说服与情绪释放",
                "three_scenarios": [
                    "晚上十点盯着两份 offer 纠结要不要为了两千块搬家",
                    "早高峰挤地铁时算自己今天多花的时间值多少钱",
                    "周末复盘为什么月薪涨了但存款和精力反而少了",
                ],
            },
            "counterexamples": ["反例：若高薪岗位带来核心履历跃迁，不能只按短期时薪判断"],
            "unknowns": ["尚缺目标城市具体房租差价样本"],
        },
        ensure_ascii=False,
    )

    seen_prompts: list[str] = []

    async def fake_provider(*args, **kwargs):
        seen_prompts.append(args[5])
        return ProviderText(llm_kernel_json, prompt_tokens=1200, completion_tokens=600)

    monkeypatch.setattr("app.services.llm._call_provider_once", fake_provider)

    pid = client.post("/api/projects", json={"name": "真LLM拆解测试"}).json()["id"]
    client.post(
        f"/api/projects/{pid}/radar/ingest/manual",
        json={
            "title": "月薪多2000但单程通勤90分钟值不值",
            "content": "[高赞热评] (赞882) 我上次就是为了多两千去了郊区，半年瘦了十斤还看病花了三千",
        },
    )

    assert len(seen_prompts) == 1
    assert "高赞热评" in seen_prompts[0]

    clusters = client.get(f"/api/projects/{pid}/radar/clusters").json()
    assert clusters[0]["l1"]["surface_meme"] == "两千块买断你每月五十五小时自由时间"
    assert "旧规训" in clusters[0]["l2"]["old_norm_vs_new_consensus"]
    assert clusters[0]["l3"]["evergreen_emotion_motif"] == "识破表面高薪陷阱后的清醒掌控欲"

    usage = client.get("/api/settings/llm/usage", params={"project_id": pid}).json()
    assert usage[0]["status"] == "ok"
    assert usage[0]["step_name"] == "three_layer_kernel_extract"
    # Real token cost: (1200/1e6)*0.27 + (600/1e6)*1.10 = 0.000984 (NOT hardcoded 0.005!)
    assert abs(usage[0]["estimated_cost_usd"] - 0.000984) < 1e-6


def test_real_llm_studio_persona_storyboard_and_async_sse(client, monkeypatch):
    """Studio preview/generate/generate-async fuse persona sliders + format + forbidden words via real LLM."""
    client.put(
        "/api/settings/llm",
        json={
            "provider": "gemini",
            "base_url": "https://generativelanguage.googleapis.com/v1beta",
            "model_name": "gemini-2.0-flash",
            "api_key": "AIzaSy-test-studio-key-123456",
        },
    )

    angles_json = json.dumps(
        {
            "angles": [
                {"index": 0, "name": "毒舌账本反差法", "core_point": "直接拆穿表面月薪幻觉", "proof_method": "白纸算真实时薪", "ending": "给5分钟自测公式"},
                {"index": 1, "name": "反常识踩坑实录", "core_point": "展示通勤如何悄悄吃掉下班后副业时间", "proof_method": "时间条可视化", "ending": "评论区留数字"},
                {"index": 2, "name": "互动网页现场测算", "core_point": "用10秒滑块算出你值不值跳槽", "proof_method": "单文件HTML玩具演示", "ending": "下期加入加班变量"},
            ]
        },
        ensure_ascii=False,
    )

    storyboard_json = json.dumps(
        {
            "angles": json.loads(angles_json)["angles"],
            "titles": ["两千块买走你55小时，这笔买卖你做吗？", "别只看月薪差价：通勤账本算完直接清醒"],
            "cover_text": "多2000少55小时值吗",
            "hooks": [
                {"type": "结果反差", "text": "两千块买你每个月五十五小时，你卖不卖？"},
                {"type": "具体问题", "text": "明天中午前就要签字，这笔通勤账你算漏了哪一栏？"},
                {"type": "视觉动作", "text": "红笔划掉表面月薪，三行数字立刻露出真实时薪。"},
            ],
            "recommended_hook_index": 0,
            "recommended_hook_reason": "直给反差数字，前3秒精准筛出在选 offer 的人",
            "storyboard": [
                {"index": 1, "camera_action": "俯拍白纸特写，粗笔写出 2000 元 vs 55 小时", "spoken_text": "两千块买你每个月五十五小时，你卖不卖？", "screen_text": "2000元 vs 55h", "payoff_flag": False},
                {"index": 2, "camera_action": "切出两条时间条对比", "spoken_text": "很多人跳槽只看月薪涨了两千，却忘了每天多坐两小时半地铁。", "screen_text": "隐性时间成本", "payoff_flag": False},
                {"index": 3, "camera_action": "手指点出真实时薪结果卡片", "spoken_text": "把工作加通勤全算进去，高薪那份真实时薪反而低了快四块钱。", "screen_text": "49.59元/h vs 53.48元/h", "payoff_flag": True},
                {"index": 4, "camera_action": "定格自测公式清单两秒", "spoken_text": "把这条三行公式存下来，今晚套一遍你自己的数字。", "screen_text": "三行自测口径", "payoff_flag": False},
            ],
            "prep_checklist": ["白纸和红黑粗笔", "核对三行算例数字"],
            "shoot_order": ["先拍第3镜结果特写", "再拍第1镜画圈开场", "最后补齐中段口播"],
            "pinned_comment": "把你手里两个选项的月薪和单程分钟发评论区，下期挑三条直接算。",
            "next_episode_promise": "下一期只加一个变量：每周隐性加班小时数。",
            "interactive_tool_vibe_prompt": "生成一个单文件 HTML 小红书/B站互动玩具「Offer真实时薪翻转器」，支持拖动通勤滑块实时变色并生成可截图结果卡。",
        },
        ensure_ascii=False,
    )

    captured_prompts: list[tuple[str, str]] = []

    async def fake_provider(*args, **kwargs):
        sys_p, user_p = args[4], args[5]
        captured_prompts.append((sys_p, user_p))
        if "persona_angles" in sys_p or "3 个真正差异化的切入立意" in sys_p:
            return ProviderText(angles_json, prompt_tokens=500, completion_tokens=300)
        return ProviderText(storyboard_json, prompt_tokens=1500, completion_tokens=900)

    monkeypatch.setattr("app.services.llm._call_provider_once", fake_provider)

    pid = client.post("/api/projects", json={"name": "真LLM创作台项目"}).json()["id"]
    acc = client.post(
        f"/api/projects/{pid}/accounts",
        json={
            "name": "毒舌算账官",
            "platform": "B站",
            "background": "前大厂HRBP，专拆职场数字陷阱",
            "style_sharpness": 95,
            "style_absurdity": 80,
            "style_practicality": 90,
        },
    ).json()["id"]
    fmt = client.post(
        f"/api/projects/{pid}/vault/formats",
        json={"name": "红笔算账体", "fixed_opening": "先把这行划掉", "visual_rules": "俯拍白纸红笔特写"},
    ).json()["id"]

    # 1. Angles preview via LLM
    prev = client.post(
        f"/api/projects/{pid}/studio/angles/preview",
        json={"account_id": acc, "custom_topic": "两个offer怎么算", "format_id": fmt},
    ).json()
    assert prev["generation_mode"] == "gemini"
    assert prev["angles"][0]["name"] == "毒舌账本反差法"

    # 2. Full storyboard generate via LLM
    draft = client.post(
        f"/api/projects/{pid}/studio/drafts/generate",
        json={
            "account_id": acc,
            "custom_topic": "两个offer怎么算",
            "format_id": fmt,
            "platform": "B站",
            "include_interactive_tool": True,
        },
    ).json()
    assert draft["versions"][0]["generation_mode"] == "llm:gemini"
    assert "Offer真实时薪翻转器" in draft["payload"]["interactive_tool"]["single_file_html_prompt"]
    assert "先把这行划掉" in draft["payload"]["hooks"][0]["text"]
    assert "前大厂HRBP" in captured_prompts[-1][1]
    assert '"sharpness_锐度金句": 95' in captured_prompts[-1][1]

    # 3. Async SSE draft generation endpoint works and emits stage + done events
    async_res = client.post(
        f"/api/projects/{pid}/studio/drafts/generate-async",
        json={"account_id": acc, "custom_topic": "异步流式生成测试", "platform": "小红书"},
    ).json()
    assert async_res["job_id"]
    sse = client.get(async_res["stream_url"])
    assert sse.status_code == 200
    assert "event: done" in sse.text
    assert "draft_id" in sse.text


def test_bilibili_comment_enrichment_douban_excerpt_and_zhihu_fallback(monkeypatch):
    """Verify top-N hot-comment enrichment for Bilibili, OP excerpt for Douban, and Zhihu public fallback."""

    class FakeResp:
        def __init__(self, status_code: int, json_data=None, text_data: str = ""):
            self.status_code = status_code
            self._json = json_data
            self.text = text_data

        def raise_for_status(self):
            if self.status_code >= 400:
                raise RuntimeError(f"HTTP {self.status_code}")

        def json(self):
            return self._json

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def get(self, url, headers=None, timeout=None):
            if "popular?" in url:
                return FakeResp(
                    200,
                    {
                        "data": {
                            "list": [
                                {"bvid": "BV1test001", "aid": 1001, "title": "通勤3小时真实记录", "desc": "原视频简介", "owner": {"name": "UP主A"}, "stat": {"view": 50000}}
                            ]
                        }
                    },
                )
            if "v2/reply" in url:
                return FakeResp(
                    200,
                    {
                        "code": 0,
                        "data": {
                            "replies": [
                                {"like": 998, "content": {"message": "每天早高峰挤地铁真的让人麻木"}},
                                {"like": 420, "content": {"message": "我换了近的房子后睡眠多了一小时"}},
                            ]
                        },
                    },
                )
            if "api.zhihu.com/topstory" in url:
                return FakeResp(401, {"error": "auth"})
            if "cache.thepaper.cn" in url:
                return FakeResp(
                    200,
                    {"data": {"hotNews": [{"contId": "9001", "name": "公开澎湃热榜测试话题", "nodeInfo": {"name": "社会"}}]}},
                )
            if "douban.com/group/explore" in url:
                return FakeResp(
                    200,
                    text_data='<div class="channel-item"><h3><a href="https://www.douban.com/group/topic/12345/">租房避坑帖</a></h3></div>',
                )
            if "douban.com/group/topic/12345/" in url:
                return FakeResp(
                    200,
                    text_data='<div class="topic-richtext">看房一定晚上去测隔音和水压</div><div class="reply-doc"><p class="reply-content">太真实了上次白天看房被坑惨</p></div>',
                )
            return FakeResp(404)

    monkeypatch.setattr("app.services.collectors.httpx.AsyncClient", FakeClient)

    bili_items, _ = asyncio.run(BilibiliPopularCollector().fetch())
    assert "[高赞热评]" in bili_items[0].raw_excerpt
    assert "每天早高峰挤地铁" in bili_items[0].raw_excerpt
    assert bili_items[0].extra.get("has_comments") is True

    zhihu_items, _ = asyncio.run(ZhihuHotCollector().fetch())
    assert len(zhihu_items) == 1
    assert zhihu_items[0].raw_title == "公开澎湃热榜测试话题"
    assert zhihu_items[0].aggregator_channel == "thepaper_public_fallback"

    douban_items, _ = asyncio.run(DoubanDiscussionCollector().fetch())
    assert "[首楼摘要]" in douban_items[0].raw_excerpt
    assert "隔音和水压" in douban_items[0].raw_excerpt
    assert "[高赞热评]" in douban_items[0].raw_excerpt


def test_allowed_origins_env_whitelist_for_lan_and_external_deploy(client, monkeypatch):
    """Verify ALLOWED_ORIGINS supports LAN mobile testing & deployment while keeping spoofing blocked."""
    # Unwhitelisted LAN origin is rejected by default
    r_blocked = client.post(
        "/api/projects",
        json={"name": "未加白名单测试"},
        headers={"Origin": "http://192.168.1.88:3000"},
    )
    assert r_blocked.status_code == 403

    # Configure ALLOWED_ORIGINS -> LAN origin & custom domain allowed
    monkeypatch.setenv("ALLOWED_ORIGINS", "http://192.168.1.88:3000, https://ks.example.com/")
    r_lan = client.post(
        "/api/projects",
        json={"name": "局域网手机实测项目"},
        headers={"Origin": "http://192.168.1.88:3000"},
    )
    assert r_lan.status_code == 200

    r_ext = client.post(
        "/api/projects",
        json={"name": "外网域名项目"},
        headers={"Origin": "https://ks.example.com"},
    )
    assert r_ext.status_code == 200

    # Spoofed userinfo origin MUST STILL BE 403!
    r_spoof = client.post(
        "/api/projects",
        json={"name": "伪造来源"},
        headers={"Origin": "http://localhost:80@evil.com"},
    )
    assert r_spoof.status_code == 403


def test_local_provider_with_non_empty_api_key_auto_infers_provider_never_drops_key(client):
    """If a user leaves provider='local' while filling DeepSeek URL & API key, never silently drop the key."""
    secret = "sk-deepseek-autoinfer-777777"
    res = client.put(
        "/api/settings/llm",
        json={
            "provider": "local",
            "base_url": "https://api.deepseek.com/v1",
            "model_name": "deepseek-chat",
            "api_key": secret,
        },
    ).json()
    assert res["provider"] == "deepseek"
    assert res["provider_auto_inferred"] is True
    assert res["has_key"] is True
    assert res["persisted"] is True
    assert secret not in json.dumps(res)

    h = client.get("/api/health").json()
    assert h["llm_status"]["mode"] == "llm"
    assert h["llm_status"]["provider"] == "deepseek"


def test_studio_local_director_uses_llm_for_unlocked_and_blocks_locked(client, monkeypatch):
    """Local Director calls live LLM for unlocked de_preach/concrete_example and blocks locked segments without calling LLM."""
    client.put(
        "/api/settings/llm",
        json={
            "provider": "deepseek",
            "base_url": "https://api.deepseek.com/v1",
            "model_name": "deepseek-chat",
            "api_key": "sk-deepseek-director-test-123",
        },
    )

    llm_calls: list[str] = []

    async def fake_provider(*args, **kwargs):
        sys_p = args[4]
        llm_calls.append(sys_p)
        if "局部改稿导演" in sys_p:
            return ProviderText(
                json.dumps({"spoken_text": "直接算账：每天多挤 90 分钟地铁，一年少睡 330 小时。", "screen_text": "一年少睡330h"}, ensure_ascii=False),
                prompt_tokens=300,
                completion_tokens=80,
            )
        return ProviderText("NOT_NEEDED")

    monkeypatch.setattr("app.services.llm._call_provider_once", fake_provider)

    pid = client.post("/api/projects", json={"name": "导演LLM项目"}).json()["id"]
    acc = client.post(f"/api/projects/{pid}/accounts", json={"name": "测试号", "platform": "抖音"}).json()["id"]
    # Create local draft by temporarily using previewed_angles (fake_provider returns non-JSON for storyboard -> falls back cleanly)
    previewed = [
        {"index": 0, "name": "保留立意A", "core_point": "先看真实耗时"},
        {"index": 1, "name": "保留立意B", "core_point": "对比错误操作"},
        {"index": 2, "name": "保留立意C", "core_point": "30分钟小实验"},
    ]
    draft = client.post(
        f"/api/projects/{pid}/studio/drafts/generate",
        json={
            "account_id": acc,
            "custom_topic": "通勤怎么选房子",
            "selected_angle_index": 1,
            "previewed_angles": previewed,
        },
    ).json()
    assert draft["payload"]["selected_angle"]["name"] == "保留立意B"

    # Lock segment 0
    client.post(
        f"/api/projects/{pid}/studio/drafts/{draft['id']}/rewrite",
        json={"action": "toggle_lock", "segment_index": 0, "locked": True},
    )
    calls_before_locked = len(llm_calls)
    conflict = client.post(
        f"/api/projects/{pid}/studio/drafts/{draft['id']}/rewrite",
        json={"action": "de_preach", "segment_index": 0},
    ).json()
    assert conflict["conflict"] is True
    assert len(llm_calls) == calls_before_locked  # NEVER invokes LLM for locked segment!

    # Unlocked segment 1 calls LLM director
    ok_rw = client.post(
        f"/api/projects/{pid}/studio/drafts/{draft['id']}/rewrite",
        json={"action": "concrete_example", "segment_index": 1},
    ).json()
    assert ok_rw["conflict"] is False
    assert "一年少睡 330 小时" in ok_rw["payload"]["storyboard"][1]["spoken_text"]
    assert "AI 替换具体例子" in ok_rw["change_summary"]


def test_manual_reanalyze_calls_live_llm_even_on_example_cluster(client, monkeypatch):
    """Explicit user-triggered AI 深度拆解 (/reanalyze) MUST call live LLM even when cluster.is_example=True."""
    client.put(
        "/api/settings/llm",
        json={
            "provider": "deepseek",
            "base_url": "https://api.deepseek.com/v1",
            "model_name": "deepseek-chat",
            "api_key": "sk-deepseek-reanalyze-demo-123",
        },
    )

    llm_kernel_json = json.dumps(
        {
            "entities": ["底材复用", "截止时间"],
            "amateur_friendly": True,
            "celebrity_downweighted": False,
            "lifecycle": "evergreen",
            "l1": {
                "event_summary": "创作者临近截止靠提前录好的实测底材 25 分钟救场",
                "surface_meme": "45 分钟死线前靠复用底材反杀",
                "half_life": "常青实操方法，长期有效",
                "verified_facts": ["来自教学示例事件簇"],
                "title_only_inferences": [],
                "lifecycle": "evergreen",
                "remaining_window_note": "常青实操题，无短命时效窗口",
            },
            "l2": {
                "conflict_type": "实用操作卡点",
                "old_norm_vs_new_consensus": "旧习惯：每期从零重拍；新方法：提前沉淀可复用实测底材",
                "audience_wants": "死线前 30 分钟内交出高质量实证内容",
                "blocked_by": "平时没沉淀模块化底材",
                "cost_if_wrong": "赶工粗制滥造或错过发布窗口",
            },
            "l3": {
                "demand_type": "实用任务",
                "kernel_name": "模块化预制底材抗截止焦虑",
                "evergreen_emotion_motif": "告别临阵抓瞎的掌控感",
                "life_insight": "高手赶死线不是手速快，而是平时就把 70% 的实测镜头提前存进了素材库。",
                "psych_mechanism": "把不可控的时间焦虑拆解成可预置的标准零件",
                "three_scenarios": ["热点突发只剩半小时剪辑", "周更排期撞上临时加班", "多平台同题快速换开头"],
            },
            "counterexamples": ["反例：高度依赖现场突发现实画面的新闻类话题无法完全预制"],
            "unknowns": ["尚缺不同题材底材复用率对比"],
        },
        ensure_ascii=False,
    )

    calls = 0

    async def fake_provider(*args, **kwargs):
        nonlocal calls
        calls += 1
        return ProviderText(llm_kernel_json, prompt_tokens=900, completion_tokens=450)

    monkeypatch.setattr("app.services.llm._call_provider_once", fake_provider)

    pid = client.post("/api/projects", json={"name": "示例簇重拆测试"}).json()["id"]
    client.post(
        f"/api/projects/{pid}/radar/ingest/manual",
        json={"title": "【教学示例】截止只剩45分钟怎么救场", "content": "预制素材测试", "is_example": True},
    )
    assert calls == 0  # Automatic ingest skips example clusters cleanly

    clusters = client.get(f"/api/projects/{pid}/radar/clusters").json()
    cid = clusters[0]["id"]
    assert clusters[0]["is_example"] is True

    re_res = client.post(f"/api/projects/{pid}/radar/clusters/{cid}/reanalyze").json()
    assert calls == 1
    assert re_res["generation_mode"] == "deepseek"
    assert re_res["l1"]["surface_meme"] == "45 分钟死线前靠复用底材反杀"
    assert re_res["l3"]["evergreen_emotion_motif"] == "告别临阵抓瞎的掌控感"


def test_deepseek_reasoner_probe_url_normalization_and_4xx_fail_fast(client, monkeypatch):
    """
    Verify:
    1) Trailing /chat/completions in base_url is normalized (never doubled).
    2) deepseek-reasoner omits temperature/response_format, uses >=512 probe max_tokens, and handles content=None safely.
    3) HTTP 401/404 in run_structured_step fails fast on attempt 1 with status='provider_error' (no 3x waste).
    """
    put = client.put(
        "/api/settings/llm",
        json={
            "provider": "deepseek",
            "base_url": "https://api.deepseek.com/v1/chat/completions",
            "model_name": "deepseek-reasoner",
            "api_key": "sk-deepseek-reasoner-test-888",
        },
    ).json()
    assert put["base_url"] == "https://api.deepseek.com/v1"

    seen_requests: list[dict] = []

    class FakeHttpResp:
        def __init__(self, status_code: int, payload: dict | None = None, text: str = ""):
            self.status_code = status_code
            self._payload = payload or {}
            self.text = text
            self.reason_phrase = "ERR"

        def json(self):
            return self._payload

    mode = {"scenario": "reasoner_probe"}

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, headers=None, json=None):
            seen_requests.append({"url": url, "body": json})
            if mode["scenario"] == "reasoner_probe":
                if json.get("stream"):
                    return FakeHttpResp(200, text='data: {"choices":[{"delta":{"content":"STREAM_OK"}}]}\n')
                if "ping" in json["messages"][0]["content"]:
                    # Simulate content=None case on first call or valid JSON
                    return FakeHttpResp(200, {"choices": [{"message": {"content": '{"ping":"pong"}'}}], "usage": {"prompt_tokens": 10, "completion_tokens": 5}})
                # Return content=None to ensure ProviderText does NOT coerce None into "None"
                return FakeHttpResp(200, {"choices": [{"message": {"content": None, "reasoning_content": "thinking..."}}]})
            # Scenario: 404 Model Not Exist (e.g. deepseek-flash)
            return FakeHttpResp(404, {"error": {"message": "Model Not Exist"}})

    monkeypatch.setattr("app.services.llm.httpx.AsyncClient", FakeAsyncClient)

    probe = client.post("/api/settings/llm/test").json()
    # URL was normalized (no /chat/completions/chat/completions)
    assert all(r["url"] == "https://api.deepseek.com/v1/chat/completions" for r in seen_requests)
    # Reasoner omitted temperature & response_format and used >=512 probe max_tokens
    assert all("temperature" not in r["body"] and "response_format" not in r["body"] for r in seen_requests)
    assert seen_requests[0]["body"]["max_tokens"] >= 512
    assert seen_requests[1]["body"]["max_tokens"] >= 1024
    # content=None MUST evaluate to empty -> text capability False (NOT coerced to "None"!)
    assert probe["capabilities"]["text"] is False
    assert probe["capabilities"]["structured"] is True
    assert probe["capabilities"]["streaming"] is True

    # Now test 404 fail-fast in run_structured_step (should make ONLY 1 HTTP call, not 3!)
    from app import db as app_db
    from app.services.llm import CritiqueSchema, run_structured_step

    mode["scenario"] = "404_error"
    seen_requests.clear()
    pid = client.post("/api/projects", json={"name": "4xx快速失败测试"}).json()["id"]
    with app_db.session_scope() as session:
        res = asyncio.run(
            run_structured_step(
                session,
                pid,
                "candidate_critique",
                "测试快速失败",
                CritiqueSchema,
                lambda: {"most_likely_failure": "本地接管", "falsifying_evidence": "无", "half_time_validation": "图文"},
            )
        )
    assert len(seen_requests) == 1
    assert res["mode"] == "local_rules"
    assert "Model Not Exist" in res["fallback_scope"]
    usage = client.get("/api/settings/llm/usage", params={"project_id": pid}).json()
    assert usage[0]["status"] == "provider_error"
    assert usage[0]["repair_attempts"] == 0


def test_studio_bilibili_mmss_over_60s_and_topic_aware_interactive_tool(client):
    """Verify Bilibili chapters format >=60s as MM:SS (never 00:65) and non-commute tool specs don't leak Offer numbers."""
    from app.services.studio import _fmt_mmss, build_interactive_tool_spec

    assert _fmt_mmss(0) == "00:00"
    assert _fmt_mmss(59) == "00:59"
    assert _fmt_mmss(65) == "01:05"
    assert _fmt_mmss(125) == "02:05"

    non_commute = build_interactive_tool_spec("家庭周日晚40分钟备菜动线", has_artifact=False)
    dump = json.dumps(non_commute, ensure_ascii=False)
    assert "家庭周日晚40分钟备菜动线" in dump
    assert "12000元" not in dump
    assert "36.36" not in dump

    commute = build_interactive_tool_spec("两个 offer 通勤时薪对比", has_artifact=True, artifact_title="计算器")
    assert "36.36" in json.dumps(commute, ensure_ascii=False)


def test_deepseek_flash_pricing_inference_and_async_sse_rec_generation(client, monkeypatch):
    """
    Verify:
    1) deepseek-flash is recognized in MODEL_PRICING_PER_1M (both exact and versioned prefix),
       is NOT treated as a reasoning model, and auto-infers provider='deepseek' without overwriting model_name.
    2) /studio/drafts/generate-async with recommendation_id emits provider/model stage events (including deepseek-flash)
       before terminal done event, and links the created draft back to recommendation_id.
    """
    from app.services.llm import MODEL_PRICING_PER_1M, _is_reasoning_model, estimate_llm_cost_usd

    assert "deepseek-flash" in MODEL_PRICING_PER_1M
    assert _is_reasoning_model("deepseek-flash") is False
    flash_cost = estimate_llm_cost_usd("deepseek", "deepseek-flash", 1_000_000, 1_000_000)
    flash_ver_cost = estimate_llm_cost_usd("deepseek", "deepseek-flash-1214", 1_000_000, 1_000_000)
    chat_cost = estimate_llm_cost_usd("deepseek", "deepseek-chat", 1_000_000, 1_000_000)
    assert abs(flash_cost - 0.42) < 1e-6
    assert abs(flash_ver_cost - 0.42) < 1e-6
    assert flash_cost < chat_cost

    put = client.put(
        "/api/settings/llm",
        json={
            "provider": "local",
            "base_url": "",
            "model_name": "deepseek-flash",
            "api_key": "sk-deepseek-flash-preserve-001",
        },
    ).json()
    assert put["provider"] == "deepseek"
    assert put["provider_auto_inferred"] is True
    assert put["model_name"] == "deepseek-flash"
    assert put["base_url"] == "https://api.deepseek.com/v1"

    health = client.get("/api/health").json()
    assert health["llm_status"]["mode"] == "llm"
    assert health["llm_status"]["model_name"] == "deepseek-flash"

    storyboard_json = json.dumps(
        {
            "angles": [
                {"index": 0, "name": "立意A", "core_point": "直接摊开隐性通勤账本"},
                {"index": 1, "name": "立意B", "core_point": "先拆解最常见误算陷阱"},
                {"index": 2, "name": "立意C", "core_point": "现场用三行数字验真假"},
            ],
            "titles": ["别只看月薪差价：Flash 极速算清真实时薪"],
            "cover_text": "通勤账本三行算清",
            "hooks": [
                {"type": "结果反差", "text": "多两千块买走你 55 小时，这笔账先算清。"},
                {"type": "具体问题", "text": "明天签字前，通勤时间成本你折算进去了吗？"},
                {"type": "视觉动作", "text": "白纸画三条对比线，三秒露出真实时薪。"},
            ],
            "recommended_hook_index": 0,
            "recommended_hook_reason": "直给反差数字",
            "storyboard": [
                {"index": 1, "camera_action": "俯拍白纸特写", "spoken_text": "多两千块买走你五十五小时，卖吗？", "screen_text": "2000元 vs 55h", "payoff_flag": False},
                {"index": 2, "camera_action": "展示通勤时间对比条", "spoken_text": "每天多花两小时半通勤，一个月少五十五小时。", "screen_text": "每月少55h", "payoff_flag": False},
                {"index": 3, "camera_action": "红笔圈出真实时薪", "spoken_text": "算完真实时薪，高薪那份反而每小时少赚四块。", "screen_text": "真实时薪反转", "payoff_flag": True},
            ],
            "prep_checklist": ["白纸", "红黑笔"],
            "shoot_order": ["先拍第3镜", "再拍第1镜", "最后补第2镜"],
            "pinned_comment": "评论区留下你的月薪和单程通勤分钟数。",
            "next_episode_promise": "下期只加一个变量：每周隐性加班时长。",
            "interactive_tool_vibe_prompt": "",
        },
        ensure_ascii=False,
    )

    async def fake_flash_provider(*args, **kwargs):
        assert args[2] == "deepseek-flash"
        return ProviderText(storyboard_json, prompt_tokens=1000, completion_tokens=500)

    monkeypatch.setattr("app.services.llm._call_provider_once", fake_flash_provider)

    pid = client.post("/api/projects", json={"name": "Flash异步SSE项目"}).json()["id"]
    acc = client.post(f"/api/projects/{pid}/accounts", json={"name": "极速号", "platform": "B站"}).json()["id"]
    client.post(f"/api/projects/{pid}/assets", json={"title": "实测账单", "content": "真实通勤账单对比", "visibility": "public_quotable"})
    rec_bundle = client.post(
        f"/api/projects/{pid}/decisions/recommend",
        json={"account_id": acc, "entry_mode": "own_topic", "custom_topic": "两个 offer 差多少钱"},
    ).json()
    rec_id = (rec_bundle["primary"] or rec_bundle["experiment"])["id"]

    async_res = client.post(
        f"/api/projects/{pid}/studio/drafts/generate-async",
        json={"account_id": acc, "recommendation_id": rec_id, "platform": "B站"},
    ).json()
    assert async_res["job_id"]

    sse = client.get(async_res["stream_url"])
    assert sse.status_code == 200
    assert "loading_persona" in sse.text
    assert "DeepSeek (deepseek-flash)" in sse.text
    assert "auditing" in sse.text
    assert "event: done" in sse.text

    job = client.get(f"/api/projects/{pid}/tasks/{async_res['job_id']}").json()
    assert job["status"] == "completed"
    draft_id = job["result"]["draft_id"]

    draft = client.get(f"/api/projects/{pid}/studio/drafts/{draft_id}").json()
    assert draft["recommendation_id"] == rec_id
    assert draft["platform"] == "B站"
    assert draft["versions"][0]["generation_mode"] == "llm:deepseek"

    usage = client.get("/api/settings/llm/usage", params={"project_id": pid}).json()
    assert usage[0]["model_name"] == "deepseek-flash"
    # (1000/1e6)*0.14 + (500/1e6)*0.28 = 0.00028
    assert abs(usage[0]["estimated_cost_usd"] - 0.00028) < 1e-6


def test_rec_async_idempotency_fallback_visibility_db_rollback_and_proxy_inference(client, monkeypatch):
    """
    Regression coverage for:
    1) Custom third-party proxy URL + deepseek model infers openai_compatible (not deepseek),
       and o4-mini is recognized as OpenAI reasoning model.
    2) test_llm_connection short-circuits probes 2 & 3 on deterministic 4xx error (1 HTTP call, not 3).
    3) /studio/drafts/generate-async with recommendation_id is idempotent (reuses job, never creates
       duplicate drafts on page refresh), and allows clean retry if a previous job failed.
    4) Live LLM 4xx fallback surfaces fallback_scope in SSE done event and job.result.
    5) DB IntegrityError inside _run_generate_draft_background rolls back cleanly, marks job failed,
       and emits SSE error instead of hanging in 'running'.
    """
    from app import db as app_db
    from app.models import JobTask
    from app.routers import studio as studio_router
    from app.services import llm as llm_svc

    # 1. Provider & reasoning inference edge cases
    assert llm_svc._infer_provider_from_hint("https://openrouter.ai/api/v1", "deepseek/deepseek-chat", "sk-or-1") == "openai_compatible"
    assert llm_svc._infer_provider_from_hint("https://dashscope.aliyuncs.com/compatible-mode/v1", "qwen-plus", "sk-1") == "openai_compatible"
    assert llm_svc._infer_provider_from_hint("", "o4-mini", "sk-1") == "openai"
    assert llm_svc._infer_provider_from_hint("", "", "sk-ant-123") == "anthropic"
    assert llm_svc._infer_provider_from_hint("", "", "AIzaSy123") == "gemini"
    assert llm_svc._is_reasoning_model("o4-mini") is True
    assert llm_svc._is_reasoning_model("o4") is True

    # 2. test_llm_connection short-circuit on 404 Model Not Exist
    client.put(
        "/api/settings/llm",
        json={
            "provider": "deepseek",
            "base_url": "https://api.deepseek.com/v1",
            "model_name": "deepseek-flash",
            "api_key": "sk-probe-shortcircuit-001",
        },
    )
    probe_calls: list[int] = []

    async def fake_404_provider(*args, **kwargs):
        probe_calls.append(1)
        raise llm_svc._NonRetryableProviderError("HTTP 404: Model Not Exist")

    monkeypatch.setattr("app.services.llm._call_provider_once", fake_404_provider)
    probe_res = client.post("/api/settings/llm/test").json()
    assert probe_res["ok"] is False
    assert len(probe_calls) == 1
    assert "Model Not Exist" in probe_res["message"]

    # 3 & 4. recommendation_id idempotency + fallback_scope surfaced in SSE & job result
    pid = client.post("/api/projects", json={"name": "幂等与回退可见性项目"}).json()["id"]
    acc = client.post(f"/api/projects/{pid}/accounts", json={"name": "测试号", "platform": "抖音"}).json()["id"]
    rec_bundle = client.post(
        f"/api/projects/{pid}/decisions/recommend",
        json={"account_id": acc, "entry_mode": "own_topic", "custom_topic": "两个 offer 真实时薪"},
    ).json()
    rec_id = (rec_bundle["primary"] or rec_bundle["experiment"])["id"]

    r1 = client.post(
        f"/api/projects/{pid}/studio/drafts/generate-async",
        json={"account_id": acc, "recommendation_id": rec_id, "platform": "抖音"},
    ).json()
    assert r1["reused"] is False
    r2 = client.post(
        f"/api/projects/{pid}/studio/drafts/generate-async",
        json={"account_id": acc, "recommendation_id": rec_id, "platform": "抖音"},
    ).json()
    assert r2["job_id"] == r1["job_id"]
    assert r2["reused"] is True

    drafts = client.get(f"/api/projects/{pid}/studio/drafts").json()
    assert len([d for d in drafts if d.get("recommendation_id") == rec_id]) == 1

    job1 = client.get(f"/api/projects/{pid}/tasks/{r1['job_id']}").json()
    assert job1["status"] == "completed"
    assert "Model Not Exist" in job1["result"].get("fallback_scope", "")
    sse1 = client.get(r1["stream_url"]).text
    assert "Model Not Exist" in sse1
    assert "event: done" in sse1

    # Failed job for a recommendation_id allows a clean retry
    rec_bundle2 = client.post(
        f"/api/projects/{pid}/decisions/recommend",
        json={"account_id": acc, "entry_mode": "own_topic", "custom_topic": "失败重试测试选题"},
    ).json()
    rec_id2 = (rec_bundle2["primary"] or rec_bundle2["experiment"])["id"]
    with app_db.session_scope() as session:
        session.add(
            JobTask(
                project_id=pid,
                idempotency_key=f"draft_gen_rec:{pid}:{rec_id2}",
                task_type="generate_draft",
                status="failed",
                error_message="simulated prior failure",
            )
        )
    r_retry = client.post(
        f"/api/projects/{pid}/studio/drafts/generate-async",
        json={"account_id": acc, "recommendation_id": rec_id2, "platform": "抖音"},
    ).json()
    assert r_retry["reused"] is False
    assert client.get(f"/api/projects/{pid}/tasks/{r_retry['job_id']}").json()["status"] == "completed"

    # 5. DB IntegrityError inside background worker rolls back & transitions to failed (never hangs in running)
    async def boom_db(*args, **kwargs):
        db_sess = kwargs["db"]
        db_sess.add(JobTask(id=r1["job_id"], project_id=pid, idempotency_key="dup_pk", task_type="x"))
        db_sess.commit()

    monkeypatch.setattr(studio_router, "generate_production_draft_smart", boom_db)
    r_err = client.post(
        f"/api/projects/{pid}/studio/drafts/generate-async",
        json={"account_id": acc, "custom_topic": "触发DB回滚异常"},
    ).json()
    job_err = client.get(f"/api/projects/{pid}/tasks/{r_err['job_id']}").json()
    assert job_err["status"] == "failed"
    sse_err = client.get(r_err["stream_url"]).text
    assert "event: error" in sse_err

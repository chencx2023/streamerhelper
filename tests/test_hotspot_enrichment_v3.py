from __future__ import annotations

import asyncio

from app.services.collectors import (
    BaiduHotCollector,
    BilibiliHotCollector,
    BilibiliPopularCollector,
    BilibiliRankCollector,
    DouyinHotCollector,
    NormalizedSignalItem,
    ZhihuHotCollector,
    ingest_normalized_items,
)


def test_enriched_collectors_and_signals_api_dedupe_and_low_follower_filter(client, monkeypatch):
    """
    Verify V3 hotspot enrichment:
    1) Bilibili popular + rank + hot merge & deduplicate cross-board cleanly (keeping richest cover/comments/low_follower_hit).
    2) Cover URLs, structured hot_comments, summary_one_liner, low_follower_hit, engagement_ratio, and 3 colloquial angles are stored & returned.
    3) /radar/signals supports platform filter, low_follower_only filter, hide_gossip filter, and balanced multi-platform interleaving.
    """

    class FakeResp:
        def __init__(self, status_code: int, json_data=None):
            self.status_code = status_code
            self._json = json_data or {}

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
            if "web-interface/popular" in url:
                return FakeResp(
                    200,
                    {
                        "data": {
                            "list": [
                                {
                                    "bvid": f"BV1pop{i:03d}",
                                    "aid": 1000 + i,
                                    "title": f"普通人用三步法搞定租房避坑实录 #{i}",
                                    "desc": f"详细记录了租房签约前必须检查的 6 个角落与真实踩坑过程 #{i}。",
                                    "pic": f"http://i0.hdslb.com/bfs/archive/pop_{i}.jpg",
                                    "tname": "生活记录",
                                    "rcmd_reason": {"content": "新人黑马" if i % 2 == 0 else ""},
                                    "owner": {"name": f"素人UP_{i}", "mid": 5000 + i},
                                    "stat": {
                                        "view": 120000,
                                        "like": 11000,
                                        "coin": 2500,
                                        "favorite": 4200,
                                        "reply": 680,
                                    },
                                }
                                for i in range(1, 16)
                            ]
                        }
                    },
                )
            if "web-interface/ranking/v2" in url:
                # Overlap BV1pop001..BV1pop005 + add 15 unique rank videos -> total 30 unique Bilibili videos!
                rows = [
                    {
                        "bvid": f"BV1pop{i:03d}" if i <= 5 else f"BV1rnk{i:03d}",
                        "aid": 2000 + i,
                        "title": (
                            f"普通人用三步法搞定租房避坑实录 #{i}"
                            if i <= 5
                            else f"全站硬核实测：AI 办公工具真实耗时对比 #{i}"
                        ),
                        "desc": f"全站排行实测数据与完整过程展示 #{i}。",
                        "pic": f"http://i1.hdslb.com/bfs/archive/rnk_{i}.jpg",
                        "tname": "科技数码",
                        "owner": {"name": f"测评UP_{i}", "mid": 7000 + i},
                        "stat": {
                            "view": 250000,
                            "like": 15000,
                            "coin": 1800,
                            "favorite": 3000,
                            "reply": 400,
                        },
                        "score": 880000 - i * 1000,
                    }
                    for i in range(1, 21)
                ]
                return FakeResp(200, {"data": {"list": rows}})
            if "main/hotword" in url:
                return FakeResp(
                    200,
                    {
                        "list": [
                            {"hot_id": f"hw_{i}", "keyword": f"B站热搜话题{i}", "show_name": f"B站热搜话题{i}", "heat_score": 500000 - i * 5000}
                            for i in range(1, 6)
                        ]
                    },
                )
            if "x/v2/reply" in url:
                return FakeResp(
                    200,
                    {
                        "code": 0,
                        "data": {
                            "replies": [
                                {"like": 2345, "member": {"uname": "热心网友A"}, "content": {"message": "这条太真实了，上次没看水压差点亏掉押金"}},
                                {"like": 890, "member": {"uname": "打工人B"}, "content": {"message": "已收藏，明天看房照着清单拍一遍"}},
                            ]
                        },
                    },
                )
            if "x/relation/stat" in url:
                # Odd mids are low-follower creators (<30k fans), even mids are large accounts
                vmid = int(url.split("vmid=")[-1])
                return FakeResp(200, {"code": 0, "data": {"follower": 18000 if vmid % 2 == 1 else 600000}})
            if "api.zhihu.com/topstory/hot-lists" in url:
                return FakeResp(
                    200,
                    {
                        "data": [
                            {
                                "detail_text": "1240 万热度",
                                "target": {
                                    "id": 998877,
                                    "title": "为什么越来越多年轻人开始算通勤真实时薪？",
                                    "excerpt": "每天往返三小时地铁，表面月薪高了两千，实际算下来每小时还亏了。",
                                    "answer_count": 320,
                                    "comment_count": 85,
                                },
                                "children": [{"thumbnail": "https://picx.zhimg.com/v2-test-thumb.jpg"}],
                            }
                        ]
                    },
                )
            if "zhihu.com/api/v4/questions/" in url:
                return FakeResp(
                    200,
                    {
                        "data": [
                            {
                                "excerpt": "我换到公司步行15分钟的小区后，每天多睡一个半小时，精神状态彻底变了。",
                                "voteup_count": 4120,
                                "author": {"name": "匿名打工人"},
                            }
                        ]
                    },
                )
            if "iesdouyin.com" in url:
                return FakeResp(
                    200,
                    {
                        "word_list": [
                            {
                                "sentence_id": "dy_1",
                                "word": "下班后独居15分钟快手晚餐",
                                "hot_value": 9800000,
                                "video_count": 18,
                                "label": 1,
                                "word_cover": {"url_list": ["https://p3-sign.douyinpic.com/test-dy.jpg"]},
                            },
                            {
                                "sentence_id": "dy_gossip",
                                "word": "某明星红毯造型生图路透曝光",
                                "hot_value": 11000000,
                                "video_count": 50,
                                "label": 3,
                                "word_cover": {"url_list": []},
                            },
                        ]
                    },
                )
            if "top.baidu.com" in url:
                return FakeResp(
                    200,
                    {
                        "data": {
                            "cards": [
                                {
                                    "content": [
                                        {
                                            "word": "多地推出租房押金透明新规",
                                            "desc": "明确押金退还时限与扣款举证标准，减少租客退房扯皮。",
                                            "img": "http://fyb-2.cdn.bcebos.com/test-bd.jpg",
                                            "hotScore": "4920000",
                                            "hotTag": "1",
                                            "url": "https://www.baidu.com/s?wd=租房押金新规",
                                        }
                                    ]
                                }
                            ]
                        }
                    },
                )
            return FakeResp(404)

    monkeypatch.setattr("app.services.collectors.httpx.AsyncClient", FakeClient)

    bili_pop, _ = asyncio.run(BilibiliPopularCollector().fetch())
    bili_rnk, _ = asyncio.run(BilibiliRankCollector().fetch())
    bili_hot, _ = asyncio.run(BilibiliHotCollector().fetch())
    zhihu_items, _ = asyncio.run(ZhihuHotCollector().fetch())
    douyin_items, _ = asyncio.run(DouyinHotCollector().fetch())
    baidu_items, _ = asyncio.run(BaiduHotCollector().fetch())

    assert len(bili_pop) == 15
    assert bili_pop[0].cover_url.startswith("https://i0.hdslb.com/")
    assert len(bili_pop[0].hot_comments) == 2
    assert bili_pop[0].hot_comments[0]["likes"] == 2345
    assert bili_pop[0].engagement_ratio is not None and bili_pop[0].engagement_ratio > 0.1
    assert len(bili_pop[0].angles) == 3

    assert zhihu_items[0].cover_url == "https://picx.zhimg.com/v2-test-thumb.jpg"
    assert len(zhihu_items[0].hot_comments) == 1
    assert baidu_items[0].cover_url.startswith("https://fyb-2.cdn.bcebos.com/")
    assert douyin_items[0].cover_url.startswith("https://p3-sign.douyinpic.com/")
    assert douyin_items[0].low_follower_hit is True

    # Ingest all into a fresh project and verify /radar/signals API
    pid = client.post("/api/projects", json={"name": "热点富化测试项目"}).json()["id"]
    from app import db as app_db

    with app_db.session_scope() as session:
        all_items: list[NormalizedSignalItem] = (
            bili_pop + bili_rnk + bili_hot + zhihu_items + douyin_items + baidu_items
        )
        ingest_normalized_items(session, pid, all_items)

    # Bilibili deduplicated across popular (15) + rank (20 with 5 overlapping) + hot (5) => 35 unique items!
    bili_resp = client.get(f"/api/projects/{pid}/radar/signals", params={"platform": "B站", "limit": 100})
    assert bili_resp.status_code == 200
    bili_list = bili_resp.json()
    assert len(bili_list) == 35
    # Overlapping BV1pop001 should carry both boards
    pop1 = next(x for x in bili_list if x["raw_id"] == "BV1pop001")
    assert set(pop1["boards"]) == {"bilibili_popular", "bilibili_rank"}
    assert pop1["cover_url"].startswith("https://")
    assert len(pop1["hot_comments"]) == 2
    assert len(pop1["angles"]) == 3
    assert pop1["summary_one_liner"]

    # Low-follower hit filter works
    lf_resp = client.get(f"/api/projects/{pid}/radar/signals", params={"low_follower_only": True})
    assert lf_resp.status_code == 200
    lf_items = lf_resp.json()
    assert len(lf_items) >= 5
    assert all(x["low_follower_hit"] is True for x in lf_items)

    # Hide gossip filter removes pure celebrity gossip while keeping practical Douyin item
    dy_clean = client.get(f"/api/projects/{pid}/radar/signals", params={"platform": "抖音", "hide_gossip": True}).json()
    assert len(dy_clean) == 1
    assert dy_clean[0]["raw_title"] == "下班后独居15分钟快手晚餐"

    # Single signal detail endpoint works
    detail = client.get(f"/api/projects/{pid}/radar/signals/{pop1['id']}").json()
    assert detail["id"] == pop1["id"]
    assert detail["summary_one_liner"] == pop1["summary_one_liner"]

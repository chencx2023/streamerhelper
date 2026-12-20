from __future__ import annotations

import asyncio
import hashlib
import json
import time
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any

import feedparser
import httpx
from bs4 import BeautifulSoup
from sqlalchemy.orm import Session

from app.config import settings
from app.models import (
    EventCluster,
    FetchLog,
    ObservationSnapshot,
    RawSignalRecord,
    SourceConfig,
    utcnow,
)
from app.services.search import tfidf_cosine_similarity, upsert_search_doc
from app.services.security import safe_fetch_public_text


DEFAULT_SOURCES: list[dict[str, Any]] = [
    {
        "id": "bilibili_hot",
        "display_name": "B站热搜榜",
        "platform": "B站",
        "board_type": "热搜",
        "adapter_type": "bilibili_hot",
        "capabilities": ["hot_board", "rank_snapshot"],
        "license_note": "参考 NewsNow / DailyHotApi 公开字段映射，仅用于本地研究与选题参考",
        "auth_conditions": "公开只读接口，限速与缓存退避",
        "available_fields": ["raw_id", "raw_title", "rank", "board_length", "metric_value(hot_score)"],
    },
    {
        "id": "bilibili_popular",
        "display_name": "B站热门视频",
        "platform": "B站",
        "board_type": "热门视频",
        "adapter_type": "bilibili_popular",
        "capabilities": ["video_board", "author_metric"],
        "license_note": "独立于B站热搜入库，保留 BV 号、作者与播放口径",
        "auth_conditions": "公开只读接口，限速与缓存退避",
        "available_fields": ["raw_id(bvid)", "raw_title", "author_id", "canonical_url", "metric_value(view)"],
    },
    {
        "id": "bilibili_rank",
        "display_name": "B站全站排行",
        "platform": "B站",
        "board_type": "全站排行",
        "adapter_type": "bilibili_rank",
        "capabilities": ["rank_board", "author_metric"],
        "license_note": "独立于热搜和热门视频登记，保留排行名次与综合分语义",
        "auth_conditions": "公开只读接口，限速与缓存退避",
        "available_fields": ["raw_id(bvid)", "raw_title", "rank", "author_id", "metric_value(score)"],
    },
    {
        "id": "weibo_hot",
        "display_name": "微博热搜榜",
        "platform": "微博",
        "board_type": "热搜",
        "adapter_type": "weibo_hot",
        "capabilities": ["hot_board", "rank_snapshot"],
        "license_note": "保留微博 raw_hot 原始语义与空值，不跨平台换算",
        "auth_conditions": "公开只读接口，禁止绕过登录与风控",
        "available_fields": ["raw_id", "raw_title", "rank", "board_length", "metric_value(raw_hot)"],
    },
    {
        "id": "zhihu_hot",
        "display_name": "知乎热榜（公开接口）",
        "platform": "知乎",
        "board_type": "热榜",
        "adapter_type": "zhihu_hot",
        "capabilities": ["qa_board", "rank_snapshot", "excerpt_enrichment"],
        "license_note": "优先调用公开无鉴权知乎热榜接口，遇站点风控自动回退至公开澎湃热榜",
        "auth_conditions": "公开只读接口，限速退避且绝不绕过登录墙",
        "available_fields": ["raw_id", "raw_title", "raw_excerpt", "rank", "metric_raw_text(detail_text)"],
    },
    {
        "id": "douyin_hot",
        "display_name": "抖音热点榜",
        "platform": "抖音",
        "board_type": "热点榜",
        "adapter_type": "douyin_hot",
        "capabilities": ["hot_board", "rank_snapshot"],
        "license_note": "保留抖音 hot_value 原始语义与空值",
        "auth_conditions": "公开只读接口，限速与缓存退避",
        "available_fields": ["raw_id", "raw_title", "rank", "board_length", "metric_value(hot_value)"],
    },
    {
        "id": "baidu_hot",
        "display_name": "百度热搜榜",
        "platform": "百度",
        "board_type": "实时热搜",
        "adapter_type": "baidu_hot",
        "capabilities": ["hot_board", "rank_snapshot"],
        "license_note": "公开热搜页面/接口解析，保留 hotScore 原始值",
        "auth_conditions": "公开只读，限速访问",
        "available_fields": ["raw_id", "raw_title", "raw_excerpt", "rank", "metric_value(hot_score)"],
    },
    {
        "id": "douban_discussion",
        "display_name": "豆瓣讨论小组",
        "platform": "豆瓣",
        "board_type": "讨论小组",
        "adapter_type": "douban_discussion",
        "capabilities": ["discussion_feed", "manual_fallback"],
        "license_note": "仅采集公开讨论小组或用户授权导入，绝不用豆瓣电影榜替代讨论小组",
        "auth_conditions": "尊重站点访问限制；若返回 403/风控自动提示手动导入或 RSS",
        "available_fields": ["raw_id", "raw_title", "raw_excerpt", "canonical_url"],
    },
    {
        "id": "xiaohongshu_manual",
        "display_name": "小红书（作者授权/手动导入）",
        "platform": "小红书",
        "board_type": "授权导入",
        "adapter_type": "manual_import",
        "capabilities": ["csv_import", "manual_paste"],
        "license_note": "优先支持作者自有后台导出与手动授权材料，禁止绕过登录抓取",
        "auth_conditions": "用户自有授权数据",
        "available_fields": ["raw_title", "raw_excerpt", "views", "saves", "comments"],
    },
    {
        "id": "rss",
        "display_name": "RSS / Atom 订阅源",
        "platform": "RSS",
        "board_type": "公开订阅",
        "adapter_type": "rss",
        "capabilities": ["rss_feed"],
        "license_note": "公开 RSS/Atom 协议，带 SSRF 目标校验",
        "auth_conditions": "公开只读",
        "available_fields": ["raw_id", "raw_title", "raw_excerpt", "canonical_url", "published_at"],
    },
]


# 进程内按域名限速时间戳
_DOMAIN_LAST_REQUEST: dict[str, float] = {}


def ensure_default_sources(db: Session) -> list[SourceConfig]:
    existing = {s.id: s for s in db.query(SourceConfig).all()}
    created = False
    for spec in DEFAULT_SOURCES:
        if spec["id"] not in existing:
            sc = SourceConfig(
                id=spec["id"],
                display_name=spec["display_name"],
                platform=spec["platform"],
                board_type=spec["board_type"],
                adapter_type=spec["adapter_type"],
                capabilities_json=json.dumps(spec["capabilities"], ensure_ascii=False),
                license_note=spec["license_note"],
                auth_conditions=spec["auth_conditions"],
                available_fields_json=json.dumps(spec["available_fields"], ensure_ascii=False),
            )
            db.add(sc)
            created = True
    if created:
        db.commit()
    return db.query(SourceConfig).order_by(SourceConfig.id).all()


def compute_relative_position(rank: int | None, board_length: int | None) -> float | None:
    """
    (board_length - rank) / (board_length - 1) when board_length >= 2 and rank is valid,
    else None (未知). Never fills unknown with 0.
    """
    if rank is None or board_length is None or board_length < 2 or rank < 1:
        return None
    val = (board_length - rank) / (board_length - 1)
    return round(max(0.0, min(1.0, val)), 4)


def _as_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def compute_trend_from_snapshots(snapshots: list[ObservationSnapshot]) -> dict[str, Any]:
    """
    Compare snapshots strictly within the same (platform, source_board, metric_name).
    - fetch_failed snapshots are NEVER treated as cooling/dropping.
    - off_board snapshots are distinguished explicitly from fetch_failed.
    - 1 valid snapshot -> unknown
    - 2 valid snapshots -> delta & velocity (per hour)
    - >=3 valid snapshots -> acceleration
    """
    ordered = sorted(snapshots, key=lambda x: _as_utc(x.observed_at))
    valid = [s for s in ordered if s.state == "on_board" and s.rank is not None]
    failed = [s for s in ordered if s.state == "fetch_failed"]
    latest_state = ordered[-1].state if ordered else None

    if not valid:
        if failed:
            return {
                "trend_status": "fetch_failed",
                "lifecycle": "unknown",
                "valid_snapshots": 0,
                "delta_rank": None,
                "velocity_per_hour": None,
                "acceleration": None,
                "last_fetch_failed": True,
                "note": "最近采集失败，不代表热度下降，请检查数据源状态或改用导入",
            }
        return {
            "trend_status": "unknown",
            "lifecycle": "unknown",
            "valid_snapshots": 0,
            "delta_rank": None,
            "velocity_per_hour": None,
            "acceleration": None,
            "last_fetch_failed": False,
            "note": "尚无有效榜单快照，趋势未知",
        }

    # Ensure same (platform, source_board, metric_name)
    base_key = (valid[0].platform, valid[0].source_board, valid[0].metric_name)
    comparable = sorted(
        [s for s in valid if (s.platform, s.source_board, s.metric_name) == base_key],
        key=lambda x: _as_utc(x.observed_at),
    )
    n = len(comparable)
    last_failed = latest_state == "fetch_failed"

    if latest_state == "off_board":
        return {
            "trend_status": "off_board",
            "lifecycle": "falling",
            "valid_snapshots": n,
            "delta_rank": None,
            "velocity_per_hour": None,
            "acceleration": None,
            "last_fetch_failed": False,
            "note": f"该源最新一轮采集成功但条目已出榜（区别于采集失败；历史有效快照 {n} 次）",
        }

    if n < 2:
        return {
            "trend_status": "unknown",
            "lifecycle": "new" if comparable[0].rank is not None else "unknown",
            "valid_snapshots": n,
            "delta_rank": None,
            "velocity_per_hour": None,
            "acceleration": None,
            "last_fetch_failed": last_failed,
            "note": "仅有 1 次有效观测，无法判断变化方向（需要至少 2 次独立快照）"
            + ("；最近一次刷新失败，不代表热度下降" if last_failed else ""),
        }

    s_prev, s_curr = comparable[-2], comparable[-1]
    # rank smaller is higher on board -> positive delta_rank means rising
    delta_rank = (s_prev.rank or 0) - (s_curr.rank or 0)
    dt_hours = max((_as_utc(s_curr.observed_at) - _as_utc(s_prev.observed_at)).total_seconds() / 3600.0, 1.0 / 60.0)
    vel = round(delta_rank / dt_hours, 3)

    accel: float | None = None
    if n >= 3:
        s_old = comparable[-3]
        dt_prev = max((_as_utc(s_prev.observed_at) - _as_utc(s_old.observed_at)).total_seconds() / 3600.0, 1.0 / 60.0)
        vel_prev = ((s_old.rank or 0) - (s_prev.rank or 0)) / dt_prev
        accel = round(vel - vel_prev, 3)

    if accel is not None and vel > 0.5 and accel > 0.2:
        status = "accelerating"
        lifecycle = "rising"
    elif delta_rank > 0:
        status = "rising"
        lifecycle = "rising"
    elif delta_rank < 0:
        status = "cooling"
        lifecycle = "falling"
    else:
        status = "steady"
        lifecycle = "flat"

    return {
        "trend_status": status,
        "lifecycle": lifecycle,
        "valid_snapshots": n,
        "delta_rank": delta_rank,
        "velocity_per_hour": vel,
        "acceleration": accel,
        "last_fetch_failed": last_failed,
        "note": f"基于 {n} 次同源同榜有效快照计算（仅反映榜内名次变化）"
        + ("；注意最近一轮采集失败，不记作热度下降" if last_failed else ""),
    }


@dataclass
class NormalizedSignalItem:
    platform: str
    source_board: str
    aggregator_channel: str
    raw_id: str
    raw_title: str
    raw_excerpt: str = ""
    canonical_url: str = ""
    author_id: str = ""
    published_at: datetime | None = None
    upstream_updated_at: datetime | None = None
    board_length: int | None = None
    rank: int | None = None
    metric_name: str = ""
    metric_unit: str = ""
    metric_value: float | None = None
    metric_raw_text: str = ""
    sample_source: str = "public_board"
    license_scope: str = "public_reference"
    is_example: bool = False
    extra: dict[str, Any] = field(default_factory=dict)


def _safe_float(val: Any) -> float | None:
    if val is None or val == "":
        return None
    if isinstance(val, (int, float)):
        return float(val)
    s = str(val).strip().replace(",", "")
    try:
        if s.endswith("万"):
            return float(s[:-1]) * 10000.0
        return float(s)
    except ValueError:
        return None


def _hash_item(platform: str, board: str, raw_id: str, title: str, rank: int | None, upstream_ts: datetime | None) -> str:
    ts_part = upstream_ts.isoformat() if upstream_ts else "no_ts"
    key = f"{platform}|{board}|{raw_id}|{title.strip()}|{rank}|{ts_part}"
    return hashlib.sha256(key.encode("utf-8")).hexdigest()[:32]


async def _rate_limit_wait(domain: str, min_interval: float) -> None:
    now = time.monotonic()
    last = _DOMAIN_LAST_REQUEST.get(domain, 0.0)
    delta = now - last
    if delta < min_interval:
        await asyncio.sleep(min(min_interval - delta, 0.5))
    _DOMAIN_LAST_REQUEST[domain] = time.monotonic()


class BaseCollector:
    source_id: str = ""
    domain: str = ""

    async def fetch(self, timeout: float = 10.0) -> tuple[list[NormalizedSignalItem], datetime | None]:
        raise NotImplementedError


class BilibiliHotCollector(BaseCollector):
    source_id = "bilibili_hot"
    domain = "s.search.bilibili.com"

    async def fetch(self, timeout: float = 10.0) -> tuple[list[NormalizedSignalItem], datetime | None]:
        await _rate_limit_wait(self.domain, 1.0)
        url = "https://s.search.bilibili.com/main/hotword?limit=30"
        headers = {"User-Agent": "Mozilla/5.0 KernelStudio/2.0", "Referer": "https://www.bilibili.com"}
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.get(url, headers=headers)
            resp.raise_for_status()
            data = resp.json()
        raw_list = data.get("list") or []
        now = utcnow()
        board_len = len(raw_list)
        items: list[NormalizedSignalItem] = []
        for idx, row in enumerate(raw_list, start=1):
            kw = str(row.get("keyword") or row.get("show_name") or "").strip()
            if not kw:
                continue
            items.append(
                NormalizedSignalItem(
                    platform="B站",
                    source_board="bilibili_hot",
                    aggregator_channel="bilibili_direct",
                    raw_id=str(row.get("hot_id") or kw),
                    raw_title=str(row.get("show_name") or kw),
                    raw_excerpt=str(row.get("word_type") or ""),
                    canonical_url=f"https://search.bilibili.com/all?keyword={kw}",
                    upstream_updated_at=now,
                    board_length=board_len,
                    rank=idx,
                    metric_name="hot_score",
                    metric_unit="score",
                    metric_value=_safe_float(row.get("heat_score")),
                )
            )
        return items, now


async def _enrich_bilibili_hot_comments(
    client: httpx.AsyncClient,
    items: list[NormalizedSignalItem],
    headers: dict[str, str],
    top_n: int = 10,
    comments_per_video: int = 5,
    timeout: float = 4.5,
) -> None:
    """Lightweight top-5 liked comments enrichment for top-10 Bilibili video candidates."""
    sem = asyncio.Semaphore(4)

    async def _fetch_one(it: NormalizedSignalItem) -> None:
        aid = it.extra.get("aid")
        if not aid:
            return
        async with sem:
            try:
                resp = await client.get(
                    f"https://api.bilibili.com/x/v2/reply?type=1&oid={aid}&sort=2&ps={comments_per_video}",
                    headers=headers,
                    timeout=min(timeout, 4.5),
                )
                if resp.status_code != 200:
                    return
                payload = resp.json()
                if payload.get("code") != 0:
                    return
                replies = (payload.get("data") or {}).get("replies") or []
                snippets: list[str] = []
                for rep in replies[:comments_per_video]:
                    msg = " ".join(str((rep.get("content") or {}).get("message") or "").split())
                    if not msg:
                        continue
                    likes = rep.get("like") or 0
                    snippets.append(f"(赞{likes}) {msg[:85]}")
                if snippets:
                    prefix = f"{it.raw_excerpt.strip()} " if it.raw_excerpt.strip() else ""
                    it.raw_excerpt = f"{prefix}[高赞热评] " + " | ".join(snippets)
                    it.raw_excerpt = it.raw_excerpt[:1200]
                    it.extra["has_comments"] = True
            except Exception:
                return

    await asyncio.gather(*[_fetch_one(it) for it in items[:top_n]])


class BilibiliPopularCollector(BaseCollector):
    source_id = "bilibili_popular"
    domain = "api.bilibili.com"

    async def fetch(self, timeout: float = 10.0) -> tuple[list[NormalizedSignalItem], datetime | None]:
        await _rate_limit_wait(self.domain, 1.0)
        url = "https://api.bilibili.com/x/web-interface/popular?ps=25&pn=1"
        headers = {"User-Agent": "Mozilla/5.0 KernelStudio/2.0", "Referer": "https://www.bilibili.com"}
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.get(url, headers=headers)
            resp.raise_for_status()
            data = resp.json()
            raw_list = (data.get("data") or {}).get("list") or []
            now = utcnow()
            board_len = len(raw_list)
            items: list[NormalizedSignalItem] = []
            for idx, row in enumerate(raw_list, start=1):
                bvid = str(row.get("bvid") or row.get("aid") or idx)
                stat = row.get("stat") or {}
                pub = row.get("pubdate")
                pub_dt = datetime.fromtimestamp(pub, tz=timezone.utc) if isinstance(pub, (int, float)) else None
                items.append(
                    NormalizedSignalItem(
                        platform="B站",
                        source_board="bilibili_popular",
                        aggregator_channel="bilibili_direct",
                        raw_id=bvid,
                        raw_title=str(row.get("title") or "").strip(),
                        raw_excerpt=str(row.get("desc") or "")[:240],
                        canonical_url=f"https://www.bilibili.com/video/{bvid}",
                        author_id=str((row.get("owner") or {}).get("name") or ""),
                        published_at=pub_dt,
                        upstream_updated_at=now,
                        board_length=board_len,
                        rank=idx,
                        metric_name="view",
                        metric_unit="播放",
                        metric_value=_safe_float(stat.get("view")),
                        extra={"aid": row.get("aid")},
                    )
                )
            await _enrich_bilibili_hot_comments(client, items, headers, top_n=10, comments_per_video=5, timeout=timeout)
        return items, now


class BilibiliRankCollector(BaseCollector):
    source_id = "bilibili_rank"
    domain = "api.bilibili.com"

    async def fetch(self, timeout: float = 10.0) -> tuple[list[NormalizedSignalItem], datetime | None]:
        await _rate_limit_wait(self.domain, 1.0)
        url = "https://api.bilibili.com/x/web-interface/ranking/v2?rid=0&type=all"
        headers = {"User-Agent": "Mozilla/5.0 KernelStudio/2.0", "Referer": "https://www.bilibili.com"}
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.get(url, headers=headers)
            resp.raise_for_status()
            data = resp.json()
            raw_list = (data.get("data") or {}).get("list") or []
            now = utcnow()
            board_len = len(raw_list)
            items: list[NormalizedSignalItem] = []
            for idx, row in enumerate(raw_list[:30], start=1):
                bvid = str(row.get("bvid") or idx)
                stat = row.get("stat") or {}
                items.append(
                    NormalizedSignalItem(
                        platform="B站",
                        source_board="bilibili_rank",
                        aggregator_channel="bilibili_direct",
                        raw_id=bvid,
                        raw_title=str(row.get("title") or "").strip(),
                        raw_excerpt=str(row.get("desc") or "")[:240],
                        canonical_url=f"https://www.bilibili.com/video/{bvid}",
                        author_id=str((row.get("owner") or {}).get("name") or ""),
                        upstream_updated_at=now,
                        board_length=board_len,
                        rank=idx,
                        metric_name="score",
                        metric_unit="综合分",
                        metric_value=_safe_float(row.get("score") or stat.get("view")),
                        extra={"aid": row.get("aid")},
                    )
                )
            await _enrich_bilibili_hot_comments(client, items, headers, top_n=10, comments_per_video=5, timeout=timeout)
        return items, now


class WeiboHotCollector(BaseCollector):
    source_id = "weibo_hot"
    domain = "weibo.com"

    async def fetch(self, timeout: float = 10.0) -> tuple[list[NormalizedSignalItem], datetime | None]:
        await _rate_limit_wait(self.domain, 1.5)
        url = "https://weibo.com/ajax/side/hotSearch"
        headers = {
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
            "Referer": "https://weibo.com/",
        }
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.get(url, headers=headers)
            resp.raise_for_status()
            data = resp.json()
        raw_list = (data.get("data") or {}).get("realtime") or []
        now = utcnow()
        board_len = len(raw_list)
        items: list[NormalizedSignalItem] = []
        for idx, row in enumerate(raw_list[:35], start=1):
            word = str(row.get("word") or row.get("note") or "").strip()
            if not word:
                continue
            items.append(
                NormalizedSignalItem(
                    platform="微博",
                    source_board="weibo_hot",
                    aggregator_channel="weibo_direct",
                    raw_id=word,
                    raw_title=word,
                    raw_excerpt=str(row.get("category") or row.get("label_name") or ""),
                    canonical_url=f"https://s.weibo.com/weibo?q=%23{word}%23",
                    upstream_updated_at=now,
                    board_length=board_len,
                    rank=idx,
                    metric_name="raw_hot",
                    metric_unit="raw_hot",
                    metric_value=_safe_float(row.get("raw_hot") if "raw_hot" in row else row.get("num")),
                )
            )
        return items, now


class ZhihuHotCollector(BaseCollector):
    source_id = "zhihu_hot"
    domain = "api.zhihu.com"

    async def fetch(self, timeout: float = 10.0) -> tuple[list[NormalizedSignalItem], datetime | None]:
        await _rate_limit_wait(self.domain, 1.5)
        headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"}
        now = utcnow()
        async with httpx.AsyncClient(timeout=timeout) as client:
            # Primary: public no-auth api.zhihu.com hot-lists endpoint (fixes 401 on www.zhihu.com/api/v3)
            try:
                resp = await client.get("https://api.zhihu.com/topstory/hot-lists/total?limit=30", headers=headers)
                if resp.status_code == 200:
                    data = resp.json()
                    raw_list = data.get("data") or []
                    if raw_list:
                        board_len = len(raw_list)
                        items: list[NormalizedSignalItem] = []
                        for idx, row in enumerate(raw_list, start=1):
                            target = row.get("target") or {}
                            title = str(target.get("title") or "").strip()
                            if not title:
                                continue
                            qid = str(target.get("id") or idx)
                            detail_text = str(row.get("detail_text") or "")
                            hot_num = _safe_float(detail_text.replace("热度", "").strip())
                            excerpt = str(target.get("excerpt") or "").strip()
                            answer_cnt = target.get("answer_count")
                            if excerpt and answer_cnt:
                                excerpt = f"[问题描述] {excerpt[:360]}（已有 {answer_cnt} 条公开回答）"
                            items.append(
                                NormalizedSignalItem(
                                    platform="知乎",
                                    source_board="zhihu_hot",
                                    aggregator_channel="zhihu_public_api",
                                    raw_id=qid,
                                    raw_title=title,
                                    raw_excerpt=excerpt[:500],
                                    canonical_url=f"https://www.zhihu.com/question/{qid}",
                                    upstream_updated_at=now,
                                    board_length=board_len,
                                    rank=idx,
                                    metric_name="detail_text",
                                    metric_unit="热度",
                                    metric_value=hot_num,
                                    metric_raw_text=detail_text,
                                )
                            )
                        if items:
                            return items, now
            except Exception:
                pass

            # Secondary stable public Chinese news/discussion fallback (ThePaper rightSidebar hotNews)
            fb_resp = await client.get("https://cache.thepaper.cn/contentapi/wwwIndex/rightSidebar", headers=headers)
            fb_resp.raise_for_status()
            fb_data = fb_resp.json()
            hot_news = (fb_data.get("data") or {}).get("hotNews") or []
            board_len = len(hot_news)
            items = []
            for idx, row in enumerate(hot_news[:30], start=1):
                title = str(row.get("name") or "").strip()
                if not title:
                    continue
                cid = str(row.get("contId") or idx)
                items.append(
                    NormalizedSignalItem(
                        platform="澎湃热榜",
                        source_board="zhihu_hot",
                        aggregator_channel="thepaper_public_fallback",
                        raw_id=f"thepaper_{cid}",
                        raw_title=title,
                        raw_excerpt=str(row.get("nodeInfo", {}).get("name") or "")[:240],
                        canonical_url=f"https://www.thepaper.cn/newsDetail_forward_{cid}",
                        upstream_updated_at=now,
                        board_length=board_len,
                        rank=idx,
                        metric_name="hot_rank",
                        metric_unit="位次",
                        metric_value=float(max(1, board_len - idx + 1)),
                    )
                )
            return items, now


class DouyinHotCollector(BaseCollector):
    source_id = "douyin_hot"
    domain = "www.iesdouyin.com"

    async def fetch(self, timeout: float = 10.0) -> tuple[list[NormalizedSignalItem], datetime | None]:
        await _rate_limit_wait(self.domain, 1.5)
        url = "https://www.iesdouyin.com/web/api/v2/hotsearch/billboard/word/"
        headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"}
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.get(url, headers=headers)
            resp.raise_for_status()
            data = resp.json()
        raw_list = data.get("word_list") or []
        now = utcnow()
        board_len = len(raw_list)
        items: list[NormalizedSignalItem] = []
        for idx, row in enumerate(raw_list[:35], start=1):
            word = str(row.get("word") or "").strip()
            if not word:
                continue
            items.append(
                NormalizedSignalItem(
                    platform="抖音",
                    source_board="douyin_hot",
                    aggregator_channel="douyin_direct",
                    raw_id=str(row.get("sentence_id") or word),
                    raw_title=word,
                    canonical_url=f"https://www.douyin.com/search/{word}",
                    upstream_updated_at=now,
                    board_length=board_len,
                    rank=idx,
                    metric_name="hot_value",
                    metric_unit="hot_value",
                    metric_value=_safe_float(row.get("hot_value")),
                )
            )
        return items, now


class BaiduHotCollector(BaseCollector):
    source_id = "baidu_hot"
    domain = "top.baidu.com"

    async def fetch(self, timeout: float = 10.0) -> tuple[list[NormalizedSignalItem], datetime | None]:
        await _rate_limit_wait(self.domain, 1.5)
        url = "https://top.baidu.com/api/board?platform=wise&tab=realtime"
        headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"}
        async with httpx.AsyncClient(timeout=timeout) as client:
            resp = await client.get(url, headers=headers)
            resp.raise_for_status()
            data = resp.json()
        cards = (data.get("data") or {}).get("cards") or []
        raw_list = []
        if cards:
            content = cards[0].get("content") or []
            if content and isinstance(content[0], dict) and "content" in content[0]:
                raw_list = content[0].get("content") or []
            else:
                raw_list = content
        now = utcnow()
        board_len = len(raw_list)
        items: list[NormalizedSignalItem] = []
        for idx, row in enumerate(raw_list[:35], start=1):
            word = str(row.get("word") or row.get("query") or "").strip()
            if not word:
                continue
            items.append(
                NormalizedSignalItem(
                    platform="百度",
                    source_board="baidu_hot",
                    aggregator_channel="baidu_direct",
                    raw_id=word,
                    raw_title=word,
                    raw_excerpt=str(row.get("desc") or "")[:200],
                    canonical_url=str(row.get("url") or f"https://www.baidu.com/s?wd={word}"),
                    upstream_updated_at=now,
                    board_length=board_len,
                    rank=idx,
                    metric_name="hot_score",
                    metric_unit="hotScore",
                    metric_value=_safe_float(row.get("hotScore")),
                )
            )
        return items, now


async def _enrich_douban_post_excerpts(
    client: httpx.AsyncClient,
    items: list[NormalizedSignalItem],
    headers: dict[str, str],
    top_n: int = 10,
    timeout: float = 4.5,
) -> None:
    """When Douban group topics are publicly accessible, extract OP first-floor summary & top replies."""
    sem = asyncio.Semaphore(3)

    async def _fetch_one(it: NormalizedSignalItem) -> None:
        href = (it.canonical_url or "").strip()
        if not href.startswith("https://www.douban.com/group/topic/"):
            return
        async with sem:
            try:
                resp = await client.get(href, headers=headers, timeout=min(timeout, 4.5))
                if resp.status_code != 200:
                    return
                soup = BeautifulSoup(resp.text, "html.parser")
                op_el = soup.select_one(".topic-richtext") or soup.select_one(".topic-content")
                op_text = " ".join(op_el.get_text(" ", strip=True).split())[:380] if op_el else ""
                reply_els = soup.select(".reply-doc p.reply-content") or soup.select(".reply-doc p")
                top_replies = []
                for rel in reply_els[:3]:
                    rt = " ".join(rel.get_text(" ", strip=True).split())
                    if rt and len(rt) >= 4:
                        top_replies.append(rt[:90])
                parts = []
                if op_text:
                    parts.append(f"[首楼摘要] {op_text}")
                if top_replies:
                    parts.append("[高赞热评] " + " | ".join(top_replies))
                    it.extra["has_comments"] = True
                if parts:
                    it.raw_excerpt = " ".join(parts)[:1200]
            except Exception:
                return

    await asyncio.gather(*[_fetch_one(it) for it in items[:top_n]])


class DoubanDiscussionCollector(BaseCollector):
    """
    豆瓣讨论小组适配器：仅读取公开小组讨论页，绝不以豆瓣电影替代讨论小组。
    若遇到站点 403/访问限制，明确返回失败原因并建议用户手动导入授权讨论文本。
    """

    source_id = "douban_discussion"
    domain = "www.douban.com"

    async def fetch(self, timeout: float = 10.0) -> tuple[list[NormalizedSignalItem], datetime | None]:
        await _rate_limit_wait(self.domain, 2.0)
        url = "https://www.douban.com/group/explore"
        headers = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36"}
        async with httpx.AsyncClient(timeout=timeout, follow_redirects=False) as client:
            resp = await client.get(url, headers=headers)
            if resp.status_code in (403, 418, 302):
                raise RuntimeError("豆瓣讨论小组触发访问限制，遵循合规原则不绕过验证；请使用手动粘贴或授权导入（严禁用豆瓣电影榜替代）")
            resp.raise_for_status()
            soup = BeautifulSoup(resp.text, "html.parser")
            now = utcnow()
            items: list[NormalizedSignalItem] = []
            links = soup.select(".channel-item h3 a")[:25]
            board_len = len(links)
            for idx, a in enumerate(links, start=1):
                title = a.get_text(strip=True)
                href = a.get("href") or ""
                if not title:
                    continue
                items.append(
                    NormalizedSignalItem(
                        platform="豆瓣",
                        source_board="douban_discussion",
                        aggregator_channel="douban_group_direct",
                        raw_id=href or title,
                        raw_title=title,
                        canonical_url=href,
                        upstream_updated_at=now,
                        board_length=board_len,
                        rank=idx,
                        metric_name="discussion_rank",
                        metric_unit="位置",
                        metric_value=None,
                    )
                )
            await _enrich_douban_post_excerpts(client, items, headers, top_n=10, timeout=timeout)
        return items, now


COLLECTOR_REGISTRY: dict[str, BaseCollector] = {
    "bilibili_hot": BilibiliHotCollector(),
    "bilibili_popular": BilibiliPopularCollector(),
    "bilibili_rank": BilibiliRankCollector(),
    "weibo_hot": WeiboHotCollector(),
    "zhihu_hot": ZhihuHotCollector(),
    "douyin_hot": DouyinHotCollector(),
    "baidu_hot": BaiduHotCollector(),
    "douban_discussion": DoubanDiscussionCollector(),
}


def ingest_normalized_items(
    db: Session,
    project_id: str,
    items: list[NormalizedSignalItem],
    observed_at: datetime | None = None,
) -> dict[str, int]:
    """
    Idempotent ingestion with strict cross-aggregator deduplication & cache-hit detection:
    - Same (project_id, platform, source_board, raw_id or canonical_url) maps to ONE RawSignalRecord.
    - Same cache_fingerprint (identical upstream_updated_at + rank + title) does NOT create a duplicate
      ObservationSnapshot and does NOT inflate evidence_count/snapshot_count!
    - Clusters related items via n-gram TF-IDF cosine similarity without overwriting manual_locked clusters.
    """
    obs_time = observed_at or utcnow()
    raw_count = len(items)
    new_records = 0
    new_snapshots = 0
    cached_duplicates = 0
    new_cluster_ids: list[str] = []

    existing_clusters = (
        db.query(EventCluster)
        .filter(EventCluster.project_id == project_id)
        .order_by(EventCluster.updated_at.desc())
        .limit(80)
        .all()
    )
    cluster_titles = [c.title for c in existing_clusters]

    for item in items:
        rel_pos = compute_relative_position(item.rank, item.board_length)
        cache_fp = _hash_item(
            item.platform,
            item.source_board,
            item.raw_id,
            item.raw_title,
            item.rank,
            item.upstream_updated_at,
        )

        # Look up existing signal by (platform, source_board, raw_id) OR canonical_url OR identical title on same board
        q = db.query(RawSignalRecord).filter(
            RawSignalRecord.project_id == project_id,
            RawSignalRecord.platform == item.platform,
            RawSignalRecord.source_board == item.source_board,
            RawSignalRecord.raw_id == item.raw_id,
        )
        sig = q.first()
        if sig is None and item.canonical_url:
            sig = (
                db.query(RawSignalRecord)
                .filter(
                    RawSignalRecord.project_id == project_id,
                    RawSignalRecord.platform == item.platform,
                    RawSignalRecord.source_board == item.source_board,
                    RawSignalRecord.canonical_url == item.canonical_url,
                )
                .first()
            )
        if sig is None and item.raw_title.strip():
            sig = (
                db.query(RawSignalRecord)
                .filter(
                    RawSignalRecord.project_id == project_id,
                    RawSignalRecord.platform == item.platform,
                    RawSignalRecord.source_board == item.source_board,
                    RawSignalRecord.raw_title == item.raw_title.strip(),
                )
                .first()
            )

        if sig is None:
            sig = RawSignalRecord(
                project_id=project_id,
                platform=item.platform,
                source_board=item.source_board,
                aggregator_channel=item.aggregator_channel,
                raw_id=item.raw_id,
                canonical_url=item.canonical_url,
                author_id=item.author_id,
                published_at=item.published_at,
                upstream_updated_at=item.upstream_updated_at,
                observed_at=obs_time,
                board_length=item.board_length,
                rank=item.rank,
                relative_position=rel_pos,
                metric_name=item.metric_name,
                metric_unit=item.metric_unit,
                metric_value=item.metric_value,
                metric_raw_text=item.metric_raw_text,
                sample_source=item.sample_source,
                license_scope=item.license_scope,
                raw_title=item.raw_title,
                raw_excerpt=item.raw_excerpt,
                content_hash=cache_fp,
                is_example=item.is_example,
            )
            db.add(sig)
            db.flush()
            new_records += 1
            upsert_search_doc(db, project_id, "signal", sig.id, sig.raw_title, sig.raw_excerpt)
        else:
            # Update latest observed metadata without erasing lineage
            sig.observed_at = obs_time
            if item.rank is not None:
                sig.rank = item.rank
                sig.board_length = item.board_length
                sig.relative_position = rel_pos
            if item.metric_value is not None:
                sig.metric_value = item.metric_value
            if item.raw_excerpt and (
                "[高赞热评]" in item.raw_excerpt
                or "[首楼摘要]" in item.raw_excerpt
                or len(item.raw_excerpt) > len(sig.raw_excerpt or "")
            ):
                sig.raw_excerpt = item.raw_excerpt
                upsert_search_doc(db, project_id, "signal", sig.id, sig.raw_title, sig.raw_excerpt)

        # Check duplicate snapshot across aggregators / repeated cache hits
        dup_snap = (
            db.query(ObservationSnapshot)
            .filter(
                ObservationSnapshot.signal_id == sig.id,
                ObservationSnapshot.cache_fingerprint == cache_fp,
            )
            .first()
        )
        if dup_snap is not None:
            cached_duplicates += 1
        else:
            snap = ObservationSnapshot(
                project_id=project_id,
                signal_id=sig.id,
                platform=item.platform,
                source_board=item.source_board,
                aggregator_channel=item.aggregator_channel,
                upstream_updated_at=item.upstream_updated_at,
                observed_at=obs_time,
                board_length=item.board_length,
                rank=item.rank,
                relative_position=rel_pos,
                metric_name=item.metric_name,
                metric_value=item.metric_value,
                state="on_board",
                cache_fingerprint=cache_fp,
            )
            db.add(snap)
            db.flush()
            new_snapshots += 1

        # Cluster into EventCluster (skip changing if already linked to a manual_locked cluster)
        if sig.cluster_id is None:
            matched_cluster: EventCluster | None = None
            best_sim = 0.0
            for cl in existing_clusters:
                if cl.is_example != item.is_example:
                    continue
                sim = tfidf_cosine_similarity(item.raw_title, cl.title, corpus=cluster_titles + [item.raw_title])
                if sim > best_sim:
                    best_sim = sim
                    matched_cluster = cl
            if matched_cluster is not None and best_sim >= 0.42:
                sig.cluster_id = matched_cluster.id
                cl = matched_cluster
                db.flush()
            else:
                from app.services.analyzer import build_three_layer_analysis

                analysis = build_three_layer_analysis(
                    title=item.raw_title,
                    excerpt=item.raw_excerpt,
                    platform=item.platform,
                    source_board=item.source_board,
                    has_comments=bool(item.extra.get("has_comments") or "[高赞热评]" in (item.raw_excerpt or "")),
                    is_example=item.is_example,
                )
                cl = EventCluster(
                    project_id=project_id,
                    title=item.raw_title,
                    entities_json=json.dumps(analysis["entities"], ensure_ascii=False),
                    platforms_json=json.dumps([item.platform], ensure_ascii=False),
                    propagation_trail_json=json.dumps(
                        [{"platform": item.platform, "board": item.source_board, "observed_at": obs_time.isoformat()}],
                        ensure_ascii=False,
                    ),
                    lifecycle=analysis["lifecycle"],
                    trend_status="unknown",
                    evidence_count=1,
                    snapshot_count=1,
                    amateur_friendly=analysis["amateur_friendly"],
                    celebrity_downweighted=analysis["celebrity_downweighted"],
                    is_example=item.is_example,
                    l1_json=json.dumps(analysis["l1"], ensure_ascii=False),
                    l2_json=json.dumps(analysis["l2"], ensure_ascii=False),
                    l3_json=json.dumps(analysis["l3"], ensure_ascii=False),
                    counterexamples_json=json.dumps(analysis["counterexamples"], ensure_ascii=False),
                    unknowns_json=json.dumps(analysis["unknowns"], ensure_ascii=False),
                )
                db.add(cl)
                db.flush()
                sig.cluster_id = cl.id
                db.flush()
                existing_clusters.append(cl)
                cluster_titles.append(cl.title)
                if not item.is_example:
                    new_cluster_ids.append(cl.id)
                upsert_search_doc(db, project_id, "cluster", cl.id, cl.title, item.raw_excerpt)

        # Recompute cluster trend & evidence counts accurately (never inflating duplicates)
        if sig.cluster_id:
            cl = db.query(EventCluster).filter(EventCluster.id == sig.cluster_id).first()
            if cl and not cl.manual_locked:
                cluster_signals = db.query(RawSignalRecord).filter(RawSignalRecord.cluster_id == cl.id).all()
                sig_ids = [s.id for s in cluster_signals]
                all_snaps = (
                    db.query(ObservationSnapshot)
                    .filter(ObservationSnapshot.signal_id.in_(sig_ids))
                    .order_by(ObservationSnapshot.observed_at.asc())
                    .all()
                )
                # Independent evidence = distinct (platform, source_board, raw_id)
                cl.evidence_count = len({(s.platform, s.source_board, s.raw_id) for s in cluster_signals})
                cl.snapshot_count = len(all_snaps)
                plats = sorted({s.platform for s in cluster_signals})
                cl.platforms_json = json.dumps(plats, ensure_ascii=False)
                # Compute trend on primary signal's snapshots
                primary_snaps = [sn for sn in all_snaps if sn.signal_id == sig.id]
                trend_info = compute_trend_from_snapshots(primary_snaps)
                cl.trend_status = trend_info["trend_status"]
                if trend_info["lifecycle"] != "unknown":
                    cl.lifecycle = trend_info["lifecycle"]

    db.commit()
    return {
        "raw_count": raw_count,
        "new_records": new_records,
        "new_snapshots": new_snapshots,
        "cached_duplicates": cached_duplicates,
        "dedup_count": raw_count - cached_duplicates,
        "usable_count": raw_count - cached_duplicates,
        "new_cluster_ids": new_cluster_ids,
    }


async def enrich_clusters_with_llm(
    db: Session,
    project_id: str,
    cluster_ids: list[str],
    max_items: int = 2,
) -> int:
    """When live LLM is configured, run `three_layer_kernel_extract` on highest-signal newly created clusters."""
    if not cluster_ids:
        return 0
    from app.services.analyzer import reanalyze_cluster_with_llm
    from app.services.llm import is_live_llm_configured

    if not is_live_llm_configured(db):
        return 0

    candidates = (
        db.query(EventCluster)
        .filter(
            EventCluster.project_id == project_id,
            EventCluster.id.in_(cluster_ids),
            EventCluster.is_example.is_(False),
        )
        .all()
    )
    if not candidates:
        return 0

    # Prioritize amateur-friendly, non-celebrity-downweighted clusters that carry hot comments/excerpts
    sig_rows = (
        db.query(RawSignalRecord)
        .filter(
            RawSignalRecord.project_id == project_id,
            RawSignalRecord.cluster_id.in_([c.id for c in candidates]),
        )
        .all()
    )
    has_rich_excerpt: set[str] = {
        s.cluster_id
        for s in sig_rows
        if s.cluster_id and ("[高赞热评]" in (s.raw_excerpt or "") or "[首楼摘要]" in (s.raw_excerpt or ""))
    }
    candidates.sort(
        key=lambda c: (
            1 if c.id in has_rich_excerpt else 0,
            1 if (c.amateur_friendly and not c.celebrity_downweighted) else 0,
            c.evidence_count or 0,
        ),
        reverse=True,
    )

    enriched = 0
    for cl in candidates[:max_items]:
        try:
            await reanalyze_cluster_with_llm(db, project_id, cl)
            enriched += 1
        except Exception:
            continue
    return enriched


async def run_source_scan(
    db: Session,
    project_id: str,
    source_id: str,
    force_offline: bool = False,
) -> dict[str, Any]:
    """Execute one source adapter with circuit breaker, timeout, and structured FetchLog."""
    ensure_default_sources(db)
    src = db.query(SourceConfig).filter(SourceConfig.id == source_id).first()
    if not src:
        return {"source_id": source_id, "status": "failed", "error": "未知数据源"}

    now = utcnow()
    if force_offline or settings.offline_mode:
        log = FetchLog(
            source_id=source_id,
            project_id=project_id,
            status="offline",
            error_message="当前处于离线模式，未发起外网请求，请使用手动投喂或本地素材",
        )
        db.add(log)
        db.commit()
        return {
            "source_id": source_id,
            "display_name": src.display_name,
            "status": "offline",
            "last_success_at": src.last_success_at.isoformat() if src.last_success_at else None,
            "error": log.error_message,
        }

    if src.circuit_open_until and src.circuit_open_until.replace(tzinfo=timezone.utc) > now:
        log = FetchLog(
            source_id=source_id,
            project_id=project_id,
            status="circuit_open",
            error_message=f"熔断保护中，上次失败：{src.last_failure_reason}",
        )
        db.add(log)
        db.commit()
        return {
            "source_id": source_id,
            "display_name": src.display_name,
            "status": "circuit_open",
            "last_success_at": src.last_success_at.isoformat() if src.last_success_at else None,
            "error": log.error_message,
        }

    collector = COLLECTOR_REGISTRY.get(source_id)
    if collector is None:
        return {
            "source_id": source_id,
            "display_name": src.display_name,
            "status": "manual_only",
            "error": "该数据源仅支持授权导入或手动粘贴",
        }

    t0 = time.monotonic()
    src.last_attempt_at = now
    try:
        items, upstream_ts = await collector.fetch(timeout=src.timeout_seconds)
        stats = ingest_normalized_items(db, project_id, items, observed_at=now)
        await enrich_clusters_with_llm(db, project_id, stats.get("new_cluster_ids") or [], max_items=2)
        dur = int((time.monotonic() - t0) * 1000)
        src.last_success_at = now
        src.upstream_updated_at = upstream_ts or now
        src.failure_count = 0
        src.circuit_open_until = None
        src.last_failure_reason = ""
        log_status = "cached_duplicate" if (stats["raw_count"] > 0 and stats["usable_count"] == 0) else "ok"
        db.add(
            FetchLog(
                source_id=source_id,
                project_id=project_id,
                aggregator_channel=items[0].aggregator_channel if items else "direct",
                status=log_status,
                raw_count=stats["raw_count"],
                dedup_count=stats["dedup_count"],
                usable_count=stats["usable_count"],
                upstream_updated_at=upstream_ts,
                duration_ms=dur,
            )
        )
        db.commit()
        return {
            "source_id": source_id,
            "display_name": src.display_name,
            "status": log_status,
            "duration_ms": dur,
            **stats,
        }
    except Exception as exc:
        dur = int((time.monotonic() - t0) * 1000)
        src.failure_count += 1
        src.last_failure_reason = str(exc)[:300]
        if src.failure_count >= 3:
            src.circuit_open_until = now + timedelta(minutes=10)
        db.add(
            FetchLog(
                source_id=source_id,
                project_id=project_id,
                status="failed",
                error_message=src.last_failure_reason,
                duration_ms=dur,
            )
        )
        db.commit()
        return {
            "source_id": source_id,
            "display_name": src.display_name,
            "status": "failed",
            "duration_ms": dur,
            "last_success_at": src.last_success_at.isoformat() if src.last_success_at else None,
            "error": src.last_failure_reason,
        }


async def ingest_rss_url(db: Session, project_id: str, url: str) -> dict[str, Any]:
    fetched = await safe_fetch_public_text(url)
    parsed = feedparser.parse(fetched["text"])
    now = utcnow()
    items: list[NormalizedSignalItem] = []
    entries = parsed.entries[:30]
    for idx, entry in enumerate(entries, start=1):
        title = str(entry.get("title") or "").strip()
        if not title:
            continue
        link = str(entry.get("link") or "")
        summary = BeautifulSoup(str(entry.get("summary") or ""), "html.parser").get_text(" ", strip=True)[:300]
        items.append(
            NormalizedSignalItem(
                platform="RSS",
                source_board="rss",
                aggregator_channel="rss_direct",
                raw_id=str(entry.get("id") or link or title),
                raw_title=title,
                raw_excerpt=summary,
                canonical_url=link,
                author_id=str(entry.get("author") or ""),
                upstream_updated_at=now,
                board_length=len(entries),
                rank=idx,
                sample_source="rss",
                license_scope="public_rss",
            )
        )
    stats = ingest_normalized_items(db, project_id, items, observed_at=now)
    await enrich_clusters_with_llm(db, project_id, stats.get("new_cluster_ids") or [], max_items=3)
    return {"final_url": fetched["final_url"], **stats}


async def ingest_public_webpage(db: Session, project_id: str, url: str, platform: str = "公开网页") -> dict[str, Any]:
    fetched = await safe_fetch_public_text(url)
    soup = BeautifulSoup(fetched["text"], "html.parser")
    for tag in soup(["script", "style", "noscript"]):
        tag.decompose()
    title = (soup.title.get_text(strip=True) if soup.title else "") or fetched["final_url"]
    body = " ".join(soup.get_text(" ", strip=True).split())[:1500]
    item = NormalizedSignalItem(
        platform=platform,
        source_board="public_url",
        aggregator_channel="public_url_fetch",
        raw_id=hashlib.sha256(fetched["final_url"].encode("utf-8")).hexdigest()[:20],
        raw_title=title[:220],
        raw_excerpt=body[:400],
        canonical_url=fetched["final_url"],
        upstream_updated_at=utcnow(),
        sample_source="public_url",
        license_scope="public_reference",
    )
    stats = ingest_normalized_items(db, project_id, [item])
    await enrich_clusters_with_llm(db, project_id, stats.get("new_cluster_ids") or [], max_items=1)
    return {"title": item.raw_title, "excerpt": item.raw_excerpt, "final_url": fetched["final_url"], **stats}

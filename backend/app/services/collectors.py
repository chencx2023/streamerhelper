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
    cover_url: str = ""
    hot_comments: list[dict[str, Any]] = field(default_factory=list)
    summary_one_liner: str = ""
    low_follower_hit: bool = False
    engagement_ratio: float | None = None
    category_tag: str = ""
    angles: list[dict[str, str]] = field(default_factory=list)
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


_GOSSIP_KEYWORDS = (
    "恋情",
    "官宣结婚",
    "离婚",
    "出轨",
    "塌房",
    "红毯",
    "造型",
    "生图",
    "路透",
    "粉丝互撕",
    "工作室声明",
    "综艺预告",
    "新剧开机",
    "热播剧",
    "绯闻",
    "狗仔",
    "热搜第一名明星",
)

_GOSSIP_CATEGORIES = ("娱乐", "明星", "剧集", "综艺", "文娱", "饭圈")


def _normalize_image_url(url: Any) -> str:
    raw = str(url or "").strip()
    if not raw:
        return ""
    if raw.startswith("//"):
        return f"https:{raw}"
    if raw.startswith("http://"):
        return "https://" + raw[7:]
    if raw.startswith("https://"):
        return raw
    return ""


def clean_signal_excerpt(raw_excerpt: str) -> str:
    """Strip internal comment/prefix markers to produce clean readable body text."""
    text = str(raw_excerpt or "").strip()
    if not text:
        return ""
    if "[高赞热评]" in text:
        text = text.split("[高赞热评]", 1)[0].strip()
    for prefix in ("[问题描述]", "[首楼摘要]", "[话题导语]"):
        if text.startswith(prefix):
            text = text[len(prefix) :].strip()
    return " ".join(text.split())[:520]


def is_celebrity_gossip_signal(title: str, category_tag: str = "", excerpt: str = "") -> bool:
    """Detect pure entertainment/celebrity gossip items (especially those without practical value)."""
    cat = (category_tag or "").strip()
    t = (title or "").strip()
    ex = (excerpt or "").strip()
    if any(c in cat for c in _GOSSIP_CATEGORIES) and len(clean_signal_excerpt(ex)) < 40:
        return True
    if any(k in t for k in _GOSSIP_KEYWORDS):
        return True
    return False


def build_hotspot_one_liner(
    title: str,
    excerpt: str = "",
    platform: str = "",
    category_tag: str = "",
    hot_comments: list[dict[str, Any]] | None = None,
    author_id: str = "",
    metric_raw_text: str = "",
) -> str:
    """Generate a crisp plain-language 1-sentence summary ('一句话看懂发生了什么')."""
    clean_body = clean_signal_excerpt(excerpt)
    # Ignore meaningless 1-2 word category tokens or pure '-' placeholders
    if clean_body in ("-", "--", "暂无", "暂无简介") or len(clean_body) < 8:
        clean_body = ""
    if clean_body:
        first_sent = clean_body.replace("\n", " ").strip()
        for sep in ("。", "！", "？", "；"):
            idx = first_sent.find(sep)
            if 18 <= idx <= 96:
                first_sent = first_sent[: idx + 1]
                break
        if len(first_sent) > 96:
            first_sent = first_sent[:94].rstrip("，、 ") + "…"
        return first_sent

    comments = hot_comments or []
    if comments and isinstance(comments[0], dict) and str(comments[0].get("text") or "").strip():
        top_c = str(comments[0].get("text")).strip()[:52]
        return f"围绕「{title[:26]}」引发热议，高赞评论聚焦：{top_c}"

    bits: list[str] = []
    if platform:
        bits.append(f"{platform}正在热议")
    if category_tag and category_tag not in ("综合", "热搜", "全部"):
        bits.append(f"【{category_tag}】")
    if author_id:
        bits.append(f"由 {author_id} 带动讨论")
    if metric_raw_text:
        bits.append(f"当前热度 {metric_raw_text}")
    if bits:
        return f"{' · '.join(bits[:2])}「{title[:32]}」，适合结合普通人视角快速切入。"
    return f"全网正在讨论「{title[:36]}」，适合从亲身体验或避坑拆解角度切入。"


def build_colloquial_angles(
    title: str,
    excerpt: str = "",
    platform: str = "",
    hot_comments: list[dict[str, Any]] | None = None,
    category_tag: str = "",
) -> list[dict[str, str]]:
    """Generate 3 plain-language Doujia-style creation angles (科普揭秘 / 亲身避坑 / 反差吐槽)."""
    short_title = title.strip()[:26]
    comments = hot_comments or []
    top_comment = ""
    if comments and isinstance(comments[0], dict):
        top_comment = str(comments[0].get("text") or "").strip()[:38]

    clean_body = clean_signal_excerpt(excerpt)
    cat_hint = f"（{category_tag}视角）" if category_tag and len(category_tag) <= 8 else ""

    angle_explain = {
        "type": "科普揭秘",
        "label": f"30秒把「{short_title}」背后的门道讲明白",
        "hook": (
            f"都在聊「{short_title}」，但大多数人没看懂真正起作用的那一步{cat_hint}。"
            if not clean_body
            else f"别光看「{short_title}」的热闹，我把背后的真实逻辑拆成了三句大白话。"
        ),
    }
    angle_pitfall = {
        "type": "亲身避坑",
        "label": "普通人遇到同类事，最容易踩的 2 个坑",
        "hook": f"看完「{short_title}」先别急着跟风，普通人最容易忽略的隐性代价其实是这个。",
    }
    angle_contrast = {
        "type": "反差吐槽",
        "label": "把评论区最高赞的真实共鸣拍出来",
        "hook": (
            f"评论区有句话点赞最高：「{top_comment}」——其实大家真正破防的点就在这。"
            if top_comment
            else f"表面上看大家在讨论「{short_title}」，其实戳中了每个人心里最不想承认的那点事。"
        ),
    }
    return [angle_explain, angle_pitfall, angle_contrast]


def _compute_bilibili_engagement_and_hit(
    stat: dict[str, Any],
    rcmd_reason: str = "",
    follower_count: int | None = None,
) -> tuple[float | None, bool]:
    """Compute engagement ratio and detect '素人/低粉爆款' breakout videos."""
    views = _safe_float(stat.get("view")) or 0.0
    likes = _safe_float(stat.get("like")) or 0.0
    coins = _safe_float(stat.get("coin")) or 0.0
    favs = _safe_float(stat.get("favorite")) or 0.0
    replies = _safe_float(stat.get("reply")) or 0.0

    engagement_ratio: float | None = None
    if views >= 100:
        # Weighted interaction rate (likes + 2*coins + favorites + 2*replies) / views
        engagement_ratio = round((likes + coins * 2.0 + favs + replies * 2.0) / views, 4)

    low_hit = False
    if follower_count is not None and follower_count >= 0:
        if follower_count < 150_000 and views >= max(30_000.0, follower_count * 2.5):
            low_hit = True
        elif follower_count < 50_000 and views >= 15_000.0:
            low_hit = True
    if not low_hit:
        rcmd_cues = ("黑马", "新星", "新人", "宝藏", "高赞", "百万播放", "热议", "入站必刷", "编辑推荐")
        if any(c in (rcmd_reason or "") for c in rcmd_cues):
            low_hit = True
        elif engagement_ratio is not None and engagement_ratio >= 0.095 and views >= 20_000:
            low_hit = True
    return engagement_ratio, low_hit


def _format_cn_count(val: float | None, unit: str = "") -> str:
    if val is None:
        return ""
    if val >= 100_000_000:
        return f"{val / 100_000_000:.1f}亿{unit}"
    if val >= 10_000:
        return f"{val / 10_000:.1f}万{unit}"
    return f"{int(val)}{unit}"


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
        headers = {"User-Agent": "Mozilla/5.0 KernelStudio/3.0", "Referer": "https://www.bilibili.com"}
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
            title = str(row.get("show_name") or kw).strip()
            heat = _safe_float(row.get("heat_score"))
            word_type = str(row.get("word_type") or "")
            cat = "热梗" if word_type in ("4", "5") else "B站热搜"
            metric_text = _format_cn_count(heat, "热度") if heat else f"热搜第 {idx} 位"
            item = NormalizedSignalItem(
                platform="B站",
                source_board="bilibili_hot",
                aggregator_channel="bilibili_direct",
                raw_id=str(row.get("hot_id") or kw),
                raw_title=title,
                raw_excerpt="",
                cover_url="",
                category_tag=cat,
                canonical_url=f"https://search.bilibili.com/all?keyword={kw}",
                upstream_updated_at=now,
                board_length=board_len,
                rank=idx,
                metric_name="hot_score",
                metric_unit="score",
                metric_value=heat,
                metric_raw_text=metric_text,
                low_follower_hit=idx <= 10 and not is_celebrity_gossip_signal(title, cat),
            )
            item.summary_one_liner = build_hotspot_one_liner(
                title, "", "B站", cat, [], "", metric_text
            )
            item.angles = build_colloquial_angles(title, "", "B站", [], cat)
            items.append(item)
        return items, now


async def _enrich_bilibili_creator_stats(
    client: httpx.AsyncClient,
    items: list[NormalizedSignalItem],
    headers: dict[str, str],
    top_n: int = 18,
    timeout: float = 3.5,
) -> None:
    """Concurrently lookup UP follower counts for top candidates to identify genuine low-follower hits."""
    sem = asyncio.Semaphore(5)

    async def _fetch_fans(it: NormalizedSignalItem) -> None:
        mid = it.extra.get("mid")
        if not mid:
            return
        async with sem:
            try:
                resp = await client.get(
                    f"https://api.bilibili.com/x/relation/stat?vmid={mid}",
                    headers=headers,
                    timeout=min(timeout, 3.5),
                )
                if resp.status_code != 200:
                    return
                payload = resp.json()
                if payload.get("code") != 0:
                    return
                fans = (payload.get("data") or {}).get("follower")
                if isinstance(fans, int):
                    it.extra["follower_count"] = fans
                    stat = it.extra.get("stat") or {}
                    rcmd = str(it.extra.get("rcmd_reason") or "")
                    eng, low_hit = _compute_bilibili_engagement_and_hit(stat, rcmd, follower_count=fans)
                    if eng is not None:
                        it.engagement_ratio = eng
                    it.low_follower_hit = low_hit
            except Exception:
                return

    await asyncio.gather(*[_fetch_fans(it) for it in items[:top_n]])


async def _enrich_bilibili_hot_comments(
    client: httpx.AsyncClient,
    items: list[NormalizedSignalItem],
    headers: dict[str, str],
    top_n: int = 15,
    comments_per_video: int = 5,
    timeout: float = 4.5,
) -> None:
    """Top-5 liked comments enrichment for top-15 Bilibili video candidates (structured + backward-compatible excerpt)."""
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
                structured: list[dict[str, Any]] = []
                for rep in replies[:comments_per_video]:
                    msg = " ".join(str((rep.get("content") or {}).get("message") or "").split())
                    if not msg:
                        continue
                    likes = int(rep.get("like") or 0)
                    author = str((rep.get("member") or {}).get("uname") or "").strip()
                    snippets.append(f"(赞{likes}) {msg[:85]}")
                    structured.append({"text": msg[:160], "likes": likes, "author": author[:24]})
                if snippets:
                    it.hot_comments = structured
                    prefix = f"{it.raw_excerpt.strip()} " if it.raw_excerpt.strip() else ""
                    it.raw_excerpt = f"{prefix}[高赞热评] " + " | ".join(snippets)
                    it.raw_excerpt = it.raw_excerpt[:1400]
                    it.extra["has_comments"] = True
                    it.summary_one_liner = build_hotspot_one_liner(
                        it.raw_title,
                        it.raw_excerpt,
                        it.platform,
                        it.category_tag,
                        it.hot_comments,
                        it.author_id,
                        it.metric_raw_text,
                    )
                    it.angles = build_colloquial_angles(
                        it.raw_title, it.raw_excerpt, it.platform, it.hot_comments, it.category_tag
                    )
            except Exception:
                return

    await asyncio.gather(*[_fetch_one(it) for it in items[:top_n]])


class BilibiliPopularCollector(BaseCollector):
    source_id = "bilibili_popular"
    domain = "api.bilibili.com"

    async def fetch(self, timeout: float = 10.0) -> tuple[list[NormalizedSignalItem], datetime | None]:
        await _rate_limit_wait(self.domain, 1.0)
        url = "https://api.bilibili.com/x/web-interface/popular?ps=30&pn=1"
        headers = {"User-Agent": "Mozilla/5.0 KernelStudio/3.0", "Referer": "https://www.bilibili.com"}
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
                title = str(row.get("title") or "").strip()
                desc = " ".join(str(row.get("desc") or "").split())[:420]
                if desc in ("-", "--"):
                    desc = ""
                tname = str(row.get("tname") or "").strip()
                rcmd_reason = str((row.get("rcmd_reason") or {}).get("content") or "").strip()
                owner = row.get("owner") or {}
                author_name = str(owner.get("name") or "").strip()
                views = _safe_float(stat.get("view"))
                eng_ratio, low_hit = _compute_bilibili_engagement_and_hit(stat, rcmd_reason)
                metric_text = _format_cn_count(views, "播放")
                if rcmd_reason and not metric_text:
                    metric_text = rcmd_reason
                item = NormalizedSignalItem(
                    platform="B站",
                    source_board="bilibili_popular",
                    aggregator_channel="bilibili_direct",
                    raw_id=bvid,
                    raw_title=title,
                    raw_excerpt=desc,
                    cover_url=_normalize_image_url(row.get("pic")),
                    summary_one_liner=build_hotspot_one_liner(
                        title, desc or rcmd_reason, "B站", tname, [], author_name, metric_text
                    ),
                    low_follower_hit=low_hit,
                    engagement_ratio=eng_ratio,
                    category_tag=tname or "热门视频",
                    angles=build_colloquial_angles(title, desc or rcmd_reason, "B站", [], tname),
                    canonical_url=f"https://www.bilibili.com/video/{bvid}",
                    author_id=author_name,
                    published_at=pub_dt,
                    upstream_updated_at=now,
                    board_length=board_len,
                    rank=idx,
                    metric_name="view",
                    metric_unit="播放",
                    metric_value=views,
                    metric_raw_text=metric_text,
                    extra={"aid": row.get("aid"), "mid": owner.get("mid"), "stat": stat, "rcmd_reason": rcmd_reason},
                )
                items.append(item)
            await asyncio.gather(
                _enrich_bilibili_hot_comments(client, items, headers, top_n=15, comments_per_video=5, timeout=timeout),
                _enrich_bilibili_creator_stats(client, items, headers, top_n=18, timeout=min(timeout, 3.5)),
            )
        return items, now


class BilibiliRankCollector(BaseCollector):
    source_id = "bilibili_rank"
    domain = "api.bilibili.com"

    async def fetch(self, timeout: float = 10.0) -> tuple[list[NormalizedSignalItem], datetime | None]:
        await _rate_limit_wait(self.domain, 1.0)
        url = "https://api.bilibili.com/x/web-interface/ranking/v2?rid=0&type=all"
        headers = {"User-Agent": "Mozilla/5.0 KernelStudio/3.0", "Referer": "https://www.bilibili.com"}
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
                title = str(row.get("title") or "").strip()
                desc = " ".join(str(row.get("desc") or "").split())[:420]
                if desc in ("-", "--"):
                    desc = ""
                tname = str(row.get("tname") or "").strip()
                owner = row.get("owner") or {}
                author_name = str(owner.get("name") or "").strip()
                views = _safe_float(stat.get("view"))
                eng_ratio, low_hit = _compute_bilibili_engagement_and_hit(stat, "")
                metric_text = _format_cn_count(views, "播放") if views else f"排行第 {idx} 位"
                item = NormalizedSignalItem(
                    platform="B站",
                    source_board="bilibili_rank",
                    aggregator_channel="bilibili_direct",
                    raw_id=bvid,
                    raw_title=title,
                    raw_excerpt=desc,
                    cover_url=_normalize_image_url(row.get("pic")),
                    summary_one_liner=build_hotspot_one_liner(
                        title, desc, "B站", tname, [], author_name, metric_text
                    ),
                    low_follower_hit=low_hit,
                    engagement_ratio=eng_ratio,
                    category_tag=tname or "全站排行",
                    angles=build_colloquial_angles(title, desc, "B站", [], tname),
                    canonical_url=f"https://www.bilibili.com/video/{bvid}",
                    author_id=author_name,
                    upstream_updated_at=now,
                    board_length=board_len,
                    rank=idx,
                    metric_name="score",
                    metric_unit="综合分",
                    metric_value=_safe_float(row.get("score") or stat.get("view")),
                    metric_raw_text=metric_text,
                    extra={"aid": row.get("aid"), "mid": owner.get("mid"), "stat": stat},
                )
                items.append(item)
            await asyncio.gather(
                _enrich_bilibili_hot_comments(client, items, headers, top_n=15, comments_per_video=5, timeout=timeout),
                _enrich_bilibili_creator_stats(client, items, headers, top_n=18, timeout=min(timeout, 3.5)),
            )
        return items, now


async def _enrich_weibo_topic_snippets(
    client: httpx.AsyncClient,
    items: list[NormalizedSignalItem],
    headers: dict[str, str],
    top_n: int = 10,
    timeout: float = 3.5,
) -> None:
    """Best-effort lightweight snippet/cover enrichment for top non-gossip Weibo hot topics."""
    sem = asyncio.Semaphore(3)
    candidates = [it for it in items if not is_celebrity_gossip_signal(it.raw_title, it.category_tag)][:top_n]

    async def _fetch_one(it: NormalizedSignalItem) -> None:
        async with sem:
            try:
                q = httpx.QueryParams({"containerid": f"100103type=1&q=#{it.raw_title}#"})
                resp = await client.get(
                    f"https://m.weibo.cn/api/container/getIndex?{q}",
                    headers={
                        "User-Agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15",
                        "Referer": "https://m.weibo.cn/",
                        "X-Requested-With": "XMLHttpRequest",
                    },
                    timeout=min(timeout, 3.5),
                )
                if resp.status_code != 200:
                    return
                payload = resp.json()
                cards = (payload.get("data") or {}).get("cards") or []
                comments: list[dict[str, Any]] = []
                for card in cards[:8]:
                    mblog = card.get("mblog")
                    if not isinstance(mblog, dict):
                        continue
                    raw_html = str(mblog.get("text") or "")
                    clean = " ".join(BeautifulSoup(raw_html, "html.parser").get_text(" ", strip=True).split())
                    if clean and len(clean) >= 12:
                        if not it.raw_excerpt or len(it.raw_excerpt) < 20:
                            it.raw_excerpt = clean[:420]
                        else:
                            likes = int(mblog.get("attitudes_count") or 0)
                            author = str((mblog.get("user") or {}).get("screen_name") or "").strip()
                            comments.append({"text": clean[:140], "likes": likes, "author": author[:24]})
                    if not it.cover_url:
                        pics = mblog.get("pics") or []
                        if pics and isinstance(pics[0], dict):
                            it.cover_url = _normalize_image_url(pics[0].get("url") or (pics[0].get("large") or {}).get("url"))
                        elif mblog.get("original_pic"):
                            it.cover_url = _normalize_image_url(mblog.get("original_pic"))
                if comments:
                    it.hot_comments = comments[:3]
                if it.raw_excerpt or it.hot_comments:
                    it.summary_one_liner = build_hotspot_one_liner(
                        it.raw_title, it.raw_excerpt, it.platform, it.category_tag, it.hot_comments, it.author_id, it.metric_raw_text
                    )
                    it.angles = build_colloquial_angles(
                        it.raw_title, it.raw_excerpt, it.platform, it.hot_comments, it.category_tag
                    )
            except Exception:
                return

    await asyncio.gather(*[_fetch_one(it) for it in candidates])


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
                cat = str(row.get("category") or row.get("label_name") or "").strip()
                raw_hot = _safe_float(row.get("raw_hot") if "raw_hot" in row else row.get("num"))
                metric_text = _format_cn_count(raw_hot, "热度") if raw_hot else f"热搜第 {idx} 位"
                mblog_hint = str(row.get("word_scheme") or "").strip()
                label_name = str(row.get("label_name") or "").strip()
                low_hit = label_name in ("新", "沸", "爆") and not is_celebrity_gossip_signal(word, cat)
                item = NormalizedSignalItem(
                    platform="微博",
                    source_board="weibo_hot",
                    aggregator_channel="weibo_direct",
                    raw_id=word,
                    raw_title=word,
                    raw_excerpt=cat or mblog_hint,
                    cover_url="",
                    category_tag=cat or "微博热搜",
                    low_follower_hit=low_hit,
                    canonical_url=f"https://s.weibo.com/weibo?q=%23{word}%23",
                    upstream_updated_at=now,
                    board_length=board_len,
                    rank=idx,
                    metric_name="raw_hot",
                    metric_unit="raw_hot",
                    metric_value=raw_hot,
                    metric_raw_text=metric_text,
                )
                item.summary_one_liner = build_hotspot_one_liner(word, "", "微博", cat, [], "", metric_text)
                item.angles = build_colloquial_angles(word, "", "微博", [], cat)
                items.append(item)
            await _enrich_weibo_topic_snippets(client, items, headers, top_n=10, timeout=min(timeout, 3.5))
        return items, now


async def _enrich_zhihu_top_answers(
    client: httpx.AsyncClient,
    items: list[NormalizedSignalItem],
    headers: dict[str, str],
    top_n: int = 10,
    timeout: float = 3.5,
) -> None:
    """Best-effort concurrent fetch of top public answer excerpts for top-10 Zhihu hot questions."""
    sem = asyncio.Semaphore(3)

    async def _fetch_one(it: NormalizedSignalItem) -> None:
        qid = it.raw_id
        if not qid or not qid.isdigit():
            return
        async with sem:
            try:
                resp = await client.get(
                    f"https://www.zhihu.com/api/v4/questions/{qid}/answers?limit=3&sort_by=default&include=data[*].excerpt,voteup_count,author.name",
                    headers=headers,
                    timeout=min(timeout, 3.5),
                )
                if resp.status_code != 200:
                    return
                payload = resp.json()
                rows = payload.get("data") or []
                comments: list[dict[str, Any]] = []
                for ans in rows[:3]:
                    ex = " ".join(str(ans.get("excerpt") or "").split())
                    if not ex:
                        continue
                    likes = int(ans.get("voteup_count") or 0)
                    author = str((ans.get("author") or {}).get("name") or "").strip()
                    comments.append({"text": ex[:160], "likes": likes, "author": author[:24]})
                if comments:
                    it.hot_comments = comments
                    it.extra["has_comments"] = True
                    it.summary_one_liner = build_hotspot_one_liner(
                        it.raw_title, it.raw_excerpt, it.platform, it.category_tag, it.hot_comments, it.author_id, it.metric_raw_text
                    )
                    it.angles = build_colloquial_angles(
                        it.raw_title, it.raw_excerpt, it.platform, it.hot_comments, it.category_tag
                    )
            except Exception:
                return

    await asyncio.gather(*[_fetch_one(it) for it in items[:top_n]])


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
                            excerpt = " ".join(str(target.get("excerpt") or "").split()).strip()
                            answer_cnt = target.get("answer_count")
                            comment_cnt = target.get("comment_count") or 0
                            children = row.get("children") or []
                            thumb = ""
                            if children and isinstance(children[0], dict):
                                thumb = _normalize_image_url(children[0].get("thumbnail"))
                            display_excerpt = excerpt
                            if excerpt and answer_cnt:
                                display_excerpt = f"[问题描述] {excerpt[:360]}（已有 {answer_cnt} 条公开回答）"
                            elif not excerpt and answer_cnt:
                                display_excerpt = f"知乎热议提问，已有 {answer_cnt} 条公开回答"
                            eng_ratio = round(min(1.0, (int(answer_cnt or 0) + int(comment_cnt or 0)) / max(hot_num or 10000.0, 1000.0)), 4) if answer_cnt else None
                            low_hit = bool(answer_cnt and int(answer_cnt) >= 150 and not is_celebrity_gossip_signal(title))
                            item = NormalizedSignalItem(
                                platform="知乎",
                                source_board="zhihu_hot",
                                aggregator_channel="zhihu_public_api",
                                raw_id=qid,
                                raw_title=title,
                                raw_excerpt=display_excerpt[:500],
                                cover_url=thumb,
                                summary_one_liner=build_hotspot_one_liner(
                                    title, excerpt or display_excerpt, "知乎", "知乎热榜", [], "", detail_text
                                ),
                                low_follower_hit=low_hit,
                                engagement_ratio=eng_ratio,
                                category_tag="深度问答",
                                angles=build_colloquial_angles(title, excerpt, "知乎", [], "深度问答"),
                                canonical_url=f"https://www.zhihu.com/question/{qid}",
                                upstream_updated_at=now,
                                board_length=board_len,
                                rank=idx,
                                metric_name="detail_text",
                                metric_unit="热度",
                                metric_value=hot_num,
                                metric_raw_text=detail_text or f"热榜第 {idx} 位",
                            )
                            items.append(item)
                        if items:
                            await _enrich_zhihu_top_answers(client, items, headers, top_n=10, timeout=min(timeout, 3.5))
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
                node_name = str(row.get("nodeInfo", {}).get("name") or "")[:60]
                pic = _normalize_image_url(row.get("pic") or row.get("smallPic"))
                item = NormalizedSignalItem(
                    platform="澎湃热榜",
                    source_board="zhihu_hot",
                    aggregator_channel="thepaper_public_fallback",
                    raw_id=f"thepaper_{cid}",
                    raw_title=title,
                    raw_excerpt=node_name[:240],
                    cover_url=pic,
                    summary_one_liner=build_hotspot_one_liner(title, node_name, "澎湃热榜", node_name, [], "", f"热榜第 {idx} 位"),
                    category_tag=node_name or "时事热点",
                    angles=build_colloquial_angles(title, node_name, "澎湃热榜", [], node_name),
                    canonical_url=f"https://www.thepaper.cn/newsDetail_forward_{cid}",
                    upstream_updated_at=now,
                    board_length=board_len,
                    rank=idx,
                    metric_name="hot_rank",
                    metric_unit="位次",
                    metric_value=float(max(1, board_len - idx + 1)),
                    metric_raw_text=f"热榜第 {idx} 位",
                )
                items.append(item)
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
        label_map = {1: "新上榜", 2: "推荐", 3: "热议", 4: "爆火", 5: "首发", 8: "挑战赛", 16: "飙升"}
        for idx, row in enumerate(raw_list[:35], start=1):
            word = str(row.get("word") or "").strip()
            if not word:
                continue
            cover_obj = row.get("word_cover") or {}
            url_list = cover_obj.get("url_list") or []
            cover = _normalize_image_url(url_list[0] if url_list else "")
            hot_val = _safe_float(row.get("hot_value"))
            video_cnt = int(row.get("video_count") or 0)
            label_code = int(row.get("label") or 0)
            label_tag = label_map.get(label_code, "抖音热点")
            metric_text = _format_cn_count(hot_val, "热度") if hot_val else f"热点第 {idx} 位"
            excerpt_bits = []
            if video_cnt > 0:
                excerpt_bits.append(f"相关讨论视频 {video_cnt} 条")
            if label_tag != "抖音热点":
                excerpt_bits.append(f"趋势标签：{label_tag}")
            excerpt = "，".join(excerpt_bits)
            # Surging / newly rising / high video-momentum non-gossip topics are prime for new accounts
            low_hit = (
                (label_code in (1, 8, 16) or (video_cnt > 0 and video_cnt <= 25 and (hot_val or 0) >= 6_000_000))
                and not is_celebrity_gossip_signal(word, label_tag)
            )
            eng_ratio = round(min(1.0, video_cnt / max(idx * 2.0, 1.0) * 0.05), 4) if video_cnt > 0 else None
            item = NormalizedSignalItem(
                platform="抖音",
                source_board="douyin_hot",
                aggregator_channel="douyin_direct",
                raw_id=str(row.get("sentence_id") or word),
                raw_title=word,
                raw_excerpt=excerpt,
                cover_url=cover,
                summary_one_liner=build_hotspot_one_liner(word, excerpt, "抖音", label_tag, [], "", metric_text),
                low_follower_hit=low_hit,
                engagement_ratio=eng_ratio,
                category_tag=label_tag,
                angles=build_colloquial_angles(word, excerpt, "抖音", [], label_tag),
                canonical_url=f"https://www.douyin.com/search/{word}",
                upstream_updated_at=now,
                board_length=board_len,
                rank=idx,
                metric_name="hot_value",
                metric_unit="hot_value",
                metric_value=hot_val,
                metric_raw_text=metric_text,
            )
            items.append(item)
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
            desc = " ".join(str(row.get("desc") or "").split())[:360]
            cover = _normalize_image_url(row.get("img"))
            hot_score = _safe_float(row.get("hotScore"))
            hot_tag = str(row.get("hotTag") or "").strip()
            tag_label = {"1": "新", "2": "商", "3": "热"}.get(hot_tag, "实时热搜")
            metric_text = _format_cn_count(hot_score, "热搜") if hot_score else f"热搜第 {idx} 位"
            item = NormalizedSignalItem(
                platform="百度",
                source_board="baidu_hot",
                aggregator_channel="baidu_direct",
                raw_id=word,
                raw_title=word,
                raw_excerpt=desc,
                cover_url=cover,
                summary_one_liner=build_hotspot_one_liner(word, desc, "百度", tag_label, [], "", metric_text),
                low_follower_hit=hot_tag == "1" and bool(desc) and not is_celebrity_gossip_signal(word),
                category_tag=tag_label,
                angles=build_colloquial_angles(word, desc, "百度", [], tag_label),
                canonical_url=str(row.get("url") or f"https://www.baidu.com/s?wd={word}"),
                upstream_updated_at=now,
                board_length=board_len,
                rank=idx,
                metric_name="hot_score",
                metric_unit="hotScore",
                metric_value=hot_score,
                metric_raw_text=metric_text,
            )
            items.append(item)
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
                    it.hot_comments = [{"text": r, "likes": 0, "author": "小组热评"} for r in top_replies]
                    it.extra["has_comments"] = True
                if parts:
                    it.raw_excerpt = " ".join(parts)[:1200]
                    it.summary_one_liner = build_hotspot_one_liner(
                        it.raw_title, it.raw_excerpt, it.platform, "豆瓣小组", it.hot_comments
                    )
                    it.angles = build_colloquial_angles(it.raw_title, it.raw_excerpt, it.platform, it.hot_comments, "豆瓣小组")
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

        resolved_one_liner = (
            item.summary_one_liner.strip()
            if item.summary_one_liner
            else build_hotspot_one_liner(
                item.raw_title,
                item.raw_excerpt,
                item.platform,
                item.category_tag,
                item.hot_comments,
                item.author_id,
                item.metric_raw_text,
            )
        )
        resolved_angles = (
            item.angles
            if item.angles
            else build_colloquial_angles(
                item.raw_title,
                item.raw_excerpt,
                item.platform,
                item.hot_comments,
                item.category_tag,
            )
        )
        hot_comments_serialized = json.dumps(item.hot_comments or [], ensure_ascii=False)
        angles_serialized = json.dumps(resolved_angles, ensure_ascii=False)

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
                cover_url=_normalize_image_url(item.cover_url),
                hot_comments_json=hot_comments_serialized,
                summary_one_liner=resolved_one_liner,
                low_follower_hit=bool(item.low_follower_hit),
                engagement_ratio=item.engagement_ratio,
                category_tag=(item.category_tag or "")[:80],
                angles_json=angles_serialized,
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
            if item.metric_raw_text:
                sig.metric_raw_text = item.metric_raw_text
            if item.cover_url:
                sig.cover_url = _normalize_image_url(item.cover_url)
            if item.hot_comments:
                sig.hot_comments_json = hot_comments_serialized
            if resolved_one_liner and (not sig.summary_one_liner or len(resolved_one_liner) > len(sig.summary_one_liner)):
                sig.summary_one_liner = resolved_one_liner
            if item.low_follower_hit:
                sig.low_follower_hit = True
            if item.engagement_ratio is not None:
                sig.engagement_ratio = item.engagement_ratio
            if item.category_tag:
                sig.category_tag = item.category_tag[:80]
            if resolved_angles:
                sig.angles_json = angles_serialized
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
    og_img = soup.find("meta", attrs={"property": "og:image"}) or soup.find("meta", attrs={"name": "twitter:image"})
    cover_url = _normalize_image_url(og_img.get("content") if og_img else "")
    body = " ".join(soup.get_text(" ", strip=True).split())[:1500]
    item = NormalizedSignalItem(
        platform=platform,
        source_board="public_url",
        aggregator_channel="public_url_fetch",
        raw_id=hashlib.sha256(fetched["final_url"].encode("utf-8")).hexdigest()[:20],
        raw_title=title[:220],
        raw_excerpt=body[:450],
        cover_url=cover_url,
        category_tag="网页素材",
        canonical_url=fetched["final_url"],
        upstream_updated_at=utcnow(),
        sample_source="public_url",
        license_scope="public_reference",
    )
    stats = ingest_normalized_items(db, project_id, [item])
    await enrich_clusters_with_llm(db, project_id, stats.get("new_cluster_ids") or [], max_items=1)
    return {"title": item.raw_title, "excerpt": item.raw_excerpt, "final_url": fetched["final_url"], **stats}

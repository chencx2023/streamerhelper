from __future__ import annotations

import asyncio
import importlib.util
import json
import re
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any
from urllib.parse import urljoin

import httpx
from bs4 import BeautifulSoup
from sqlalchemy.orm import Session

from app.config import ROOT_DIR
from app.models import CanvasGraph, VideoReference, utcnow
from app.services.canvas import (
    _persist_and_broadcast,
    archive_source_nodes_to_assets,
    normalize_node,
    serialize_canvas_graph,
)
from app.services.collectors import _compute_bilibili_engagement_and_hit, _format_cn_count, _normalize_image_url
from app.services.security import SSRFBlockedError, safe_fetch_public_text, validate_public_url

KEYFRAME_DIR = ROOT_DIR / "data" / "video_keyframes"

_BILI_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
        "(KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
    ),
    "Referer": "https://www.bilibili.com",
    "Accept-Language": "zh-CN,zh;q=0.9",
}

_URL_RE = re.compile(r"https?://[^\s<>\"'\]）)】]+", re.IGNORECASE)
_BVID_RE = re.compile(r"(BV[0-9A-Za-z]{10})", re.IGNORECASE)
_AVID_RE = re.compile(r"(?:^|[/=?&])av(\d+)", re.IGNORECASE)


# ============================================================================
# 1. 本地媒体依赖探测（ffmpeg / whisper / yt-dlp）与优雅降级引导
# ============================================================================


def detect_media_capabilities() -> dict[str, Any]:
    ffmpeg_path = shutil.which("ffmpeg")
    ffprobe_path = shutil.which("ffprobe")
    ytdlp_cli = shutil.which("yt-dlp")
    has_ytdlp_py = importlib.util.find_spec("yt_dlp") is not None
    has_faster_whisper = importlib.util.find_spec("faster_whisper") is not None
    has_openai_whisper = importlib.util.find_spec("whisper") is not None

    has_ffmpeg = bool(ffmpeg_path)
    has_ytdlp = bool(ytdlp_cli or has_ytdlp_py)
    whisper_backend = (
        "faster-whisper" if has_faster_whisper else ("whisper" if has_openai_whisper else "")
    )
    has_whisper = bool(whisper_backend)

    missing_items: list[str] = []
    if not has_ffmpeg:
        missing_items.append("ffmpeg（用于视频关键帧网格抽帧与音频解码）")
    if not has_whisper:
        missing_items.append("faster-whisper（用于无官方字幕时的本地语音转写）")
    if not has_ytdlp:
        missing_items.append("yt-dlp（用于拉取音频/预览流供转写与抽帧）")

    install_steps: list[dict[str, str]] = []
    if not has_ffmpeg:
        install_steps.append(
            {
                "tool": "ffmpeg",
                "purpose": "按间隔抽帧拼接关键帧网格图 + 音频转码",
                "command": "winget install Gyan.FFmpeg",
            }
        )
    if not has_whisper or not has_ytdlp:
        pkgs = []
        if not has_whisper:
            pkgs.append("faster-whisper")
        if not has_ytdlp:
            pkgs.append("yt-dlp")
        install_steps.append(
            {
                "tool": " + ".join(pkgs),
                "purpose": "无字幕视频本地语音转写为口播逐字稿",
                "command": f"backend\\.venv\\Scripts\\pip.exe install {' '.join(pkgs)}",
            }
        )

    return {
        "has_ffmpeg": has_ffmpeg,
        "has_ffprobe": bool(ffprobe_path),
        "has_whisper": has_whisper,
        "whisper_backend": whisper_backend,
        "has_ytdlp": has_ytdlp,
        "can_asr": has_ffmpeg and has_whisper and has_ytdlp,
        "can_keyframes": has_ffmpeg and has_ytdlp,
        "missing_items": missing_items,
        "install_guide": install_steps,
        "summary_note": (
            "本机已就绪：官方字幕直取 + 本地 Whisper 语音转写 + FFmpeg 关键帧抽帧全部可用。"
            if (has_ffmpeg and has_whisper and has_ytdlp)
            else "开箱即用模式：优先直取官方字幕 + 封面/完整简介/高赞热评/时间轴弹幕；如需无字幕音频转写与关键帧拼图，可按引导一键安装可选依赖。"
        ),
    }


# ============================================================================
# 2. 链接清洗、平台识别与安全短链解析
# ============================================================================


def extract_url_and_share_text(raw_input: str) -> tuple[str, str]:
    """Extract first HTTP(S) URL from raw input or share copy, keeping remaining text as share copy."""
    cleaned = (raw_input or "").strip()
    if not cleaned:
        return "", ""
    m = _URL_RE.search(cleaned)
    if m:
        url = m.group(0).rstrip(".,;!?，。；！？")
        remainder = (cleaned[: m.start()] + " " + cleaned[m.end() :]).strip()
        remainder = re.sub(r"\s+", " ", remainder)
        return url, remainder
    # Allow pasting bare BV ID directly (e.g. BV1xx411c7mD)
    bv = _BVID_RE.search(cleaned)
    if bv:
        return f"https://www.bilibili.com/video/{bv.group(1)}", ""
    return "", cleaned


def detect_video_platform(url: str, fallback: str = "") -> str:
    from urllib.parse import urlparse

    raw = (url or "").strip()
    if not raw:
        return fallback.strip() or "其他"
    host = (urlparse(raw).hostname or "").lower()
    if host in ("bilibili.com", "b23.tv", "bili2233.cn") or host.endswith(".bilibili.com"):
        return "B站"
    if host in ("douyin.com", "iesdouyin.com") or host.endswith(".douyin.com") or host.endswith(".iesdouyin.com"):
        return "抖音"
    if host in ("xiaohongshu.com", "xhslink.com") or host.endswith(".xiaohongshu.com"):
        return "小红书"
    if host == "zhihu.com" or host.endswith(".zhihu.com"):
        return "知乎"
    if host in ("weibo.com", "weibo.cn") or host.endswith(".weibo.com") or host.endswith(".weibo.cn"):
        return "微博"
    return fallback.strip() or "其他"


def extract_bilibili_ids(url: str) -> tuple[str | None, str | None]:
    bv = _BVID_RE.search(url or "")
    if bv:
        # Preserve exact case for BV prefix + alphanumeric tail
        raw_bv = bv.group(1)
        return "BV" + raw_bv[2:], None
    av = _AVID_RE.search(url or "")
    if av:
        return None, av.group(1)
    return None, None


_TRUSTED_BILI_SHORT_HOSTS = {"b23.tv", "bili2233.cn"}
_TRUSTED_BILI_SUBTITLE_SUFFIXES = (".hdslb.com", ".bilibili.com")


def _is_trusted_bili_subtitle_url(url: str) -> bool:
    from urllib.parse import urlparse

    parsed = urlparse(url.strip())
    host = (parsed.hostname or "").lower()
    return parsed.scheme in ("http", "https") and any(
        host == s.lstrip(".") or host.endswith(s) for s in _TRUSTED_BILI_SUBTITLE_SUFFIXES
    )


async def resolve_short_redirect_safely(url: str, timeout: float = 8.0) -> str:
    """Resolve short links (e.g., b23.tv) safely: trusted Bilibili shorteners or strict SSRF-checked hops."""
    from urllib.parse import urlparse

    current = url.strip()
    first_host = (urlparse(current).hostname or "").lower()
    if first_host in _TRUSTED_BILI_SHORT_HOSTS:
        async with httpx.AsyncClient(follow_redirects=False, timeout=timeout) as client:
            for _ in range(4):
                parsed = urlparse(current)
                host = (parsed.hostname or "").lower()
                if parsed.scheme not in ("http", "https") or not (
                    host in _TRUSTED_BILI_SHORT_HOSTS or host == "bilibili.com" or host.endswith(".bilibili.com")
                ):
                    raise SSRFBlockedError(f"短链跳转至非 B 站受限域名: {host}")
                resp = await client.get(current, headers=_BILI_HEADERS)
                if resp.status_code in (301, 302, 303, 307, 308):
                    loc = resp.headers.get("location")
                    if not loc:
                        break
                    current = urljoin(current, loc)
                    continue
                break
        return current

    async with httpx.AsyncClient(follow_redirects=False, timeout=timeout, trust_env=False) as client:
        for _ in range(5):
            validate_public_url(current)
            resp = await client.get(current, headers=_BILI_HEADERS)
            if resp.status_code in (301, 302, 303, 307, 308):
                loc = resp.headers.get("location")
                if not loc:
                    break
                current = urljoin(current, loc)
                continue
            break
    validate_public_url(current)
    return current


def _format_sec(sec: float | int) -> str:
    s = max(0, int(round(float(sec))))
    m, r = divmod(s, 60)
    return f"{m:02d}:{r:02d}"


def _clean_text(text: str) -> str:
    return re.sub(r"\s+", " ", (text or "").strip())


# ============================================================================
# 3. B 站公开视频全要素抓取（元信息 + 官方字幕 + 高赞热评 + 标签 + 时间轴弹幕）
# ============================================================================


def _parse_danmaku_xml(xml_text: str, duration_sec: int) -> dict[str, Any]:
    """Parse Bilibili danmaku XML into timeline density peaks and opening/climax/ending quotes."""
    if not xml_text or "<d " not in xml_text:
        return {"total_count": 0, "peak_sec": None, "opening_samples": [], "peak_samples": [], "ending_samples": []}
    try:
        root = ET.fromstring(xml_text)
    except ET.ParseError:
        return {"total_count": 0, "peak_sec": None, "opening_samples": [], "peak_samples": [], "ending_samples": []}

    entries: list[tuple[float, str]] = []
    for elem in root.findall("d"):
        p_attr = elem.attrib.get("p", "")
        text = _clean_text(elem.text or "")
        if not p_attr or not text or len(text) < 2:
            continue
        try:
            ts = float(p_attr.split(",", 1)[0])
        except ValueError:
            continue
        entries.append((ts, text[:48]))

    if not entries:
        return {"total_count": 0, "peak_sec": None, "opening_samples": [], "peak_samples": [], "ending_samples": []}

    dur = max(duration_sec or 60, int(max(ts for ts, _ in entries)) + 1)
    bucket_size = max(5, min(15, dur // 12))
    buckets: dict[int, list[str]] = {}
    for ts, txt in entries:
        b_idx = int(ts // bucket_size)
        buckets.setdefault(b_idx, []).append(txt)

    # Opening (first 12s or 15% of video)
    open_cutoff = min(15.0, max(5.0, dur * 0.12))
    opening = [txt for ts, txt in sorted(entries, key=lambda x: x[0]) if ts <= open_cutoff][:6]

    # Peak density bucket (skip bucket 0 if other buckets exist so we catch mid-video climax)
    non_opening_buckets = {k: v for k, v in buckets.items() if k * bucket_size >= open_cutoff}
    target_buckets = non_opening_buckets or buckets
    peak_bucket = max(target_buckets.items(), key=lambda kv: len(kv[1]))
    peak_sec = peak_bucket[0] * bucket_size
    peak_samples = list(dict.fromkeys(peak_bucket[1]))[:6]

    # Ending (last 20% of video)
    end_start = max(open_cutoff, dur * 0.78)
    ending = [txt for ts, txt in sorted(entries, key=lambda x: x[0]) if ts >= end_start][:6]

    return {
        "total_count": len(entries),
        "peak_sec": peak_sec,
        "peak_time": _format_sec(peak_sec),
        "peak_density": len(peak_bucket[1]),
        "opening_samples": list(dict.fromkeys(opening))[:4],
        "peak_samples": peak_samples[:4],
        "ending_samples": list(dict.fromkeys(ending))[:4],
    }


async def _fetch_bilibili_subtitle_segments(
    client: httpx.AsyncClient,
    bvid: str,
    cid: int,
    view_subtitles: list[dict[str, Any]],
) -> tuple[list[dict[str, Any]], str]:
    """Try official/CC subtitle endpoints on Bilibili without bypassing any auth gate."""
    candidates: list[dict[str, Any]] = []
    for endpoint in (
        f"https://api.bilibili.com/x/player/v2?bvid={bvid}&cid={cid}",
        f"https://api.bilibili.com/x/player/wbi/v2?bvid={bvid}&cid={cid}",
    ):
        try:
            resp = await client.get(endpoint, headers=_BILI_HEADERS, timeout=6.0)
            if resp.status_code == 200:
                payload = resp.json()
                subs = ((payload.get("data") or {}).get("subtitle") or {}).get("subtitles") or []
                if subs:
                    candidates.extend(subs)
                    break
        except Exception:
            continue

    if not candidates and view_subtitles:
        candidates.extend(view_subtitles)

    if not candidates:
        return [], ""

    # Prefer zh-CN / zh / ai-zh tracks
    def _rank_track(sub: dict[str, Any]) -> int:
        lan = str(sub.get("lan") or "").lower()
        if lan in ("zh-cn", "zh-hans"):
            return 0
        if "zh" in lan:
            return 1
        return 2

    candidates.sort(key=_rank_track)
    for track in candidates:
        sub_url = str(track.get("subtitle_url") or "").strip()
        if not sub_url:
            continue
        if sub_url.startswith("//"):
            sub_url = "https:" + sub_url
        try:
            if not _is_trusted_bili_subtitle_url(sub_url):
                validate_public_url(sub_url)
            sresp = await client.get(sub_url, headers=_BILI_HEADERS, timeout=8.0)
            if sresp.status_code != 200:
                continue
            sdata = sresp.json()
            body = sdata.get("body") or []
            segments: list[dict[str, Any]] = []
            for row in body:
                txt = _clean_text(str(row.get("content") or ""))
                if not txt:
                    continue
                segments.append(
                    {
                        "start_sec": round(float(row.get("from", 0.0)), 2),
                        "end_sec": round(float(row.get("to", 0.0)), 2),
                        "text": txt,
                    }
                )
            if segments:
                lan_doc = str(track.get("lan_doc") or track.get("lan") or "官方字幕")
                return segments, lan_doc
        except Exception:
            continue

    return [], ""


async def fetch_bilibili_video_bundle(url: str, timeout: float = 10.0) -> dict[str, Any]:
    """Fetch complete public metadata, subtitles, hot comments, tags, follower stats & danmaku for a Bilibili video."""
    resolved_url = url.strip()
    bvid, avid = extract_bilibili_ids(resolved_url)
    if not bvid and not avid:
        resolved_url = await resolve_short_redirect_safely(resolved_url, timeout=timeout)
        bvid, avid = extract_bilibili_ids(resolved_url)
    if not bvid and not avid:
        raise ValueError("未能从链接中识别 B 站 BV/AV 号，请确认粘贴的是完整的 B 站视频链接。")

    view_params = f"bvid={bvid}" if bvid else f"aid={avid}"
    view_url = f"https://api.bilibili.com/x/web-interface/view?{view_params}"

    async with httpx.AsyncClient(timeout=timeout) as client:
        resp = await client.get(view_url, headers=_BILI_HEADERS)
        resp.raise_for_status()
        payload = resp.json()
        if payload.get("code") != 0 or not payload.get("data"):
            msg = str(payload.get("message") or "视频不存在或暂无法公开访问")
            raise ValueError(f"B 站视频信息获取失败：{msg}")

        data = payload["data"]
        bvid = str(data.get("bvid") or bvid or "")
        aid = int(data.get("aid") or 0)
        cid = int(data.get("cid") or 0)
        title = _clean_text(str(data.get("title") or ""))
        desc = _clean_text(str(data.get("desc") or ""))
        if desc in ("-", "--"):
            desc = ""
        duration_sec = int(data.get("duration") or 0)
        tname = _clean_text(str(data.get("tname") or ""))
        owner = data.get("owner") or {}
        author_name = _clean_text(str(owner.get("name") or ""))
        mid = owner.get("mid")
        cover_url = _normalize_image_url(data.get("pic"))
        stat = data.get("stat") or {}
        pages = [
            {"page": p.get("page"), "part": _clean_text(str(p.get("part") or "")), "duration": p.get("duration")}
            for p in (data.get("pages") or [])[:10]
            if _clean_text(str(p.get("part") or ""))
        ]
        view_subs = ((data.get("subtitle") or {}).get("list")) or []

        async def _get_replies() -> list[dict[str, Any]]:
            if not aid:
                return []
            try:
                r = await client.get(
                    f"https://api.bilibili.com/x/v2/reply?type=1&oid={aid}&sort=2&ps=8",
                    headers=_BILI_HEADERS,
                    timeout=5.0,
                )
                if r.status_code != 200:
                    return []
                rp = r.json()
                if rp.get("code") != 0:
                    return []
                out: list[dict[str, Any]] = []
                for rep in ((rp.get("data") or {}).get("replies") or [])[:8]:
                    msg = _clean_text(str((rep.get("content") or {}).get("message") or ""))
                    if not msg:
                        continue
                    out.append(
                        {
                            "text": msg[:200],
                            "likes": int(rep.get("like") or 0),
                            "author": _clean_text(str((rep.get("member") or {}).get("uname") or ""))[:28],
                        }
                    )
                return out
            except Exception:
                return []

        async def _get_tags() -> list[str]:
            try:
                tr = await client.get(
                    f"https://api.bilibili.com/x/tag/archive/tags?bvid={bvid}",
                    headers=_BILI_HEADERS,
                    timeout=4.5,
                )
                if tr.status_code != 200:
                    return []
                tp = tr.json()
                return [
                    _clean_text(str(x.get("tag_name") or ""))
                    for x in (tp.get("data") or [])[:10]
                    if _clean_text(str(x.get("tag_name") or ""))
                ]
            except Exception:
                return []

        async def _get_followers() -> int | None:
            if not mid:
                return None
            try:
                fr = await client.get(
                    f"https://api.bilibili.com/x/relation/stat?vmid={mid}",
                    headers=_BILI_HEADERS,
                    timeout=4.0,
                )
                if fr.status_code != 200:
                    return None
                fp = fr.json()
                if fp.get("code") == 0:
                    fans = (fp.get("data") or {}).get("follower")
                    return int(fans) if isinstance(fans, int) else None
            except Exception:
                return None
            return None

        async def _get_danmaku() -> dict[str, Any]:
            if not cid:
                return {"total_count": 0, "peak_sec": None, "opening_samples": [], "peak_samples": [], "ending_samples": []}
            try:
                dr = await client.get(
                    f"https://comment.bilibili.com/{cid}.xml",
                    headers=_BILI_HEADERS,
                    timeout=5.0,
                )
                if dr.status_code == 200:
                    return _parse_danmaku_xml(dr.text, duration_sec)
            except Exception:
                pass
            return {"total_count": 0, "peak_sec": None, "opening_samples": [], "peak_samples": [], "ending_samples": []}

        sub_res, hot_comments, tags, follower_count, danmaku = await asyncio.gather(
            _fetch_bilibili_subtitle_segments(client, bvid, cid, view_subs),
            _get_replies(),
            _get_tags(),
            _get_followers(),
            _get_danmaku(),
        )
        segments, subtitle_track_label = sub_res

    engagement_ratio, low_follower_hit = _compute_bilibili_engagement_and_hit(
        stat, "", follower_count=follower_count
    )

    canonical_url = f"https://www.bilibili.com/video/{bvid}" if bvid else resolved_url
    return {
        "platform": "B站",
        "url": canonical_url,
        "title": title or f"B站视频 {bvid}",
        "author_name": author_name,
        "cover_url": cover_url,
        "duration_sec": duration_sec or None,
        "description": desc,
        "category_tag": tname,
        "tags": tags,
        "pages": pages,
        "hot_comments": hot_comments,
        "danmaku": danmaku,
        "segments": segments,
        "subtitle_track_label": subtitle_track_label,
        "stats": {
            "bvid": bvid,
            "aid": aid,
            "cid": cid,
            "views": stat.get("view"),
            "views_text": _format_cn_count(stat.get("view"), "播放"),
            "likes": stat.get("like"),
            "coins": stat.get("coin"),
            "favorites": stat.get("favorite"),
            "replies": stat.get("reply"),
            "danmaku_count": stat.get("danmaku"),
            "follower_count": follower_count,
            "engagement_ratio": engagement_ratio,
            "low_follower_hit": low_follower_hit,
        },
    }


# ============================================================================
# 4. 抖音 / 小红书 / 通用公开网页元数据与正文提取（严格合规、不绕登录墙）
# ============================================================================


async def fetch_public_page_video_bundle(
    url: str,
    platform: str,
    share_text: str = "",
    timeout: float = 8.0,
) -> dict[str, Any]:
    """Fetch public OpenGraph & visible text for Douyin / Xiaohongshu / web pages with SSRF guard."""
    title = ""
    author_name = ""
    cover_url = ""
    description = ""
    body_text = ""
    final_url = url.strip()
    fetch_warning = ""

    try:
        fetched = await safe_fetch_public_text(final_url, timeout=timeout)
        final_url = fetched["final_url"]
        html = fetched["text"]
        soup = BeautifulSoup(html, "html.parser")

        def _meta(prop: str) -> str:
            tag = soup.find("meta", attrs={"property": prop}) or soup.find("meta", attrs={"name": prop})
            if tag and tag.get("content"):
                return _clean_text(str(tag.get("content")))
            return ""

        title = _meta("og:title") or _meta("twitter:title") or (
            _clean_text(soup.title.get_text(" ")) if soup.title else ""
        )
        description = _meta("og:description") or _meta("description")
        cover_url = _normalize_image_url(_meta("og:image") or _meta("twitter:image"))
        author_name = _meta("author") or _meta("og:article:author")

        # Try JSON-LD structured content if present
        for script in soup.find_all("script", attrs={"type": "application/ld+json"}):
            try:
                ld = json.loads(script.get_text() or "{}")
                if isinstance(ld, list) and ld:
                    ld = ld[0]
                if isinstance(ld, dict):
                    if not title and ld.get("name"):
                        title = _clean_text(str(ld.get("name")))
                    if not description and ld.get("description"):
                        description = _clean_text(str(ld.get("description")))
                    if not author_name and isinstance(ld.get("author"), dict):
                        author_name = _clean_text(str(ld["author"].get("name") or ""))
                    if not cover_url and ld.get("thumbnailUrl"):
                        thumb = ld["thumbnailUrl"]
                        cover_url = _normalize_image_url(thumb[0] if isinstance(thumb, list) and thumb else thumb)
            except Exception:
                continue

        # Extract readable paragraphs (skip login/captcha boilerplate)
        for bad in soup(["script", "style", "noscript", "header", "footer", "nav"]):
            bad.decompose()
        main_el = soup.find("article") or soup.find("main") or soup.body
        if main_el:
            paras = [
                _clean_text(p.get_text(" "))
                for p in main_el.find_all(["p", "h1", "h2", "h3", "li"])
                if len(_clean_text(p.get_text(" "))) >= 12
            ]
            body_text = "\n".join(dict.fromkeys(paras[:30]))[:4000]

        # Detect login wall / anti-bot shell gracefully (never bypass)
        gate_cues = ("验证码", "扫码登录", "请先登录", "安全验证", "打开抖音", "打开小红书APP")
        if (not body_text or any(c in title for c in gate_cues)) and platform in ("抖音", "小红书"):
            fetch_warning = (
                f"{platform}网页端对未登录访客仅开放基础标题/分享信息（不绕过登录验证）。"
                "建议把该视频的口播文案或笔记正文贴入下方「手动补充文案」，即可一键提纯并拆出完整时间轴骨架。"
            )
    except SSRFBlockedError:
        raise
    except Exception as exc:
        fetch_warning = (
            f"该公开链接暂未能直接拉取完整正文（{str(exc)[:80]}）。"
            "已保留链接与分享文字，你也可以直接粘贴口播文案/笔记正文立即拆解骨架。"
        )

    # Clean noisy generic titles when share_text has a better title
    if share_text and (not title or title in ("抖音", "小红书", "验证码", "抖音-记录美好生活")):
        cleaned_share = re.sub(r"复制此链接.*|打开抖音.*|小红书.*", "", share_text).strip(" ：:|/-")
        if cleaned_share:
            title = cleaned_share[:90]

    combined_text = body_text or description or share_text
    return {
        "platform": platform,
        "url": final_url,
        "title": title or f"{platform}对标视频",
        "author_name": author_name,
        "cover_url": cover_url,
        "duration_sec": None,
        "description": description or share_text,
        "category_tag": platform,
        "tags": [platform],
        "pages": [],
        "hot_comments": [],
        "danmaku": {"total_count": 0, "peak_sec": None, "opening_samples": [], "peak_samples": [], "ending_samples": []},
        "segments": [],
        "subtitle_track_label": "",
        "page_text": combined_text,
        "fetch_warning": fetch_warning,
        "stats": {},
    }


# ============================================================================
# 5. 可选本地 Whisper 语音转写 & FFmpeg 等间隔抽帧拼图（缺依赖时自动安全跳过）
# ============================================================================


def _run_local_whisper_asr_sync(url: str, caps: dict[str, Any]) -> list[dict[str, Any]]:
    """Run local yt-dlp + faster-whisper/whisper audio transcription when installed."""
    if not caps.get("can_asr") or not url:
        return []
    validate_public_url(url)
    with tempfile.TemporaryDirectory(prefix="ks_asr_") as tmpdir:
        audio_tpl = str(Path(tmpdir) / "audio.%(ext)s")
        ytdlp_bin = shutil.which("yt-dlp")
        cmd = (
            [ytdlp_bin, "-x", "--audio-format", "mp3", "--no-playlist", "-o", audio_tpl, url]
            if ytdlp_bin
            else ["python", "-m", "yt_dlp", "-x", "--audio-format", "mp3", "--no-playlist", "-o", audio_tpl, url]
        )
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=120, check=False)
        if proc.returncode != 0:
            return []
        audio_files = list(Path(tmpdir).glob("audio.*"))
        if not audio_files:
            return []
        audio_path = str(audio_files[0])

        segments: list[dict[str, Any]] = []
        if caps.get("whisper_backend") == "faster-whisper":
            from faster_whisper import WhisperModel  # type: ignore

            model = WhisperModel("tiny", device="cpu", compute_type="int8")
            seg_iter, _info = model.transcribe(audio_path, language="zh")
            for seg in seg_iter:
                txt = _clean_text(seg.text)
                if txt:
                    segments.append(
                        {"start_sec": round(float(seg.start), 2), "end_sec": round(float(seg.end), 2), "text": txt}
                    )
        elif caps.get("whisper_backend") == "whisper":
            import whisper  # type: ignore

            model = whisper.load_model("tiny")
            res = model.transcribe(audio_path, language="zh")
            for seg in res.get("segments") or []:
                txt = _clean_text(str(seg.get("text") or ""))
                if txt:
                    segments.append(
                        {"start_sec": round(float(seg.get("start", 0)), 2), "end_sec": round(float(seg.get("end", 0)), 2), "text": txt}
                    )
        return segments


def _run_ffmpeg_keyframe_grid_sync(url: str, ref_id: str, duration_sec: int | None, caps: dict[str, Any]) -> str:
    """Extract 6 evenly spaced keyframes and stitch into a 3x2 contact sheet when ffmpeg + yt-dlp exist."""
    if not caps.get("can_keyframes") or not url:
        return ""
    validate_public_url(url)
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        return ""

    KEYFRAME_DIR.mkdir(parents=True, exist_ok=True)
    out_path = KEYFRAME_DIR / f"{ref_id}_grid.jpg"
    with tempfile.TemporaryDirectory(prefix="ks_kf_") as tmpdir:
        vid_tpl = str(Path(tmpdir) / "video.%(ext)s")
        ytdlp_bin = shutil.which("yt-dlp")
        dl_cmd = (
            [ytdlp_bin, "-f", "worstvideo[ext=mp4]/worst[ext=mp4]/worst", "--no-playlist", "-o", vid_tpl, url]
            if ytdlp_bin
            else ["python", "-m", "yt_dlp", "-f", "worstvideo[ext=mp4]/worst[ext=mp4]/worst", "--no-playlist", "-o", vid_tpl, url]
        )
        dl = subprocess.run(dl_cmd, capture_output=True, text=True, timeout=90, check=False)
        if dl.returncode != 0:
            return ""
        vids = list(Path(tmpdir).glob("video.*"))
        if not vids:
            return ""
        dur = max(12, int(duration_sec or 60))
        interval = max(2.0, dur / 6.0)
        vf = f"fps=1/{interval:.2f},scale=360:-1,tile=3x2:padding=6:color=black"
        ff_cmd = [
            ffmpeg_bin,
            "-y",
            "-i",
            str(vids[0]),
            "-vf",
            vf,
            "-frames:v",
            "1",
            "-q:v",
            "3",
            str(out_path),
        ]
        ff = subprocess.run(ff_cmd, capture_output=True, text=True, timeout=60, check=False)
        if ff.returncode == 0 and out_path.exists():
            return f"data/video_keyframes/{out_path.name}"
    return ""


# ============================================================================
# 6. 爆款骨架结构化拆解引擎（0~3s 钩子 / 情绪拉扯 / 反转干货 / 结尾互动 / 景别与语气）
# ============================================================================


def _split_sentences(text: str) -> list[str]:
    if not text:
        return []
    raw_parts = re.split(r"[。！？!?；;\n]+", text)
    return [_clean_text(p) for p in raw_parts if len(_clean_text(p)) >= 4]


def _classify_hook_type(first_line: str, title: str) -> tuple[str, str]:
    sample = f"{first_line} {title}"
    if any(k in sample for k in ("？", "?", "为什么", "你知道", "凭什么", "怎么", "难道", "敢不敢")):
        return "痛点直问 / 反问破冰", "开篇不寒暄，直接抛出观众正在困惑或有代入感的问题，前 3 秒把目标人群一把抓进画面。"
    if re.search(r"\d+\s*(元|块|万|小时|分钟|天|个|步|招|倍|%|岁)", sample):
        return "反常识数字 / 利益直给", "用具体可感知的数字建立信息落差与量化承诺，让观众立刻明白看完能省多少钱或避什么坑。"
    if any(k in sample for k in ("千万别", "别再", "坑", "后悔", "踩雷", "劝退", "真相", "居然", "竟然", "没想到")):
        return "避坑警示 / 认知反差", "利用损失厌恶与反常识落差打断划走冲动，制造“不看可能吃亏”的紧迫感。"
    if any(k in sample for k in ("我", "亲测", "实测", "一天", "挑战", "体验", "县城", "打工人", "学生")):
        return "第一人称场景代入", "用鲜活具体的普通人处境切入，自带低门槛亲近感与故事悬念。"
    return "高信息密度结论前置", "前 3 秒先亮出核心看点或最终画面结果，再回头拆过程，降低观众耐心流失。"


def _detect_spoken_tone(sentences: list[str], title: str, platform: str) -> dict[str, Any]:
    joined = " ".join(sentences) or title
    avg_len = round(sum(len(s) for s in sentences) / len(sentences), 1) if sentences else float(min(24, max(10, len(title))))
    exclam_count = joined.count("！") + joined.count("!")
    quest_count = joined.count("？") + joined.count("?")
    first_person = sum(joined.count(w) for w in ("我", "咱们", "咱"))
    second_person = sum(joined.count(w) for w in ("你", "大家", "打工人", "宝子", "兄弟"))

    pace = "短促紧凑（高信息密度，适合快剪口播）" if avg_len <= 16 else (
        "中速叙事（夹叙夹议，留有呼吸感）" if avg_len <= 28 else "深度拆解（长句解释偏多，适合 B 站中长视频）"
    )
    if second_person >= first_person and quest_count >= 1:
        perspective = "面对面第二人称对话感（“你”字拉近距离）"
    elif first_person >= 2:
        perspective = "第一人称亲历分享感（自带真实信任背书）"
    else:
        perspective = "冷静观察者 / 拆解旁白视角"

    emotion = "情绪张力强、重音反问多" if (exclam_count + quest_count) >= 3 else (
        "克制犀利、靠事实与数字反差发力" if re.search(r"\d+", joined) else "轻松吐槽、生活化拉家常"
    )
    est_rate = "约 4.2~4.8 字/秒" if platform == "抖音" else ("约 3.8~4.3 字/秒" if platform == "小红书" else "约 3.5~4.2 字/秒")

    return {
        "summary": f"{pace}；{perspective}；{emotion}（建议语速 {est_rate}）。",
        "avg_sentence_chars": avg_len,
        "pace_label": pace,
        "perspective": perspective,
        "recommended_speed": est_rate,
    }


def _detect_camera_rhythm(duration_sec: int | None, platform: str, segment_count: int) -> str:
    dur = duration_sec or (55 if platform == "抖音" else 180 if platform == "B站" else 60)
    if dur <= 65 or platform == "抖音":
        return "快节奏切镜（每 2.5~4 秒换景别或插 B-roll/花字）：开场特写/动作起手 → 中景半身口播 → 特写证据/录屏对比 → 结尾定格互动提问。"
    if platform == "小红书":
        return "图文/清单元件节奏（每 4~6 秒一个可截图定格页）：首帧强对比封面图 → 3~5 张要点卡片逐条展开 → 结尾清单汇总方便收藏。"
    if dur >= 240:
        return f"B 站章节式多景别节奏（全片约 {_format_sec(dur)}，每 30~45 秒设一个情绪/信息小高潮）：开篇高能预告切片 → 桌面/实景分章节推进 → 弹幕吐槽互动梗穿插 → 总结三连引导。"
    return f"中视频双景别切换节奏（全片约 {_format_sec(dur)}，约 {max(4, min(12, segment_count or 6))} 组画面拍点）：中景讲述 + 关键证据特写/分屏对照交替推进。"


def analyze_video_skeleton(
    *,
    title: str,
    platform: str,
    duration_sec: int | None,
    transcript_text: str,
    segments: list[dict[str, Any]],
    description: str = "",
    hot_comments: list[dict[str, Any]] | None = None,
    danmaku: dict[str, Any] | None = None,
    tags: list[str] | None = None,
    stats: dict[str, Any] | None = None,
    transcript_source: str = "description_and_comments",
) -> dict[str, Any]:
    """
    Structured viral video skeleton analyzer:
    Extracts 0~3s hook, emotion/pain tension, core value/twist, ending CTA,
    timeline beats, camera rhythm, spoken tone & reusable adaptation suggestions.
    """
    comments = hot_comments or []
    dm = danmaku or {}
    tag_list = tags or []
    st = stats or {}
    dur = int(duration_sec or (60 if platform in ("抖音", "小红书") else 180))

    has_real_transcript = transcript_source in ("bilibili_subtitle", "whisper_asr", "manual_paste", "page_content") and len(
        transcript_text.strip()
    ) >= 24
    sentences = _split_sentences(transcript_text) if has_real_transcript else _split_sentences(description)

    # 1. 0~3s Golden Hook
    if segments:
        hook_segs = [s["text"] for s in segments if float(s.get("start_sec", 0)) <= 6.0][:3]
        hook_line = "，".join(hook_segs) if hook_segs else segments[0]["text"]
    elif sentences:
        hook_line = sentences[0]
    else:
        hook_line = title

    hook_type, hook_why = _classify_hook_type(hook_line, title)
    hook_0_3s = {
        "time_range": "00:00 - 00:03",
        "type": hook_type,
        "original_line": hook_line[:110],
        "summary": f"采用「{hook_type}」起手，直接抛出「{hook_line[:44]}」锁定注意力。",
        "why_it_works": hook_why,
    }

    # 2. Emotion / Pain Tension Section
    tension_start = 4
    tension_end = max(12, int(dur * 0.35))
    if segments and len(segments) >= 4:
        mid_lo = max(1, len(segments) // 8)
        mid_hi = max(mid_lo + 1, int(len(segments) * 0.38))
        tension_quote = "，".join(s["text"] for s in segments[mid_lo : min(mid_hi, mid_lo + 3)])
        tension_start = int(segments[mid_lo].get("start_sec", 4))
        tension_end = int(segments[min(mid_hi, len(segments) - 1)].get("end_sec", tension_end))
    elif len(sentences) >= 3:
        tension_quote = "；".join(sentences[1:3])
    elif comments:
        tension_quote = f"观众核心痛点/共鸣集中在热评：「{comments[0]['text'][:60]}」"
    elif dm.get("opening_samples"):
        tension_quote = f"开场弹幕高频共鸣：「{' / '.join(dm['opening_samples'][:2])}」"
    else:
        tension_quote = f"围绕「{title[:30]}」铺开常见误区与现实反差，先让观众点头产生代入感。"

    tension_section = {
        "time_range": f"{_format_sec(tension_start)} - {_format_sec(tension_end)}",
        "summary": f"通过具体生活/场景痛点把观众情绪拉紧：{tension_quote[:115]}",
        "emotion_arc": "好奇停顿 → 痛点刺痛/共鸣点头 → 期待给出答案",
    }

    # 3. Core Value / Twist Point
    twist_cues = ("但是", "其实", "结果", "没想到", "真相", "反转", "关键", "核心", "第一步", "正确", "原来", "反而")
    twist_start = tension_end
    twist_end = max(twist_start + 10, int(dur * 0.78))
    twist_line = ""
    if segments and len(segments) >= 5:
        middle_segs = segments[int(len(segments) * 0.3) : int(len(segments) * 0.85)]
        matched_seg = next((s for s in middle_segs if any(c in s["text"] for c in twist_cues)), None)
        if matched_seg:
            twist_start = int(matched_seg.get("start_sec", twist_start))
            twist_line = matched_seg["text"]
        elif middle_segs:
            pick = middle_segs[len(middle_segs) // 2]
            twist_start = int(pick.get("start_sec", twist_start))
            twist_line = pick["text"]
    elif len(sentences) >= 3:
        mid_sents = sentences[1:-1] or sentences
        twist_line = next((s for s in mid_sents if any(c in s for c in twist_cues)), mid_sents[len(mid_sents) // 2])
    elif dm.get("peak_sec") is not None:
        twist_start = int(dm["peak_sec"])
        twist_end = min(dur, twist_start + max(15, dur // 5))
        peak_dm_txt = " / ".join(dm.get("peak_samples") or [])
        twist_line = f"{_format_sec(twist_start)} 处弹幕密度爆发（{dm.get('peak_density', 0)}条集中互动）：「{peak_dm_txt[:70]}」"
    else:
        twist_line = f"在视频中后段集中释放「{title[:30]}」的核心实证/反差真相，兑现开头承诺。"

    core_twist = {
        "time_range": f"{_format_sec(twist_start)} - {_format_sec(twist_end)}",
        "summary": twist_line[:130],
        "twist_mechanism": "先立常规认知再给实测/反转证据，制造“原来如此”的爽感与收藏动机。",
    }

    # 4. Ending Interactive Hook / CTA
    cta_cues = ("评论区", "留言", "点赞", "关注", "收藏", "三连", "下期", "你们", "觉得", "报个", "打在公屏", "扣")
    cta_start = max(twist_end, int(dur * 0.8))
    cta_line = ""
    if segments and len(segments) >= 3:
        tail_segs = segments[-max(3, len(segments) // 6) :]
        matched_cta = next((s for s in reversed(tail_segs) if any(c in s["text"] for c in cta_cues)), tail_segs[-1])
        cta_start = int(matched_cta.get("start_sec", cta_start))
        cta_line = matched_cta["text"]
    elif sentences:
        cta_line = next((s for s in reversed(sentences[-3:]) if any(c in s for c in cta_cues)), sentences[-1])
    elif comments:
        cta_line = f"热评区围绕「{comments[0]['text'][:48]}」展开激烈讨论，天然具备评论区站队/接梗话题。"
    else:
        cta_line = "收尾快速收束观点，并抛出低门槛二选一/报现状问题撬动评论区互动。"

    ending_cta = {
        "time_range": f"{_format_sec(cta_start)} - {_format_sec(dur)}",
        "summary": cta_line[:120],
        "interaction_hook": "用具体问题或观点反差触发观众表达欲，顺带预告下期延续关注理由。",
    }

    # 5. Full Timeline Beats
    timeline_beats = [
        {
            "time_range": hook_0_3s["time_range"],
            "stage": "hook",
            "label": "0~3s 黄金钩子",
            "camera_rhythm": "特写/强视觉动作起手，大号屏幕关键词同步弹出",
            "summary": hook_0_3s["summary"],
            "key_line": hook_0_3s["original_line"],
        },
        {
            "time_range": tension_section["time_range"],
            "stage": "tension",
            "label": "情绪 / 痛点拉扯",
            "camera_rhythm": "中景切近景，配合生活痛点对比画面拉近距离",
            "summary": tension_section["summary"],
            "key_line": tension_quote[:90],
        },
        {
            "time_range": core_twist["time_range"],
            "stage": "twist",
            "label": "核心干货 / 反转爆点",
            "camera_rhythm": "画面切实证细节 / 录屏 / 对比图，节奏提速强化爽点",
            "summary": core_twist["summary"],
            "key_line": twist_line[:90],
        },
        {
            "time_range": ending_cta["time_range"],
            "stage": "cta",
            "label": "结尾互动钩子",
            "camera_rhythm": "回到人物定格或清单汇总帧，停留 2 秒留出评论与收藏空间",
            "summary": ending_cta["summary"],
            "key_line": cta_line[:90],
        },
    ]

    spoken_tone = _detect_spoken_tone(sentences, title, platform)
    camera_rhythm = _detect_camera_rhythm(dur, platform, len(segments))

    # Build crisp style tags for SourceNode
    style_tags: list[str] = [hook_type.split(" / ")[0]]
    if st.get("low_follower_hit"):
        style_tags.append("低粉爆款")
    if dur <= 65:
        style_tags.append("短平快节奏")
    elif dur >= 240:
        style_tags.append("章节深拆")
    else:
        style_tags.append("中速反转")
    style_tags.append("情绪共鸣" if comments else "干货清单")
    for t in tag_list[:2]:
        if t and t not in style_tags and len(t) <= 10:
            style_tags.append(t)
    style_tags = style_tags[:6]

    formula = f"[{hook_type.split(' / ')[0]}] → [痛点代入拉扯] → [实证/认知反转] → [评论区低门槛接梗]"

    short_topic = title[:24]
    adaptation_suggestions = [
        {
            "angle": "同骨架跨行业套壳（职场/生活日常）",
            "example_title": f"套用「{hook_type.split(' / ')[0]}」骨架：把《{short_topic}》的反转节奏搬到你的真实业务/避坑场景",
            "hook_template": f"保留前 3 秒「{hook_type.split(' / ')[0]}」句式，把原视频主角换成你的目标受众，直接亮出反差数字或血泪教训。",
        },
        {
            "angle": "评论区高赞共鸣反切",
            "example_title": (
                f"借高赞吐槽「{comments[0]['text'][:22]}」拍一条反转回应"
                if comments
                else f"针对「{short_topic}」观众最容易忽略的隐性代价做一条清醒避坑"
            ),
            "hook_template": "第 1 镜直接复述观众真实吐槽，第 2~3 镜给可复现的 3 步解法，结尾反问观众现状。",
        },
        {
            "angle": "小红书/抖音跨平台浓缩版",
            "example_title": "把原视频浓缩成 45 秒 4 镜高完播版（或 6 张干货收藏图卡）",
            "hook_template": "砍掉铺垫，保留原片最高能的反转节点作为第 1 镜预告，中段按 1-2-3 编号快速交付。",
        },
    ]

    analysis_note = (
        "已基于提取到的完整逐字稿/时间轴字幕完成逐段爆款骨架拆解。"
        if has_real_transcript
        else "当前视频未提供免登录官方字幕且本机未启用 Whisper 转写，已自动融合封面、完整简介、高赞热评与时间轴弹幕高能点完成骨架拆解；你随时可粘贴口播文案一键重拆。"
    )

    return {
        "hook_0_3s": hook_0_3s,
        "tension_section": tension_section,
        "core_twist": core_twist,
        "ending_cta": ending_cta,
        "timeline_beats": timeline_beats,
        "camera_rhythm": camera_rhythm,
        "spoken_tone": spoken_tone,
        "style_tags": style_tags,
        "reusable_skeleton_formula": formula,
        "adaptation_suggestions": adaptation_suggestions,
        "analysis_mode": "transcript_structured" if has_real_transcript else "metadata_danmaku_structured",
        "analysis_note": analysis_note,
    }


# ============================================================================
# 7. 主流程：一键提文案 + 抽帧 + 拆骨架 + 持久化到 video_references
# ============================================================================


def _build_pure_transcript_from_segments(segments: list[dict[str, Any]]) -> str:
    if not segments:
        return ""
    lines: list[str] = []
    buf: list[str] = []
    for seg in segments:
        txt = _clean_text(str(seg.get("text") or ""))
        if not txt:
            continue
        buf.append(txt)
        if len("".join(buf)) >= 48 or txt.endswith(("。", "！", "？", "!", "?")):
            lines.append("，".join(buf))
            buf = []
    if buf:
        lines.append("，".join(buf))
    return "\n".join(lines)


def _build_fallback_copyable_text(bundle: dict[str, Any]) -> str:
    """Build clean copyable structured brief when direct subtitles/ASR are unavailable."""
    parts: list[str] = []
    if bundle.get("title"):
        parts.append(f"【标题】{bundle['title']}")
    if bundle.get("description"):
        parts.append(f"【简介/正文】\n{bundle['description']}")
    elif bundle.get("page_text"):
        parts.append(f"【页面摘录】\n{bundle['page_text'][:1800]}")
    pages = bundle.get("pages") or []
    if len(pages) > 1:
        parts.append("【分P章节】" + " / ".join(f"P{p['page']} {p['part']}" for p in pages[:6]))
    dm = bundle.get("danmaku") or {}
    if dm.get("peak_samples"):
        parts.append(f"【弹幕高能时刻 {dm.get('peak_time', '')}】" + "；".join(dm["peak_samples"][:3]))
    comments = bundle.get("hot_comments") or []
    if comments:
        c_lines = [f"- ({c.get('likes', 0)}赞) {c['text']}" for c in comments[:5]]
        parts.append("【高赞热评共鸣】\n" + "\n".join(c_lines))
    return "\n\n".join(parts).strip()


async def extract_and_analyze_video(
    db: Session,
    project_id: str,
    *,
    raw_url: str = "",
    manual_transcript: str = "",
    title_override: str = "",
    platform_hint: str = "",
    enable_asr: bool = True,
    extract_keyframes: bool = True,
    save_to_library: bool = True,
) -> VideoReference:
    """
    End-to-end extraction pipeline:
    1. Parse URL / share text / manual transcript
    2. Fetch Bilibili public view + official subtitles + hot comments + tags + danmaku (or public OG/text)
    3. Fallback to local Whisper ASR + FFmpeg keyframe contact-sheet when installed (graceful guide when missing)
    4. Analyze 4-stage viral skeleton & persist into `video_references`
    """
    caps = detect_media_capabilities()
    extracted_url, share_text = extract_url_and_share_text(raw_url)
    manual_clean = (manual_transcript or "").strip()

    if not extracted_url and not manual_clean and not share_text:
        raise ValueError("请粘贴一条视频链接（支持 B站/抖音/小红书）或直接输入口播文案。")

    platform = detect_video_platform(extracted_url, fallback=platform_hint or ("其他" if extracted_url else "抖音"))
    bundle: dict[str, Any]
    warnings: list[str] = []

    if extracted_url:
        if platform == "B站":
            bundle = await fetch_bilibili_video_bundle(extracted_url)
        else:
            bundle = await fetch_public_page_video_bundle(extracted_url, platform=platform, share_text=share_text)
            if bundle.get("fetch_warning"):
                warnings.append(str(bundle["fetch_warning"]))
    else:
        raw_text_for_title = (title_override or share_text or manual_clean).splitlines()[0][:60]
        bundle = {
            "platform": platform_hint or "抖音",
            "url": "",
            "title": raw_text_for_title or "手动口播对标文案",
            "author_name": "",
            "cover_url": "",
            "duration_sec": max(15, min(300, int(len(manual_clean or share_text) / 4.2))) if (manual_clean or share_text) else None,
            "description": "",
            "category_tag": platform_hint or "口播文案",
            "tags": [],
            "pages": [],
            "hot_comments": [],
            "danmaku": {},
            "segments": [],
            "subtitle_track_label": "",
            "stats": {},
        }

    # Resolve transcript priority:
    # 1) Manual transcript (if user explicitly pasted/overrode spoken copy)
    # 2) Official Bilibili subtitles
    # 3) Local Whisper ASR (if installed & enabled)
    # 4) Public page body text
    # 5) Graceful metadata + description + danmaku + hot comments fallback
    segments: list[dict[str, Any]] = list(bundle.get("segments") or [])
    transcript_source = "description_and_comments"
    transcript_source_label = "简介 + 高赞热评 + 时间轴弹幕（开箱降级）"
    pure_transcript = ""
    degraded_reason = ""

    if manual_clean:
        pure_transcript = manual_clean
        transcript_source = "manual_paste"
        transcript_source_label = "手动粘贴口播逐字稿"
        if not segments:
            sents = _split_sentences(manual_clean)
            dur_est = int(bundle.get("duration_sec") or max(20, int(len(manual_clean) / 4.2)))
            step = dur_est / max(1, len(sents))
            segments = [
                {"start_sec": round(i * step, 1), "end_sec": round((i + 1) * step, 1), "text": s}
                for i, s in enumerate(sents)
            ]
    elif segments:
        pure_transcript = _build_pure_transcript_from_segments(segments)
        transcript_source = "bilibili_subtitle"
        track_lbl = bundle.get("subtitle_track_label") or "官方字幕"
        transcript_source_label = f"B站{track_lbl}直取"
    else:
        # Try Whisper ASR if installed & enabled & URL exists
        if enable_asr and extracted_url and caps.get("can_asr"):
            try:
                asr_segments = await asyncio.to_thread(_run_local_whisper_asr_sync, bundle["url"], caps)
                if asr_segments:
                    segments = asr_segments
                    pure_transcript = _build_pure_transcript_from_segments(asr_segments)
                    transcript_source = "whisper_asr"
                    transcript_source_label = f"本地 {caps['whisper_backend']} 语音转写"
            except Exception as exc:
                warnings.append(f"本地语音转写未成功（{str(exc)[:60]}），已自动降级使用视频简介与高赞热评。")

        if not pure_transcript:
            page_txt = str(bundle.get("page_text") or "").strip()
            if platform not in ("B站",) and len(page_txt) >= 36:
                pure_transcript = page_txt
                transcript_source = "page_content"
                transcript_source_label = f"{platform}公开页面正文提取"
            else:
                pure_transcript = _build_fallback_copyable_text(bundle)
                transcript_source = "description_and_comments"
                transcript_source_label = "封面 + 简介 + 高赞热评 + 弹幕高能点"
                if extracted_url and not caps.get("can_asr"):
                    missing_str = " / ".join(
                        t for t, ok in (("ffmpeg", caps["has_ffmpeg"]), ("faster-whisper", caps["has_whisper"]), ("yt-dlp", caps["has_ytdlp"])) if not ok
                    )
                    degraded_reason = (
                        f"该视频暂未提供免登录官方字幕，且本机未安装可选语音转写依赖（{missing_str}）。"
                        "已自动启用开箱即用方案（封面 + 完整简介 + 弹幕高能时刻 + 高赞热评）完成骨架拆解，也可直接粘贴口播逐字稿一键重拆。"
                    )

    final_title = (title_override or "").strip() or str(bundle.get("title") or "未命名对标视频")
    final_platform = platform_hint.strip() or str(bundle.get("platform") or "B站")

    # Create VideoReference record first so ref.id is known for keyframe filename
    ref = VideoReference(
        project_id=project_id,
        platform=final_platform[:40],
        url=str(bundle.get("url") or extracted_url)[:600],
        author_name=str(bundle.get("author_name") or "")[:120],
        title=final_title[:240],
        cover_url=str(bundle.get("cover_url") or "")[:600],
        duration_sec=bundle.get("duration_sec"),
        is_saved=save_to_library,
    )
    db.add(ref)
    db.flush()

    # Optional FFmpeg keyframe grid extraction
    keyframe_path = ""
    if extract_keyframes and extracted_url and caps.get("can_keyframes"):
        try:
            keyframe_path = await asyncio.to_thread(
                _run_ffmpeg_keyframe_grid_sync,
                bundle["url"],
                ref.id,
                bundle.get("duration_sec"),
                caps,
            )
        except Exception:
            keyframe_path = ""
    ref.keyframe_grid_path = keyframe_path

    # Build viral skeleton analysis
    style_analysis = analyze_video_skeleton(
        title=final_title,
        platform=final_platform,
        duration_sec=bundle.get("duration_sec"),
        transcript_text=pure_transcript,
        segments=segments,
        description=str(bundle.get("description") or ""),
        hot_comments=bundle.get("hot_comments") or [],
        danmaku=bundle.get("danmaku") or {},
        tags=bundle.get("tags") or [],
        stats=bundle.get("stats") or {},
        transcript_source=transcript_source,
    )

    transcript_payload = {
        "text": pure_transcript,
        "segments": segments[:400],
        "source": transcript_source,
        "source_label": transcript_source_label,
        "description": str(bundle.get("description") or ""),
        "category_tag": str(bundle.get("category_tag") or ""),
        "tags": bundle.get("tags") or [],
        "pages": bundle.get("pages") or [],
        "hot_comments": bundle.get("hot_comments") or [],
        "danmaku": bundle.get("danmaku") or {},
        "stats": bundle.get("stats") or {},
        "degraded_reason": degraded_reason,
        "warnings": warnings,
        "env_capabilities": caps,
    }

    ref.transcript_json = json.dumps(transcript_payload, ensure_ascii=False)
    ref.style_analysis_json = json.dumps(style_analysis, ensure_ascii=False)
    ref.updated_at = utcnow()
    db.commit()
    db.refresh(ref)
    return ref


def reanalyze_video_reference(
    db: Session,
    ref: VideoReference,
    *,
    transcript_text: str | None = None,
    title: str | None = None,
    is_saved: bool | None = None,
) -> VideoReference:
    """Update transcript / title / saved flag and optionally recompute viral skeleton."""
    t_data = json.loads(ref.transcript_json or "{}")
    if title is not None and title.strip():
        ref.title = title.strip()[:240]
    if is_saved is not None:
        ref.is_saved = bool(is_saved)

    if transcript_text is not None:
        cleaned = transcript_text.strip()
        t_data["text"] = cleaned
        t_data["source"] = "manual_paste"
        t_data["source_label"] = "已补充口播逐字稿"
        t_data["degraded_reason"] = ""
        sents = _split_sentences(cleaned)
        dur = int(ref.duration_sec or max(25, int(len(cleaned) / 4.2)))
        step = dur / max(1, len(sents))
        t_data["segments"] = [
            {"start_sec": round(i * step, 1), "end_sec": round((i + 1) * step, 1), "text": s}
            for i, s in enumerate(sents)
        ]
        style_analysis = analyze_video_skeleton(
            title=ref.title,
            platform=ref.platform,
            duration_sec=ref.duration_sec,
            transcript_text=cleaned,
            segments=t_data["segments"],
            description=str(t_data.get("description") or ""),
            hot_comments=t_data.get("hot_comments") or [],
            danmaku=t_data.get("danmaku") or {},
            tags=t_data.get("tags") or [],
            stats=t_data.get("stats") or {},
            transcript_source="manual_paste",
        )
        ref.transcript_json = json.dumps(t_data, ensure_ascii=False)
        ref.style_analysis_json = json.dumps(style_analysis, ensure_ascii=False)

    ref.updated_at = utcnow()
    db.commit()
    db.refresh(ref)
    return ref


def serialize_video_reference(ref: VideoReference) -> dict[str, Any]:
    t_data = json.loads(ref.transcript_json or "{}")
    s_data = json.loads(ref.style_analysis_json or "{}")
    keyframe_url = (
        f"/api/projects/{ref.project_id}/video-references/{ref.id}/keyframe-grid"
        if ref.keyframe_grid_path
        else ""
    )
    return {
        "id": ref.id,
        "project_id": ref.project_id,
        "platform": ref.platform,
        "url": ref.url,
        "author_name": ref.author_name,
        "title": ref.title,
        "cover_url": ref.cover_url,
        "duration_sec": ref.duration_sec,
        "duration_text": _format_sec(ref.duration_sec) if ref.duration_sec else "",
        "transcript": {
            "text": t_data.get("text", ""),
            "segments": t_data.get("segments", []),
            "source": t_data.get("source", ""),
            "source_label": t_data.get("source_label", ""),
            "description": t_data.get("description", ""),
            "category_tag": t_data.get("category_tag", ""),
            "tags": t_data.get("tags", []),
            "pages": t_data.get("pages", []),
            "hot_comments": t_data.get("hot_comments", []),
            "danmaku": t_data.get("danmaku", {}),
            "stats": t_data.get("stats", {}),
            "degraded_reason": t_data.get("degraded_reason", ""),
            "warnings": t_data.get("warnings", []),
            "env_capabilities": t_data.get("env_capabilities") or detect_media_capabilities(),
        },
        "keyframe_grid_path": ref.keyframe_grid_path,
        "keyframe_grid_url": keyframe_url,
        "style_analysis": s_data,
        "is_saved": bool(ref.is_saved),
        "created_at": ref.created_at.isoformat(),
        "updated_at": ref.updated_at.isoformat() if ref.updated_at else ref.created_at.isoformat(),
    }


def build_source_node_from_video_reference(ref: VideoReference, node_id: str | None = None) -> dict[str, Any]:
    """Build a Canvas `source` benchmark node carrying full viral skeleton context for AI reference-graph rewriting."""
    ser = serialize_video_reference(ref)
    style = ser["style_analysis"] or {}
    hook = style.get("hook_0_3s") or {}
    tension = style.get("tension_section") or {}
    twist = style.get("core_twist") or {}
    cta = style.get("ending_cta") or {}
    formula = str(style.get("reusable_skeleton_formula") or "")
    tone = (style.get("spoken_tone") or {}).get("summary", "") if isinstance(style.get("spoken_tone"), dict) else str(style.get("spoken_tone") or "")
    camera_rhythm = str(style.get("camera_rhythm") or "")

    summary_lines = [
        f"【爆款骨架】{formula}" if formula else "",
        f"0~3s钩子：{hook.get('summary', '')}" if hook.get("summary") else "",
        f"痛点拉扯：{tension.get('summary', '')}" if tension.get("summary") else "",
        f"核心反转：{twist.get('summary', '')}" if twist.get("summary") else "",
        f"结尾互动：{cta.get('summary', '')}" if cta.get("summary") else "",
    ]
    skeleton_summary = " ｜ ".join(x for x in summary_lines if x)[:520]
    hot_comments = [
        str(c.get("text") or "")
        for c in (ser["transcript"].get("hot_comments") or [])[:3]
        if isinstance(c, dict) and c.get("text")
    ]
    style_tags = list(style.get("style_tags") or [])[:6]
    if "爆款骨架" not in style_tags:
        style_tags = ["爆款骨架", *style_tags][:6]

    return normalize_node(
        {
            "id": node_id or f"node_vref_{ref.id[-8:]}",
            "type": "source",
            "position": {"x": 48, "y": 110},
            "data": {
                "title": ref.title,
                "platform": ref.platform,
                "coverUrl": ref.cover_url,
                "summary": skeleton_summary or ser["transcript"].get("text", "")[:220],
                "hotComments": hot_comments,
                "styleTags": style_tags,
                "url": ref.url,
                "referenceId": ref.id,
                "authorName": ref.author_name,
                "durationSec": ref.duration_sec,
                "hookSummary": hook.get("summary", ""),
                "skeletonFormula": formula,
                "skeletonSummary": skeleton_summary,
                "timelineBeats": style.get("timeline_beats") or [],
                "cameraRhythm": camera_rhythm,
                "spokenTone": tone,
                "transcriptPreview": str(ser["transcript"].get("text") or "")[:600],
            },
        }
    )


def attach_video_reference_to_canvas(
    db: Session,
    project_id: str,
    ref: VideoReference,
    *,
    graph_id: str | None = None,
    platform: str = "douyin",
    canvas_title: str | None = None,
    account_id: str | None = None,
    actor: str = "user",
) -> dict[str, Any]:
    """Insert a VideoReference as a `source` benchmark node into an existing or new CanvasGraph and wire it to strategy."""
    source_node = build_source_node_from_video_reference(ref)
    if graph_id:
        graph = (
            db.query(CanvasGraph)
            .filter(CanvasGraph.id == graph_id, CanvasGraph.project_id == project_id)
            .first()
        )
        if not graph:
            raise ValueError("目标画布不存在或不属于当前项目")
        nodes = json.loads(graph.nodes_json or "[]")
        edges = json.loads(graph.edges_json or "[]")

        # Avoid duplicating exact same reference node ID; if already exists, update its data cleanly
        existing_idx = next(
            (i for i, n in enumerate(nodes) if isinstance(n, dict) and (n.get("data") or {}).get("referenceId") == ref.id),
            -1,
        )
        if existing_idx >= 0:
            source_node["id"] = nodes[existing_idx]["id"]
            source_node["position"] = nodes[existing_idx].get("position") or source_node["position"]
            nodes[existing_idx] = source_node
        else:
            existing_sources = sum(1 for n in nodes if isinstance(n, dict) and n.get("type") == "source")
            min_x = min((float((n.get("position") or {}).get("x", 80)) for n in nodes if isinstance(n, dict)), default=380.0)
            source_node["position"] = {
                "x": min(48.0, min_x - 350.0) if nodes else 48.0,
                "y": 60.0 + existing_sources * 300.0,
            }
            nodes.append(source_node)

        # Auto-connect to strategy node if present so upstream reference graph works immediately
        strategy_node = next((n for n in nodes if isinstance(n, dict) and n.get("type") == "strategy"), None)
        if strategy_node:
            edges.append(
                {
                    "id": f"edge_{source_node['id']}_to_{strategy_node['id']}",
                    "source": source_node["id"],
                    "target": strategy_node["id"],
                    "label": "复刻骨架",
                }
            )
        updated = _persist_and_broadcast(
            db,
            graph,
            nodes,
            edges,
            action="attach_video_reference",
            changed_node_ids=[source_node["id"]],
            actor=actor,
        )
        res = serialize_canvas_graph(updated, include_upstream=True)
        res["attached_node_id"] = source_node["id"]
        return res

    # Create a fresh canvas seeded with the benchmark source node
    from app.services.compliance import normalize_platform

    new_graph = CanvasGraph(
        project_id=project_id,
        account_id=account_id,
        title=(canvas_title or f"复刻·{ref.title[:28]}")[:240],
        platform=normalize_platform(platform),
        dsh_session_id="",
        nodes_json=json.dumps([source_node], ensure_ascii=False),
        edges_json="[]",
        viewport_json='{"x": 0, "y": 0, "zoom": 1}',
        version=1,
    )
    db.add(new_graph)
    archive_source_nodes_to_assets(db, project_id, account_id, [source_node])
    db.commit()
    db.refresh(new_graph)
    res = serialize_canvas_graph(new_graph, include_upstream=True)
    res["attached_node_id"] = source_node["id"]
    return res

from __future__ import annotations

import ipaddress
import socket
from urllib.parse import urljoin, urlparse

import httpx


MAX_URL_BYTES = 512 * 1024  # 512 KB
MAX_REDIRECTS = 5
ALLOWED_CONTENT_TYPES = ("text/html", "text/plain", "application/xhtml+xml", "application/xml", "text/xml", "application/rss+xml")


class SSRFBlockedError(ValueError):
    pass


def is_ip_blocked(ip_str: str) -> bool:
    """Block any non-globally-routable IP (loopback, RFC1918 private, link-local/metadata, CGNAT, ULA, IPv4-mapped IPv6)."""
    try:
        ip = ipaddress.ip_address(ip_str.split("%")[0])
    except ValueError:
        return True
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return bool(
        (not ip.is_global)
        or ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
    )


def validate_public_url(url: str) -> tuple[str, list[str]]:
    """
    Strict SSRF validator:
    - Only http / https schemes
    - Hostname must resolve and EVERY resolved IP must be publicly routable
      (blocks loopback, RFC1918 private, link-local / AWS-GCP-Alibaba metadata 169.254.169.254, IPv6 ULA/link-local)
    """
    parsed = urlparse(url.strip())
    if parsed.scheme not in ("http", "https"):
        raise SSRFBlockedError(f"仅允许公开 HTTP(S) 链接，拒绝协议: {parsed.scheme or '空'}")
    hostname = parsed.hostname
    if not hostname:
        raise SSRFBlockedError("链接缺少有效主机名")

    lower_host = hostname.lower()
    if lower_host in ("localhost", "localhost.localdomain", "metadata.google.internal") or lower_host.endswith(".local"):
        raise SSRFBlockedError(f"禁止访问本机或内网域名: {hostname}")

    # Direct IP literal check
    try:
        ipaddress.ip_address(hostname)
        if is_ip_blocked(hostname):
            raise SSRFBlockedError(f"禁止访问内网/回环/元数据地址: {hostname}")
        return url.strip(), [hostname]
    except ValueError:
        pass

    try:
        infos = socket.getaddrinfo(hostname, parsed.port or (443 if parsed.scheme == "https" else 80), proto=socket.IPPROTO_TCP)
    except socket.gaierror as exc:
        raise SSRFBlockedError(f"域名解析失败或当前离线: {hostname} ({exc})") from exc

    resolved_ips: list[str] = []
    for info in infos:
        ip_str = info[4][0]
        resolved_ips.append(ip_str)
        if is_ip_blocked(ip_str):
            raise SSRFBlockedError(f"域名 {hostname} 解析到受限地址 {ip_str}，已拦截")

    if not resolved_ips:
        raise SSRFBlockedError(f"域名 {hostname} 未返回可用地址")
    return url.strip(), resolved_ips


async def safe_fetch_public_text(url: str, timeout: float = 8.0) -> dict:
    """
    Fetch public HTTP(S) text while validating initial URL, connected peer IP, and EVERY redirect hop against SSRF.
    Uses trust_env=False (blocks proxy SSRF bypass) and streaming read (prevents memory exhaustion before size cap).
    Webpage content is returned strictly as untrusted data.
    """
    current_url = url.strip()
    headers = {
        "User-Agent": "KernelStudio/2.0 (Local Research Workbench; +http://127.0.0.1)",
        "Accept": "text/html,text/plain,application/xml;q=0.9,*/*;q=0.1",
    }

    async with httpx.AsyncClient(follow_redirects=False, timeout=timeout, trust_env=False) as client:
        for hop in range(MAX_REDIRECTS + 1):
            validate_public_url(current_url)
            async with client.stream("GET", current_url, headers=headers) as resp:
                # Verify actual connected peer IP if available (mitigates DNS rebinding TOCTOU)
                net_stream = resp.extensions.get("network_stream")
                if net_stream is not None:
                    peer = net_stream.get_extra_info("peername")
                    if isinstance(peer, tuple) and peer and is_ip_blocked(str(peer[0])):
                        raise SSRFBlockedError(f"实际连接目标地址受限 ({peer[0]})，已拦截")

                if resp.status_code in (301, 302, 303, 307, 308):
                    loc = resp.headers.get("location")
                    if not loc:
                        raise SSRFBlockedError("重定向缺少 Location 头")
                    current_url = urljoin(current_url, loc)
                    if hop == MAX_REDIRECTS:
                        raise SSRFBlockedError(f"重定向次数超过上限 ({MAX_REDIRECTS})")
                    continue

                resp.raise_for_status()
                ctype = (resp.headers.get("content-type") or "").split(";")[0].strip().lower()
                if ctype and not any(ctype.startswith(allowed) for allowed in ALLOWED_CONTENT_TYPES):
                    raise ValueError(f"不支持的内容类型: {ctype}，请改用手动粘贴正文")

                chunks: list[bytes] = []
                total = 0
                truncated = False
                async for chunk in resp.aiter_bytes():
                    if total + len(chunk) > MAX_URL_BYTES:
                        remaining = MAX_URL_BYTES - total
                        if remaining > 0:
                            chunks.append(chunk[:remaining])
                        truncated = True
                        break
                    chunks.append(chunk)
                    total += len(chunk)

                raw_bytes = b"".join(chunks)
                text_content = raw_bytes.decode(resp.encoding or "utf-8", errors="replace")
                return {
                    "final_url": current_url,
                    "content_type": ctype or "text/plain",
                    "text": text_content,
                    "truncated": truncated,
                }

    raise SSRFBlockedError("超出最大重定向限制")


def sanitize_csv_cell(value: object) -> str:
    """Neutralize Excel/Sheets CSV formula injection (=, +, -, @, tab, CR)."""
    s = "" if value is None else str(value)
    if s and s[0] in ("=", "+", "-", "@", "\t", "\r"):
        return "'" + s
    return s


def mask_secret(secret: str | None) -> str:
    if not secret:
        return ""
    s = secret.strip()
    if len(s) <= 8:
        return "*" * len(s)
    return f"{s[:4]}{'*' * (len(s) - 8)}{s[-4:]}"


def extract_domain(url: str) -> str:
    if not url:
        return ""
    p = urlparse(url.strip())
    return (p.netloc or "").lower()

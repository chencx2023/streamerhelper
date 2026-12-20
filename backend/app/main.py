from __future__ import annotations

from contextlib import asynccontextmanager
from urllib.parse import urlparse

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import settings
from app import db as app_db
from app.routers import agent, assets, canvases, decisions, kanban, projects, radar, settings as settings_router, studio, vault, videos
from app.services.seed import ensure_demo_project


@asynccontextmanager
async def lifespan(_app: FastAPI):
    app_db.init_db()
    db = app_db.SessionLocal()
    try:
        ensure_demo_project(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title="爆点内核工坊 KernelStudio 2.0",
    version="2.0.0",
    description="本地中文创作者起号与多客户决策工作台 API",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.origins_list,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["*"],
)


@app.middleware("http")
async def local_write_origin_guard(request: Request, call_next):
    """Guard write operations against cross-site browser CSRF using strict hostname parsing + ALLOWED_ORIGINS whitelist."""
    if request.method in ("POST", "PUT", "PATCH", "DELETE"):
        origin = request.headers.get("origin")
        if origin:
            normalized_origin = origin.strip().rstrip("/")
            parsed = urlparse(normalized_origin)
            has_spoofed_auth = bool(parsed.username or parsed.password)
            allowed = settings.origins_list
            is_whitelisted = (not has_spoofed_auth) and ("*" in allowed or normalized_origin in allowed)
            is_local = (
                parsed.scheme in ("http", "https")
                and parsed.hostname in ("127.0.0.1", "localhost")
                and not has_spoofed_auth
            )
            if not (is_whitelisted or is_local):
                return JSONResponse(
                    status_code=403,
                    content={"detail": f"拒绝来自未授权来源的写操作请求: {origin}（可通过环境变量 ALLOWED_ORIGINS 添加白名单）"},
                )
    return await call_next(request)


app.include_router(projects.router)
app.include_router(assets.router)
app.include_router(radar.router)
app.include_router(vault.router)
app.include_router(decisions.router)
app.include_router(studio.router)
app.include_router(kanban.router)
app.include_router(canvases.router)
app.include_router(videos.router)
app.include_router(agent.router)
app.include_router(settings_router.router)

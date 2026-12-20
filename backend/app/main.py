from __future__ import annotations

from contextlib import asynccontextmanager
from urllib.parse import urlparse

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import settings
from app import db as app_db
from app.routers import assets, decisions, kanban, projects, radar, settings as settings_router, studio, vault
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
    """Guard write operations against cross-site browser CSRF using strict hostname parsing."""
    if request.method in ("POST", "PUT", "PATCH", "DELETE"):
        origin = request.headers.get("origin")
        if origin and origin not in settings.origins_list:
            parsed = urlparse(origin)
            is_local = (
                parsed.scheme in ("http", "https")
                and parsed.hostname in ("127.0.0.1", "localhost")
                and not parsed.username
                and not parsed.password
            )
            if not is_local:
                return JSONResponse(
                    status_code=403,
                    content={"detail": f"拒绝来自非本机来源的写操作请求: {origin}"},
                )
    return await call_next(request)


app.include_router(projects.router)
app.include_router(assets.router)
app.include_router(radar.router)
app.include_router(vault.router)
app.include_router(decisions.router)
app.include_router(studio.router)
app.include_router(kanban.router)
app.include_router(settings_router.router)

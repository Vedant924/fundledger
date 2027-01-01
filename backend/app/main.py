"""FastAPI entrypoint serving /api routes and built React SPA assets."""

from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app.config import get_settings
from app.database import check_db_ready, configure_database, init_db
from app.routes import events, plans, reviews, spending


def create_app(
    database_path: Path | None = None, frontend_dist_dir: Path | None = None
) -> FastAPI:
    settings = get_settings()
    dist_dir = (
        frontend_dist_dir
        if frontend_dist_dir is not None
        else settings.frontend_dist_dir
    )

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        configure_database(database_path)
        init_db()
        yield

    application = FastAPI(
        title="CampusOps AI API",
        description=(
            "Single-instance demo API for student club event budgeting, "
            "deterministic revisions, and version-specific faculty review."
        ),
        version="1.0.0",
        lifespan=lifespan,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.cors_origins),
        allow_credentials=False,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @application.exception_handler(RequestValidationError)
    async def validation_exception_handler(
        _request: Request, exc: RequestValidationError
    ) -> JSONResponse:
        details = []
        for err in exc.errors():
            loc = ".".join(str(part) for part in err.get("loc", []) if part != "body")
            details.append({"field": loc or "request", "issue": err.get("msg", "Invalid value")})
        return JSONResponse(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            content={
                "message": "Please check the highlighted fields and try again.",
                "details": details,
            },
        )

    @application.get("/api/health", tags=["health"])
    def health():
        if not check_db_ready():
            return JSONResponse(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                content={"status": "unavailable", "database": "error"},
            )
        cfg = get_settings()
        return {
            "status": "ok",
            "database": "ready",
            "ai_configured": cfg.ai_configured,
            "ai_provider": cfg.ai_provider if cfg.ai_configured else None,
        }

    application.include_router(events.router, prefix="/api")
    application.include_router(plans.router, prefix="/api")
    application.include_router(reviews.router, prefix="/api")
    application.include_router(spending.router, prefix="/api")

    # Serve compiled React assets and SPA fallback when frontend/dist exists.
    assets_dir = dist_dir / "assets"
    if assets_dir.is_dir():
        application.mount(
            "/assets", StaticFiles(directory=str(assets_dir)), name="assets"
        )

    @application.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(full_path: str):
        if full_path.startswith("api/") or full_path == "api":
            return JSONResponse(
                status_code=status.HTTP_404_NOT_FOUND,
                content={"message": "API endpoint not found.", "details": []},
            )
        index_file = dist_dir / "index.html"
        if not index_file.is_file():
            return JSONResponse(
                status_code=status.HTTP_200_OK,
                content={
                    "service": "CampusOps AI API",
                    "hint": "Frontend build not found. Run `npm run build` in frontend/ or start Vite dev server.",
                },
            )
        candidate = (dist_dir / full_path).resolve()
        if (
            full_path
            and str(candidate).startswith(str(dist_dir.resolve()))
            and candidate.is_file()
        ):
            return FileResponse(str(candidate))
        return FileResponse(str(index_file))

    return application


app = create_app()

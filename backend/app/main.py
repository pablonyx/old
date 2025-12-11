from __future__ import annotations

import asyncio
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import (
    Any,
    AsyncGenerator,
    Awaitable,
    Callable,
    Dict,
    Optional,
    cast,  # Add session middleware
)

from fastapi import Cookie, Depends, FastAPI, HTTPException, Request, Response, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import RedirectResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.orm import Session
from starlette.middleware.base import BaseHTTPMiddleware
from workos.session import Session as WorkOSSession

# Import all models to ensure they're registered with SQLAlchemy
import backend.app.core.models_registry  # noqa: F401

# Import tasks to ensure Celery app is correctly configured
import backend.app.tasks  # noqa: F401

# Import auto-discovered API router
from backend.app.api.v1 import api_router

# Import new settings from core
from backend.app.core import settings

# Import category-based logger
from backend.app.core.category_logger import LogCategory, get_logger, init_logging

# Keep legacy imports for now
# from backend.app.crud import user as user_crud
from backend.app.core.db import get_db  # Updated import

# Import Sentry initialization
from backend.app.core.sentry import init_sentry
from backend.app.dependencies import get_current_user

# Import CLI auth router separately
from backend.app.features.auth.cli_auth_endpoints import router as cli_auth_router
from backend.app.features.users.crud import (
    create_user_with_organization,
    get_user_by_email,
    get_user_by_workos_id,
)
from backend.app.features.users.schemas import (
    SessionResponse,
    UserCreate,
)

# Auth-related imports
from backend.app.middleware.logging_middleware import RequestLoggingMiddleware

# Import Sentry middleware
from backend.app.middleware.sentry_middleware import SentryMiddleware
from backend.app.workos_client import workos

# Initialize the logging system
init_logging(log_level=settings.LOG_LEVEL)

# Get main application logger
logger = get_logger(__name__)
logger.info("Starting backend application", category=LogCategory.API)

# Initialize Sentry before creating the FastAPI app
init_sentry()


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncGenerator[None, None]:
    """Lifespan context manager for the FastAPI app."""
    # Startup
    logger.info("Starting up...", category=LogCategory.API)

    # Initialize WebSocket registry and router
    from backend.app.features.worker.ws_registry import registry
    from backend.app.features.worker.ws_router import router

    await registry.start()
    logger.info("WebSocket registry started", category=LogCategory.WEBSOCKET)

    await router.start()
    logger.info("WebSocket router started", category=LogCategory.WEBSOCKET)

    # Initialize warm pool if not in local dev
    health_check_task = None
    metrics_task = None
    if not settings.LOCAL_DEV:
        # Validate warm pool on startup
        from backend.app.core.startup import validate_warm_pool_on_startup

        asyncio.create_task(validate_warm_pool_on_startup())
        logger.info("Warm pool validation started", category=LogCategory.WARM_POOL)

        asyncio.create_task(_init_warm_pool_async())
        logger.info(
            "Warm pool initialization started in background",
            category=LogCategory.WARM_POOL,
        )

        # Start periodic health check only for non-local environments
        from backend.app.features.worker.service import periodic_warm_pool_health_check

        health_check_task = asyncio.create_task(periodic_warm_pool_health_check())
        logger.info("Warm pool health check started", category=LogCategory.WARM_POOL)

        # Start simple queue metrics if enabled
        if settings.ENABLE_METRICS:
            try:
                from backend.app.features.metrics.simple_queue_metrics import (
                    SimpleQueueMetrics,
                )
                from backend.app.redis_client import get_redis

                REDIS = await get_redis()
                metrics_collector = SimpleQueueMetrics(REDIS)
                metrics_task = asyncio.create_task(metrics_collector.start())
                logger.info(
                    "Simple queue metrics collector started",
                    category=LogCategory.METRICS,
                )
            except Exception as e:
                logger.error(
                    f"Failed to start metrics collector: {e} - continuing without metrics",
                    category=LogCategory.METRICS,
                )

    try:
        yield
    finally:
        # Shutdown
        logger.info("Shutting down...", category=LogCategory.API)

        # Cancel health check if it was started
        if health_check_task:
            health_check_task.cancel()
            try:
                await health_check_task
            except asyncio.CancelledError:
                pass

        # Cancel metrics task if it was started
        if metrics_task:
            metrics_task.cancel()
            try:
                await metrics_task
            except asyncio.CancelledError:
                pass

        # Stop router and registry
        await router.stop()
        logger.info("WebSocket router stopped", category=LogCategory.WEBSOCKET)

        await registry.stop()
        logger.info("WebSocket registry stopped", category=LogCategory.WEBSOCKET)


app = FastAPI(redirect_slashes=False, lifespan=lifespan)

# Mount static files directory
static_dir = Path("./static")
static_dir.mkdir(parents=True, exist_ok=True)
app.mount("/static", StaticFiles(directory=static_dir), name="static")

COOKIE_DOMAIN = ".withkeystone.com" if not settings.LOCAL_DEV else None
# Add RequestLoggingMiddleware
app.add_middleware(RequestLoggingMiddleware)

# Add Sentry middleware for enhanced error tracking
app.add_middleware(SentryMiddleware)

# CORS settings for frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        settings.FRONTEND_ORIGIN,
        "http://127.0.0.1:3000",
        "http://localhost:3001",
        "http://127.0.0.1:3001",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Simple in-memory session storage (for development only)
# In production, use Redis or another distributed store
SESSION_STORE: Dict[str, Dict[str, Any]] = {}


# Simple session middleware
class SessionMiddleware(BaseHTTPMiddleware):
    async def dispatch(
        self, request: Request, call_next: Callable[[Request], Awaitable[Response]]
    ) -> Response:
        # Generate session ID if not present
        session_id: str = request.cookies.get("session_id", str(uuid.uuid4()))

        # Create session if needed
        if session_id not in SESSION_STORE:
            SESSION_STORE[session_id] = {}

        # Attach session to request (use request.state to avoid attribute error)
        request.state.session = SESSION_STORE[session_id]

        # Process the request
        response = await call_next(request)

        # Set session cookie
        response.set_cookie(
            key="session_id",
            value=session_id,
            httponly=True,
            samesite="none",
            # "lax" if settings.LOCAL_DEV else "none",
            secure=False if settings.LOCAL_DEV else True,
            max_age=7 * 24 * 60 * 60,  # 7 days
            path="/",
            domain=None,  # Set to None to use the current domain
        )

        return response


app.add_middleware(SessionMiddleware)

# Mount all feature routers automatically at canonical prefix
app.include_router(api_router, prefix="/api/v1")

# Mount CLI auth router separately (it has its own /api/v1/cli prefix)
app.include_router(cli_auth_router)

# Mount AI WebSocket endpoints separately to avoid auth issues
# Note: AI WebSocket endpoints are now included via the standard api router mechanism
# from backend.app.features.ai.ws_endpoints import router as ai_ws_router
# app.include_router(ai_ws_router, prefix="/api/v1")


# Note: Warm pool initialization is now handled in the lifespan context manager


async def _init_warm_pool_async() -> None:
    """Background task to initialize warm pool without blocking startup."""
    await asyncio.sleep(5)  # Let API fully start first

    try:
        # First clean up any orphaned tasks from previous runs
        from backend.app.features.worker.service import (
            cleanup_orphaned_tasks,
            pool_status,
        )

        logger.info(
            "Background: Checking for orphaned tasks from previous runs...",
            category=LogCategory.WARM_POOL,
        )
        recycled = await cleanup_orphaned_tasks()
        if recycled > 0:
            logger.info(
                f"Background: Recycled {recycled} orphaned tasks from previous runs",
                category=LogCategory.WARM_POOL,
            )

        # Get current pool status
        status = await pool_status()
        logger.info(
            f"Background: Current pool status before initialization: {status}",
            category=LogCategory.WARM_POOL,
        )

        # Only scale up if we need to
        if status["idle"] < 5:
            # Import here to avoid circular imports
            from backend.app.features.worker.service import scale_warm_pool

            needed = 5 - status["idle"]
            logger.info(
                f"Background: Initializing warm pool with {needed} additional runners...",
                category=LogCategory.WARM_POOL,
            )

            try:
                result = await scale_warm_pool(5)
                logger.info(
                    f"Background: Warm pool initialized: {result['after']['idle']} idle runners ready",
                    category=LogCategory.WARM_POOL,
                )
            except Exception as e:
                logger.error(
                    f"Background: Failed to scale warm pool: {str(e)}",
                    category=LogCategory.WARM_POOL,
                )
        else:
            logger.info(
                f"Background: Warm pool already has {status['idle']} idle runners, no need to scale",
                category=LogCategory.WARM_POOL,
            )

        # Note: Periodic health check is now started in the lifespan context

    except ImportError as e:
        logger.warning(
            f"Background: Worker module not available, skipping warm pool initialization: {str(e)}",
            category=LogCategory.WARM_POOL,
        )
    except Exception as e:
        logger.error(
            f"Background: Failed to initialize warm pool: {str(e)}",
            category=LogCategory.WARM_POOL,
        )


async def _push_metrics_to_cloudwatch() -> None:
    """Periodically push Prometheus metrics to CloudWatch for auto-scaling."""
    while True:
        try:
            from backend.app.features.metrics.celery_metrics import (
                push_metrics_to_cloudwatch,
            )

            push_metrics_to_cloudwatch()
            await asyncio.sleep(60)  # Push every minute
        except Exception as e:
            logger.error(
                f"Failed to push metrics to CloudWatch: {e}",
                category=LogCategory.METRICS,
            )
            await asyncio.sleep(300)  # Back off on error


# Startup events
@app.on_event("startup")
async def startup_event() -> None:
    """Initialize services on startup."""
    logger.info("[STARTUP] Initializing services...", category=LogCategory.API)

    # Start WebSocket router
    from backend.app.features.worker.ws_router import router

    await router.start()
    logger.info("[STARTUP] WebSocket router started", category=LogCategory.WEBSOCKET)

    # Initialize warm pool if not in local dev mode
    if not settings.LOCAL_DEV:
        from backend.app.features.worker.service import (
            DESIRED_IDLE,
            periodic_warm_pool_health_check,
            scale_warm_pool,
        )

        logger.info(
            f"[STARTUP] Initializing warm pool with {DESIRED_IDLE} idle runners...",
            category=LogCategory.WARM_POOL,
        )
        try:
            # Scale to desired size
            result = await scale_warm_pool(DESIRED_IDLE)
            logger.info(
                f"[STARTUP] Warm pool initialized: {result}",
                category=LogCategory.WARM_POOL,
            )

            # Start periodic health check
            asyncio.create_task(periodic_warm_pool_health_check())
            logger.info(
                "[STARTUP] Periodic warm pool health check started",
                category=LogCategory.WARM_POOL,
            )
        except Exception as e:
            logger.error(
                f"[STARTUP] Error initializing warm pool: {e}",
                category=LogCategory.WARM_POOL,
            )

    logger.info("[STARTUP] All services initialized", category=LogCategory.API)


@app.on_event("shutdown")
async def shutdown_event() -> None:
    """Cleanup on shutdown."""
    logger.info("[SHUTDOWN] Cleaning up services...", category=LogCategory.API)

    # Stop WebSocket router
    from backend.app.features.worker.ws_router import router

    await router.stop()
    logger.info("[SHUTDOWN] WebSocket router stopped", category=LogCategory.WEBSOCKET)

    # Clean up warm pool
    if not settings.LOCAL_DEV:
        try:
            from backend.app.features.worker.pool_service import (
                list_idle_meta,
                list_in_use_meta,
                retire,
            )
        except Exception:
            list_idle_meta = None  # type: ignore[assignment]
            list_in_use_meta = None  # type: ignore[assignment]
            retire = None  # type: ignore[assignment]

        all_tasks = []
        if list_idle_meta and list_in_use_meta:
            try:
                idle = await list_idle_meta()
                in_use = await list_in_use_meta()
                all_tasks = idle + in_use
            except Exception:
                all_tasks = []

        # Stop all runners
        from backend.app.container_manager import stop_runner

        for task in all_tasks:
            try:
                await stop_runner(task)
                if retire:
                    await retire(task.get("sessionId", ""))
                logger.info(
                    f"[SHUTDOWN] Stopped runner {task.get('sessionId')}",
                    category=LogCategory.WARM_POOL,
                )
            except Exception as e:
                logger.error(
                    f"[SHUTDOWN] Error stopping runner: {e}",
                    category=LogCategory.WARM_POOL,
                )

    logger.info("[SHUTDOWN] All services cleaned up", category=LogCategory.API)


@app.get("/session", response_model=SessionResponse)
async def get_session(
    session: SessionResponse = Depends(get_current_user),
) -> SessionResponse:
    """Return info about current authenticated user."""
    # Simply return the properly typed SessionResponse
    return session


async def get_workos_session(
    sealed: Optional[str] = Cookie(None, alias="wos_session"),  # ← correct name
) -> WorkOSSession:
    if sealed is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED)
    return cast(
        WorkOSSession,
        workos.user_management.load_sealed_session(
            sealed_session=sealed,
            cookie_password=settings.COOKIE_PASSWORD,
        ),
    )


# ---------------------------------------------------------------------------
# /callback – exchange code, persist user, set cookies, redirect to SPA
# ---------------------------------------------------------------------------
@app.get("/callback", response_model=None)
async def callback(
    code: str,
    request: Request,
    db: Session = Depends(get_db),
) -> Response:
    try:
        # 1. Get WorkOS user + sealed session in one call
        auth = workos.user_management.authenticate_with_code(
            code=code,
            session={
                "seal_session": True,
                "cookie_password": settings.COOKIE_PASSWORD,
            },
        )
        user = auth.user
        workos_id, email = user.id, user.email

        # 2. Domain allow-list check
        domain = email.split("@")[1]
        if (
            domain not in settings.ALLOWED_DOMAINS
            and email not in settings.ALLOWED_EMAILS
        ):
            return RedirectResponse(
                f"{settings.NOT_REGISTERED_REDIRECT_URL}", status_code=302
            )

        # 3. Upsert local user (abbreviated; keep your own logic)
        db_user = get_user_by_workos_id(db, workos_id) or get_user_by_email(db, email)
        if not db_user:
            db_user = create_user_with_organization(
                db, UserCreate(email=email, workos_id=workos_id), None
            )
        elif not db_user.workos_id:
            db_user.workos_id = workos_id
            db.commit()

        # 4. CLI callback?
        cli_cb = getattr(request.state, "session", {}).pop("cli_callback", None)
        if cli_cb:
            return RedirectResponse(
                f"{cli_cb}?token={workos_id}", status_code=status.HTTP_303_SEE_OTHER
            )

        # 5. Normal browser flow: build ONE redirect and set cookies
        resp = RedirectResponse(
            url=f"{settings.FRONTEND_ORIGIN}/suites",
            status_code=status.HTTP_303_SEE_OTHER,
        )

        #   a) WorkOS sealed cookie (needed for authenticated routes + /logout)
        resp.set_cookie(
            "wos_session",
            auth.sealed_session,
            httponly=True,
            samesite="lax" if settings.LOCAL_DEV else "none",
            secure=not settings.LOCAL_DEV,
            max_age=7 * 24 * 60 * 60,  # 7 days
            path="/",
            domain=COOKIE_DOMAIN if not settings.LOCAL_DEV else None,
        )

        #   b) Legacy user-id cookie (if your frontend still expects it)
        resp.set_cookie(
            "wos_user_id",
            workos_id,
            httponly=True,
            samesite="lax" if settings.LOCAL_DEV else "none",
            secure=not settings.LOCAL_DEV,
            max_age=7 * 24 * 60 * 60,
            path="/",
            domain=COOKIE_DOMAIN if not settings.LOCAL_DEV else None,
        )

        return resp

    except Exception as exc:
        import traceback

        traceback.print_exc()
        logger.error(f"Authentication error: {exc}", category=LogCategory.AUTH)
        raise HTTPException(
            status_code=400, detail=f"Authentication failed: {exc}"
        ) from exc


# ---------------------------------------------------------------------------
# /logout – invalidate WorkOS session, clear cookies, redirect via WorkOS
@app.get("/logout")
async def logout(session: WorkOSSession = Depends(get_workos_session)) -> Response:
    # Ask WorkOS to invalidate its session
    logout_url = session.get_logout_url()

    # Redirect the browser to that URL
    resp = RedirectResponse(logout_url, status_code=307)

    # Clear both cookies so the browser stays signed out
    resp.delete_cookie("wos_session")  # sealed session cookie
    resp.delete_cookie("wos_user_id")  # legacy ID cookie, if still set
    return resp


@app.get("/login-hosted", response_model=None)
async def login_hosted(
    request: Request,
    cli_callback: Optional[str] = None,
) -> Any:
    # Store the CLI callback URL in the session if provided
    if cli_callback and request is not None:
        # Save in session dict
        request.state.session["cli_callback"] = cli_callback

    # Generate the hosted authentication URL via the WorkOS SDK
    authorization_url = workos.user_management.get_authorization_url(
        redirect_uri=settings.WORKOS_REDIRECT_URI,
        provider="authkit",
    )
    return RedirectResponse(authorization_url)


@app.get("/health")
async def health() -> Dict[str, Any]:
    return {"status": "ok"}


@app.get("/dashboard")
async def dashboard(
    session: SessionResponse = Depends(get_current_user),
) -> Dict[str, Any]:
    """Protected route that requires authentication.
    Uses the get_current_user dependency to ensure user is authenticated.
    """
    user = session.user
    current_org = session.current_org

    return {
        "message": "Welcome to your dashboard",
        "user": {
            "id": user.id,
            "email": user.email,
            "first_name": user.first_name,
            "last_name": user.last_name,
        },
        "organization": current_org
        and {
            "id": current_org.id,
            "name": current_org.name,
        },
    }


@app.options("/api/me")
async def options_current_user() -> Dict[str, Any]:
    """Handle CORS preflight requests for the /api/me endpoint."""
    return {}


@app.get("/me", response_model=SessionResponse)
async def get_me(
    session: SessionResponse = Depends(get_current_user),
) -> SessionResponse:
    """Root-level endpoint for the user profile (for compatibility)."""
    # Reuse the session endpoint's implementation to ensure consistency
    return session

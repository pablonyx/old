"""Health check endpoints for deployment verification."""

from typing import Any, Dict

from fastapi import APIRouter, Response
from sqlalchemy import text

from backend.app.core.db import SessionLocal
from backend.app.redis_client import get_redis

router = APIRouter()


@router.get("/health")
async def health_check() -> Dict[str, Any]:
    """Basic health check."""
    return {"status": "healthy", "service": "api"}


@router.get("/health/detailed")
async def detailed_health_check(response: Response) -> Dict[str, Any]:
    """Detailed health check for deployment validation."""
    checks = {"api": True, "database": False, "redis": False, "workers": False}

    # Check database
    try:
        db = SessionLocal()
        db.execute(text("SELECT 1"))
        db.close()
        checks["database"] = True
    except Exception:
        pass

    # Check Redis
    try:
        redis = await get_redis()
        await redis.ping()
        checks["redis"] = True
    except Exception:
        pass

    # Check if workers are processing
    try:
        redis = await get_redis()
        queue_size = await redis.llen("celery")
        checks["workers"] = queue_size is not None
    except Exception:
        pass

    # Set status code based on health
    all_healthy = all(checks.values())
    response.status_code = 200 if all_healthy else 503

    return {"status": "healthy" if all_healthy else "degraded", "checks": checks}

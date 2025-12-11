"""Tests for Schedules endpoints."""
from fastapi.testclient import TestClient

from backend.app.main import app

client = TestClient(app)


def test_api_router_includes_schedules() -> None:
    routes = [r for r in app.routes if hasattr(r, "path")]
    schedule_routes = [r for r in routes if "/schedules" in r.path]
    assert schedule_routes, "No schedule routes found"

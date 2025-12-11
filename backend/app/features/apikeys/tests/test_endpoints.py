"""Tests for API Keys endpoints."""

from fastapi.testclient import TestClient

from backend.app.main import app

client = TestClient(app)


def test_api_router_includes_apikeys() -> None:
    """Verify that API router includes apikeys endpoints."""
    # This is a basic test to ensure our refactoring didn't break routing
    routes = [route for route in app.routes if hasattr(route, "path")]
    apikey_routes = [route for route in routes if "/api/v1/apikeys" in route.path]

    # There should be at least one apikeys route
    assert len(apikey_routes) > 0, "No API key routes found"

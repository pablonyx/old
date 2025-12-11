"""Tests for Users endpoints."""

from fastapi.testclient import TestClient

from backend.app.main import app

client = TestClient(app)


def test_api_router_includes_users() -> None:
    """Verify that API router includes user profile endpoints."""
    routes = [route for route in app.routes if hasattr(route, "path")]

    # Profile endpoints
    me_routes = [route for route in routes if "/me" in route.path]

    # There should be user profile routes
    assert len(me_routes) > 0, "No user profile routes found"

    # Check for specific endpoints
    me_get_route = [
        route for route in me_routes if route.path == "/me" and route.methods == {"GET"}
    ]
    me_patch_route = [
        route
        for route in me_routes
        if route.path == "/me" and route.methods == {"PATCH"}
    ]

    assert len(me_get_route) > 0, "GET /me endpoint not found"
    assert len(me_patch_route) > 0, "PATCH /me endpoint not found"

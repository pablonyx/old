"""Tests for Queue endpoints."""

from fastapi.testclient import TestClient

from backend.app.main import app

client = TestClient(app)


def test_api_router_includes_queue() -> None:
    """Verify that API router includes queue endpoints."""
    routes = [route for route in app.routes if hasattr(route, "path")]

    # Queue endpoints
    queue_routes = [route for route in routes if "/api/queue" in route.path]

    # There should be queue routes
    assert len(queue_routes) > 0, "No queue routes found"

    # Check for specific endpoints
    queue_post_route = [
        route
        for route in queue_routes
        if route.path == "/api/queue" and "POST" in route.methods
    ]
    queue_get_route = [
        route
        for route in queue_routes
        if "{job_id}" in route.path and "GET" in route.methods
    ]

    assert len(queue_post_route) > 0, "POST /api/queue endpoint not found"
    assert len(queue_get_route) > 0, "GET /api/queue/{job_id} endpoint not found"

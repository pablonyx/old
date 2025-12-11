"""Tests for Organizations endpoints."""

from fastapi.testclient import TestClient

from backend.app.main import app

client = TestClient(app)


def test_api_router_includes_organizations() -> None:
    """Verify that API router includes organizations endpoints."""
    routes = [route for route in app.routes if hasattr(route, "path")]

    # Organization routes pattern
    org_routes = [route for route in routes if "/orgs" in route.path]

    # There should be organization routes
    assert len(org_routes) > 0, "No organization routes found"

    # Check for some key endpoints
    members_routes = [route for route in org_routes if "/members" in route.path]
    assert len(members_routes) > 0, "No organization members routes found"

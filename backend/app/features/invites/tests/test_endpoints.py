"""Tests for Invites endpoints."""

from fastapi.testclient import TestClient

from backend.app.main import app

client = TestClient(app)


def test_api_router_includes_invites() -> None:
    """Verify that API router includes invites endpoints."""
    routes = [route for route in app.routes if hasattr(route, "path")]
    invite_routes = [
        route for route in routes if "/orgs/" in route.path and "/invites" in route.path
    ]
    my_invite_routes = [route for route in routes if "/invites/mine" in route.path]
    accept_invite_routes = [
        route for route in routes if "/invites/accept" in route.path
    ]

    # There should be organization invites routes
    assert len(invite_routes) > 0, "No organization invite routes found"

    # There should be a route for getting your invites
    assert len(my_invite_routes) > 0, "No my invites route found"

    # There should be a route for accepting invites
    assert len(accept_invite_routes) > 0, "No accept invite route found"

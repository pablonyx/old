"""Tests for Integrations endpoints."""

from fastapi.testclient import TestClient

from backend.app.main import app

client = TestClient(app)


def test_api_router_includes_integrations() -> None:
    """Verify that API router includes integrations endpoints."""
    routes = [route for route in app.routes if hasattr(route, "path")]

    # Integrations routes pattern
    integration_routes = [route for route in routes if "integrations" in route.path]

    # There should be integration routes
    assert len(integration_routes) > 0, "No integration routes found"

    # Check for Gmail integration endpoints
    gmail_routes = [route for route in integration_routes if "gmail" in route.path]
    assert len(gmail_routes) > 0, "No Gmail integration routes found"

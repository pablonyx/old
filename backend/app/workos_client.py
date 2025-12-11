"""
Mock WorkOS client for development/testing
"""
from workos import WorkOSClient as _WorkOS

from backend.app.core import settings

# Create the client instance (real or mock)
workos = _WorkOS(api_key=settings.WORKOS_API_KEY, client_id=settings.WORKOS_CLIENT_ID)

__all__ = ["workos"]

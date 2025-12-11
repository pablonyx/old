"""Celery worker configuration.

IMPORTANT: This file is being deprecated in favor of backend.app.tasks.__init__.py
Please update any imports to use celery_app from there instead.
This will be removed in a future version.
"""

from backend.app.tasks import celery_app

# Re-export the celery_app for backwards compatibility
__all__ = ["celery_app"]

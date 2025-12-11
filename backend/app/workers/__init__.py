"""
Background task workers for the application.
Contains Celery configuration and task scheduling.
"""
from backend.app.tasks import celery_app

__all__ = ["celery_app"]

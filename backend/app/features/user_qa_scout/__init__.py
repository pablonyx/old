"""User QA Scout - Autonomous web crawler for discovering user flows."""

# Import models to ensure they're registered with SQLAlchemy
from backend.app.features.user_qa_scout.models import ScoutRun, ScoutRunStatus

__all__ = ["ScoutRun", "ScoutRunStatus"]

"""User QA Flow Synthesis - LLM-powered flow extraction from scout logs."""

# Import models to ensure they're registered with SQLAlchemy
from backend.app.features.user_qa_synth.models import UserFlow

__all__ = ["UserFlow"]

"""Database models for recording feature."""

from datetime import datetime
from typing import TYPE_CHECKING, Any, Dict, Optional

from sqlalchemy import JSON, DateTime, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from backend.app.core.db import Base

if TYPE_CHECKING:
    from backend.app.features.tests.models import TestCase


class RecordingSession(Base):
    """Recording session model for future database persistence."""

    __tablename__ = "recording_sessions"

    id: Mapped[int] = mapped_column(primary_key=True)
    session_id: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    studio_session_id: Mapped[str] = mapped_column(String(255), index=True)
    test_case_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("test_cases.id"), nullable=True
    )

    started_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    ended_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)

    event_count: Mapped[int] = mapped_column(Integer, default=0)
    step_count: Mapped[int] = mapped_column(Integer, default=0)

    metadata: Mapped[Dict[str, Any]] = mapped_column(JSON, default=dict)

    # Relationships
    test_case: Mapped["TestCase"] = relationship(back_populates="recording_sessions")

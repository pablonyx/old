"""Database models for Scout runs."""

from __future__ import annotations

import enum
import uuid
from typing import Any, Dict, Optional

from sqlalchemy import DateTime, Enum, ForeignKey, Integer, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.sql import func

from backend.app.core.db import Base


class ScoutRunStatus(enum.Enum):
    """Status of a scout run."""

    PENDING = "pending"
    RUNNING = "running"
    COMPLETED = "completed"
    FAILED = "failed"


class ScoutRun(Base):
    """A scout run that explores a website to discover user flows."""

    __tablename__ = "scout_runs"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    organization_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    suite_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("suites.id", ondelete="SET NULL"), nullable=True, index=True
    )
    entry_url: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[ScoutRunStatus] = mapped_column(
        Enum(ScoutRunStatus), default=ScoutRunStatus.PENDING, nullable=False
    )
    pages_discovered: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    events_captured: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    max_pages: Mapped[int] = mapped_column(Integer, default=200, nullable=False)
    log_url: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    error_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    run_metadata: Mapped[Optional[Dict[str, Any]]] = mapped_column(
        "metadata", JSONB, nullable=True
    )  # Store auth module info and other metadata

    started_at: Mapped[Optional[DateTime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    ended_at: Mapped[Optional[DateTime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    # Relationships
    organization = relationship("Organization", back_populates="scout_runs")
    suite = relationship("Suite")
    user_flows = relationship(
        "UserFlow", back_populates="scout_run", cascade="all, delete-orphan"
    )

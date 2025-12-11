"""Database models for Swarm execution."""

from __future__ import annotations

import enum
import uuid
from typing import Optional

from sqlalchemy import DateTime, Enum, ForeignKey, Integer, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.sql import func

from backend.app.core.db import Base


class PersonaType(enum.Enum):
    """Types of personas for swarm execution."""

    SPEED_DEMON = "speed_demon"
    MOBILE_THUMB = "mobile_thumb"
    CAREFUL_READER = "careful_reader"
    CHAOS_USER = "chaos_user"


class FlowRunStatus(enum.Enum):
    """Status of a flow run."""

    PENDING = "pending"
    RUNNING = "running"
    COMPLETED = "completed"
    FAILED = "failed"


class FlowRun(Base):
    """An execution of a user flow with a specific persona."""

    __tablename__ = "flow_runs"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_flow_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("user_flows.id", ondelete="CASCADE"),
        nullable=False,
    )
    swarm_job_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("swarm_jobs.id", ondelete="SET NULL"),
        nullable=True,
    )

    persona: Mapped[PersonaType] = mapped_column(Enum(PersonaType), nullable=False)
    status: Mapped[FlowRunStatus] = mapped_column(
        Enum(FlowRunStatus), default=FlowRunStatus.PENDING, nullable=False
    )

    # Execution metrics
    duration_ms: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    steps_completed: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    rage_click_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    error_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    # Iteration tracking for swarm runs
    completed_iterations: Mapped[int] = mapped_column(
        Integer, default=0, nullable=False
    )
    total_iterations: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)

    # First error details (if any)
    first_error_step: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    first_error_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    started_at: Mapped[Optional[DateTime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    ended_at: Mapped[Optional[DateTime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    # Relationships
    user_flow = relationship("UserFlow", back_populates="flow_runs")
    swarm_job = relationship("SwarmJob", back_populates="flow_runs")

"""Database models for User Flows."""

from __future__ import annotations

import uuid
from typing import Any, Dict, List, Optional

from sqlalchemy import DateTime, Float, ForeignKey, Text
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.sql import func

from backend.app.core.db import Base


class UserFlow(Base):
    """A synthesized user flow discovered by analyzing scout logs."""

    __tablename__ = "user_flows"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    scout_run_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("scout_runs.id", ondelete="CASCADE"),
        nullable=False,
    )
    suite_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("suites.id", ondelete="CASCADE"), nullable=True, index=True
    )
    title: Mapped[str] = mapped_column(Text, nullable=False)
    url_path: Mapped[str] = mapped_column(
        Text, nullable=False
    )  # Starting URL path for the flow
    description: Mapped[str] = mapped_column(Text, nullable=False)
    steps_json: Mapped[List[Dict[str, Any]]] = mapped_column(
        JSONB, nullable=False
    )  # [{action, selector, value, hint}]
    source_test_ids: Mapped[Optional[List[int]]] = mapped_column(JSONB, nullable=True)
    step_count: Mapped[Optional[int]] = mapped_column(nullable=True)
    confidence_score: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    file_ids: Mapped[Optional[List[int]]] = mapped_column(
        JSONB, nullable=True
    )  # Associated file IDs
    related_file_context: Mapped[Optional[str]] = mapped_column(
        Text, nullable=True
    )  # File content/analysis

    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    # Relationships
    scout_run = relationship("ScoutRun", back_populates="user_flows")
    suite = relationship("Suite")
    flow_runs = relationship(
        "FlowRun", back_populates="user_flow", cascade="all, delete-orphan"
    )

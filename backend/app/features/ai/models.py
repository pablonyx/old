"""Database models for AI features."""

from datetime import datetime
from enum import Enum as PyEnum
from typing import Any, Dict, List, Optional

from sqlalchemy import JSON, Boolean, DateTime, Enum, ForeignKey, Integer, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from backend.app.core.db import Base
from backend.app.features.organizations.models import Organization
from backend.app.features.suites.models import Suite
from backend.app.features.tests.models import TestCase
from backend.app.features.users.models import User


class DraftTestStatus(str, PyEnum):
    """Status of a draft test."""

    PENDING = "pending"
    GENERATING = "generating"  # Changed from IN_PROGRESS
    WAITING_CLARIFICATION = "waiting_clarification"
    COMPLETED = "completed"
    FAILED = "failed"
    PROMOTED = "promoted"


class DraftTest(Base):
    """Model for AI-generated test drafts."""

    __tablename__ = "draft_tests"

    id: Mapped[int] = mapped_column(Integer, primary_key=True)
    job_id: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    organization_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("organizations.id", ondelete="CASCADE"), index=True
    )
    suite_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("suites.id", ondelete="CASCADE"), index=True, nullable=True
    )
    created_by_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), index=True
    )

    # Generation details
    goal: Mapped[str] = mapped_column(Text, nullable=False)
    base_url: Mapped[str] = mapped_column(String(1024), nullable=False)
    status: Mapped[DraftTestStatus] = mapped_column(
        Enum(DraftTestStatus), default=DraftTestStatus.PENDING, nullable=False
    )

    # Generated content
    test_yaml: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    test_json: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSON, nullable=True)

    # Auth module configuration
    config_auth_module_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("test_cases.id", ondelete="SET NULL"), nullable=True
    )
    
    # Failover fields
    is_failover: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    parent_test_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("test_cases.id", ondelete="SET NULL"), nullable=True
    )
    parent_run_id: Mapped[Optional[str]] = mapped_column(
        String(255), ForeignKey("runs.id", ondelete="SET NULL"), nullable=True
    )

    # Metadata
    exploration_history: Mapped[Optional[List[Dict[str, Any]]]] = mapped_column(
        JSON, nullable=True
    )
    clarifications: Mapped[Optional[List[Dict[str, Any]]]] = mapped_column(
        JSON, nullable=True
    )
    clarification_question: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    error_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    # Recording data
    rrweb_url: Mapped[Optional[str]] = mapped_column(String(1024), nullable=True)
    rrweb_event_count: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    duration_ms: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)

    # Tracking
    started_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime, server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, server_default=func.now(), onupdate=func.now(), nullable=False
    )

    # Relations
    organization: Mapped["Organization"] = relationship(
        "Organization", back_populates="draft_tests"
    )
    suite: Mapped[Optional["Suite"]] = relationship(
        "Suite", back_populates="draft_tests"
    )
    created_by: Mapped["User"] = relationship("User", back_populates="draft_tests")
    config_auth_module: Mapped[Optional["TestCase"]] = relationship(
        "TestCase", foreign_keys=[config_auth_module_id]
    )

    def __repr__(self) -> str:
        return f"<DraftTest(id={self.id}, job_id={self.job_id}, status={self.status})>"

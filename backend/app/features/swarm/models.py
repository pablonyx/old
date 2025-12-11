from __future__ import annotations

import enum
import uuid
from typing import Any, Dict, List, Optional

from sqlalchemy import (
    DateTime,
    Enum,
    ForeignKey,
    Integer,
    String,
    Text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.sql import func

from backend.app.core.db import Base


class SwarmJobStatusEnum(enum.Enum):
    pending = "pending"
    recon = "recon"
    running = "running"
    deduping = "deduping"
    finished = "finished"
    FAILED = "failed"
    PENDING = "pending"
    RECON = "recon"
    RUNNING = "running"
    DEDUPING = "deduping"
    FINISHED = "finished"
    COMPLETED = "completed"
    # FAILED = "failed"


class BugSeverityEnum(enum.Enum):
    low = "low"
    medium = "medium"
    high = "high"
    critical = "critical"


class BugEvidenceTypeEnum(enum.Enum):
    screenshot = "screenshot"
    rrweb = "rrweb"
    console = "console"


class SwarmJob(Base):
    __tablename__ = "swarm_jobs"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    organization_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    suite_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("suites.id", ondelete="CASCADE"), nullable=True, index=True
    )
    base_url: Mapped[str] = mapped_column(String, nullable=False)
    agent_count: Mapped[int] = mapped_column(Integer, nullable=False)
    status: Mapped[SwarmJobStatusEnum] = mapped_column(
        Enum(SwarmJobStatusEnum), default=SwarmJobStatusEnum.pending, nullable=False
    )
    flow_ids: Mapped[Optional[List[str]]] = mapped_column(
        JSONB, nullable=True
    )  # List of UserFlow UUIDs
    job_metadata: Mapped[Optional[Dict[str, Any]]] = mapped_column(
        "metadata", JSONB, nullable=True
    )  # Store auth module info and other metadata
    page_catalog: Mapped[Optional[List[Dict[str, Any]]]] = mapped_column(
        JSONB, nullable=True
    )  # list[{url, summary}]
    started_at: Mapped[Optional[DateTime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    finished_at: Mapped[Optional[DateTime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    # Relationships
    organization = relationship("Organization", back_populates="swarm_jobs")
    suite = relationship("Suite")
    bug_reports = relationship(
        "BugReport", back_populates="swarm_job", cascade="all, delete"
    )
    flow_runs = relationship("FlowRun", back_populates="swarm_job")


class BugReport(Base):
    __tablename__ = "bug_reports"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    swarm_job_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("swarm_jobs.id", ondelete="CASCADE"),
        nullable=False,
    )
    suite_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("suites.id", ondelete="CASCADE"), nullable=True, index=True
    )
    flow_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("user_flows.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    assigned_to_user_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    agent_name: Mapped[str] = mapped_column(String, nullable=False)
    url: Mapped[str] = mapped_column(String, nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    severity: Mapped[BugSeverityEnum] = mapped_column(
        Enum(BugSeverityEnum), nullable=False
    )
    occurrence_count: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    error_type: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    step_info: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSONB, nullable=True)
    reproduction_steps: Mapped[List[str]] = mapped_column(
        JSONB, nullable=False
    )  # list[str]
    first_seen_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    # Relationships
    swarm_job = relationship("SwarmJob", back_populates="bug_reports")
    suite = relationship("Suite")
    user_flow = relationship("UserFlow")
    assigned_to = relationship("User")
    bug_evidence = relationship(
        "BugEvidence", back_populates="bug_report", cascade="all, delete"
    )


class BugEvidence(Base):
    __tablename__ = "bug_evidence"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    bug_report_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("bug_reports.id", ondelete="CASCADE"),
        nullable=False,
    )
    type: Mapped[BugEvidenceTypeEnum] = mapped_column(
        Enum(BugEvidenceTypeEnum), nullable=False
    )
    url: Mapped[str] = mapped_column(String, nullable=False)
    meta: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSONB, nullable=True)
    created_at: Mapped[DateTime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    # Relationships
    bug_report = relationship("BugReport", back_populates="bug_evidence")

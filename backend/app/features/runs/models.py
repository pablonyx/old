from __future__ import annotations

import enum
import uuid
from typing import Any

from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from backend.app.core.db import Base
from backend.app.core.schemas import StepStatus, StepType


class RunStatus(enum.Enum):
    queued = "queued"
    running = "running"
    completed = "completed"
    failed = "failed"
    aborted = "aborted"
    system_exception = "system_exception"


class RunTrigger(enum.Enum):
    manual = "manual"
    cron = "cron"
    ci_push = "ci-push"
    ci_pr = "ci-pr"


class Run(Base):
    __tablename__ = "runs"
    __table_args__ = (Index("ix_runs_org_created", "organization_id", "created_at"),)

    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    organization_id = Column(
        Integer, ForeignKey("organizations.id", ondelete="CASCADE")
    )
    test_version_id = Column(
        Integer, ForeignKey("test_versions.id", ondelete="SET NULL")
    )
    suite_run_id = Column(
        String, ForeignKey("suite_runs.id", ondelete="SET NULL"), nullable=True
    )

    trigger: Any = Column(Enum(RunTrigger), nullable=False)
    environment_id = Column(Integer, ForeignKey("environments.id", ondelete="SET NULL"))
    user_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"))

    status: Any = Column(Enum(RunStatus), default=RunStatus.queued, nullable=False)
    started_at = Column(DateTime(timezone=True))
    ended_at = Column(DateTime(timezone=True))
    duration_ms = Column(Integer)

    # Aggregate counters — filled when run completes
    steps_total = Column(Integer)
    steps_passed = Column(Integer)
    steps_failed = Column(Integer)
    steps_error = Column(Integer)

    # Links to artefact bundle (gzipped NDJSON) for replay
    logs_url = Column(String)
    network_url = Column(String)
    artefacts_url = Column(
        String
    )  # URL to bundle containing logs, network, screenshots

    # NEW: Frame replay URLs
    frames_url = Column(String)  # URL to frames directory
    timeline_url = Column(String)  # URL to timeline.json

    # NEW: rrweb recording URL
    rrweb_url = Column(String)  # URL to rrweb.ndjson.gz

    # Runner / infra metadata
    runner_task_arn = Column(String)
    devtools_url = Column(String)
    spec_hash = Column(String)  # hash the runner received
    ci_meta = Column(
        JSONB
    )  # Additional CI metadata (e.g., branch, commit, base_url_override)

    # NEW: Browser context saved from auth modules
    browser_context = Column(Text)  # JSON string with cookies, storage
    context_saved_at = Column(DateTime(timezone=True))

    # NEW: Scenario table support
    scenario_index = Column(
        Integer, nullable=True
    )  # Which scenario is being run (0-based)
    scenario_name = Column(String, nullable=True)  # Name of the scenario being run
    scenario_data = Column(JSONB, nullable=True)  # The scenario data for this run

    # AI Failover fields
    is_regeneration = Column(Boolean, default=False, nullable=False)
    parent_run_id = Column(
        String, ForeignKey("runs.id", ondelete="SET NULL"), nullable=True
    )

    # Natural Language execution mode
    execution_mode = Column(
        String, nullable=True
    )  # 'natural_language' or null for regular

    # AI failure analysis
    ai_failure_analysis = Column(
        JSONB, nullable=True
    )  # AI-generated analysis of test failure

    # Platform error tracking
    platform_error = Column(String, nullable=True)  # Brief error description
    platform_error_details = Column(JSONB, nullable=True)  # Detailed error information

    created_at = Column(DateTime(timezone=True), server_default=func.now())

    organization = relationship("Organization", back_populates="runs")
    user = relationship("User")
    test_version = relationship("TestVersion")
    environment = relationship("Environment")
    suite_run = relationship("SuiteRun", back_populates="runs")
    step_results = relationship(
        "StepResult", back_populates="run", cascade="all, delete"
    )
    artifacts = relationship("Artifact", back_populates="run", cascade="all, delete")


class StepResult(Base):
    """
    One row per Action executed during a Run.
    Stores minimal searchable data; heavy blobs live in artefact bundle.
    """

    __tablename__ = "step_results"
    __table_args__ = (
        UniqueConstraint("run_id", "action_id", name="uix_step_result_uid"),
    )

    id = Column(Integer, primary_key=True)
    run_id = Column(String, ForeignKey("runs.id", ondelete="CASCADE"), index=True)
    action_id = Column(String, nullable=False)  # same as Action.payload.id
    order = Column(Integer, nullable=False)
    description = Column(Text)  # Step description from the test definition

    verb: Any = Column(Enum(StepType), nullable=True)
    status: Any = Column(Enum(StepStatus), nullable=False)
    error_message = Column(Text)

    started_at = Column(DateTime(timezone=True))
    ended_at = Column(DateTime(timezone=True))
    duration_ms = Column(Integer)

    # Enhanced error tracking and context
    error_details = Column(
        JSONB
    )  # Detailed error information (type, context, suggestions)
    assertion_result = Column(JSONB)  # Assertion-specific results (expected vs actual)
    element_info = Column(JSONB)  # Element context when step involves DOM elements

    # Rich data (keeping for backward compatibility)
    meta = Column(JSONB)  # elementInfo, latency, etc.
    store = Column(JSONB)  # variables captured by STORE verb
    stored_vars = Column(JSONB)  # variables stored during test execution for each step

    # Natural Language execution fields
    agent_reasoning = Column(Text)  # AI's reasoning for this step
    is_nl_generated = Column(
        Boolean, default=False
    )  # Whether step was generated by NL agent
    iteration_number = Column(Integer)  # Which iteration created this step

    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    run = relationship("Run", back_populates="step_results")

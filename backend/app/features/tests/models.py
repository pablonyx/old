from __future__ import annotations

import enum
from typing import Any

import sqlalchemy as sa
from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    Integer,
    String,
    Table,
    Text,
    UniqueConstraint,
    event,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, backref, mapped_column, relationship
from sqlalchemy.sql import func

from backend.app.core.db import Base
from backend.app.core.schemas import StepType


class RunStatus(enum.Enum):
    queued = "queued"
    running = "running"
    completed = "completed"
    failed = "failed"
    aborted = "aborted"


class RunTrigger(enum.Enum):
    manual = "manual"
    cron = "cron"
    ci_push = "ci-push"
    ci_pr = "ci-pr"


class ExecutionMode(enum.Enum):
    steps = "steps"
    natural_language = "natural_language"


# ────────────────────────────────────────────────────────────────────────────
#  Base URL entity
# ────────────────────────────────────────────────────────────────────────────
class BaseUrl(Base):
    __tablename__ = "base_urls"
    __table_args__ = (
        UniqueConstraint("organization_id", "url", name="uix_base_url_org_url"),
        {"extend_existing": True},
    )

    id = Column(Integer, primary_key=True)
    organization_id = Column(
        Integer, ForeignKey("organizations.id", ondelete="CASCADE"), index=True
    )
    url = Column(String, nullable=False)  # "https://api.example.com"
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    organization = relationship("Organization")
    # Relationship to suites is defined in Suite model to avoid circular imports


# ────────────────────────────────────────────────────────────────────────────
#  Author-time entities  (TestCase / TestVersion / Step)
# ────────────────────────────────────────────────────────────────────────────
class TestCase(Base):
    __tablename__ = "test_cases"
    __table_args__ = (
        UniqueConstraint("organization_id", "slug", name="uix_test_slug"),
    )

    id = Column(Integer, primary_key=True)
    organization_id = Column(
        Integer, ForeignKey("organizations.id", ondelete="CASCADE"), index=True
    )
    slug = Column(String, nullable=False)  # /login-flow
    name = Column(String, nullable=False)  # "Login flow"
    description = Column(Text)
    default_tags: Any = Column(ARRAY(String))
    suite_id = Column(
        Integer, ForeignKey("suites.id", ondelete="CASCADE"), nullable=False
    )
    # ───────────────────────────────────────────────────────────
    # Business logic description - explains what the test validates
    # ───────────────────────────────────────────────────────────
    business_logic_description = Column(Text, nullable=True)
    first_saved_at = Column(DateTime(timezone=True), nullable=True)
    # ───────────────────────────────────────────────────────────
    # Optional Auth Module FK – another test that will be run as
    # a pre-amble before this one (login flows, etc.)
    # ───────────────────────────────────────────────────────────
    auth_module_id = Column(
        Integer,
        ForeignKey("test_cases.id", ondelete="SET NULL"),
        nullable=True,
    )
    auth_module = relationship(
        "TestCase",
        foreign_keys=[auth_module_id],
        remote_side=[id],
        backref="dependent_tests",
    )
    suite = relationship("Suite", back_populates="tests", foreign_keys=[suite_id])
    created_by = Column(Integer, ForeignKey("users.id"))
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    organization = relationship("Organization", back_populates="tests")
    versions = relationship(
        "TestVersion",
        back_populates="test_case",
        cascade="all, delete",
        order_by="desc(TestVersion.created_at)",
    )
    # ───────────────────────────────────────────────────────────
    # Relationship with files through FileReference
    # ───────────────────────────────────────────────────────────
    file_references = relationship(
        "FileReference", back_populates="test_case", cascade="all, delete-orphan"
    )
    # Test now belongs directly to Suite via suite_id foreign key

    # NEW: Mark tests as auth modules
    is_auth_module = Column(
        Boolean, default=False, nullable=False, server_default="false"
    )

    # NEW: Mark tests as reusable step modules
    is_step_module = Column(
        Boolean, default=False, nullable=False, server_default="false"
    )

    # NEW: Optional parameters schema for step modules
    step_module_params = Column(
        JSONB, nullable=True
    )  # {"inputs": [...], "outputs": [...]}

    # NEW: Mark tests as setup modules (run before main tests)
    is_setup_module = Column(
        Boolean, default=False, nullable=False, server_default="false"
    )

    # NEW: Mark tests as teardown modules (run after main tests)
    is_teardown_module = Column(
        Boolean, default=False, nullable=False, server_default="false"
    )

    # Development branch test fields
    is_dev_branch_test = Column(
        Boolean, default=False, nullable=False, server_default="false"
    )

    # GitHub integration fields for branch tracking and promotion
    created_from_branch = Column(String(255), nullable=True, index=True)
    created_from_pr = Column(Integer, nullable=True)
    promoted_at = Column(DateTime, nullable=True)
    promoted_to_production = Column(
        Boolean, default=False, nullable=False, server_default="false"
    )
    github_repo = Column(String(255), nullable=True, index=True)
    expected_redirect_url = Column(String(500), nullable=True)
    login_start_url = Column(String(500), nullable=True)

    # NEW: Test dependencies relationship
    dependencies = relationship(
        "TestCase",
        secondary="test_dependencies",
        primaryjoin="TestCase.id==test_dependencies.c.test_id",
        secondaryjoin="TestCase.id==test_dependencies.c.dependency_id",
        backref=backref("dependents", lazy="dynamic"),
        lazy="dynamic",
    )

    # NEW: Scenario table support for data-driven testing
    scenario_table_enabled = Column(
        Boolean, default=False, nullable=False, server_default="false"
    )
    scenario_table_columns = Column(
        JSONB, nullable=True
    )  # [{"name": "URL", "type": "string", "description": "Page URL", "required": true}]
    scenario_table_data = Column(
        JSONB, nullable=True
    )  # [{"id": "1", "enabled": true, "name": "Scenario 1", "data": {"URL": "https://example.com", "TITLE": "Example"}}]

    # Relationship to organizational scenario tables
    scenario_table_links = relationship(
        "TestScenarioTableLink", back_populates="test", cascade="all, delete-orphan"
    )

    # Natural language test execution mode

    execution_mode: Mapped[ExecutionMode] = mapped_column(
        Enum(ExecutionMode),
        default=ExecutionMode.steps,
        nullable=False,
        server_default="steps",
    )


class TestVersion(Base):
    """
    Immutable blob: YAML + generator spec-hash.
    Uniqueness across (test, branch, rev).
    """

    __tablename__ = "test_versions"
    __table_args__ = (
        UniqueConstraint(
            "test_id", "branch", "version_int", name="uix_test_branch_version"
        ),
        Index("ix_test_versions_org", "organization_id"),
    )

    id = Column(Integer, primary_key=True)
    organization_id = Column(
        Integer, ForeignKey("organizations.id", ondelete="CASCADE")
    )
    test_id = Column(Integer, ForeignKey("test_cases.id", ondelete="CASCADE"))
    branch = Column(String, nullable=False)  # main / feature/foo
    version_int = Column(Integer, nullable=False)
    yaml_blob = Column(Text, nullable=False)  # Full test YAML
    spec_hash = Column(String, nullable=True)  # SHA-256 of command_spec used
    author_id = Column(Integer, ForeignKey("users.id"))
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    test_case = relationship("TestCase", back_populates="versions")
    author = relationship("User")
    steps = relationship(
        "Step",
        back_populates="version",
        cascade="all, delete",
        order_by="Step.order",
    )


# Comment out the auto-increment event listener to always use version_int=1
# @event.listens_for(TestVersion, "before_insert")
# def _auto_rev(mapper: Any, connection: Any, target: Any) -> None:
#     """Auto-increment version_int per (test_id, branch)."""
#     max_rev = connection.execute(
#         sa.select(sa.func.coalesce(sa.func.max(TestVersion.version_int), 0))
#         .where(TestVersion.test_id == target.test_id)
#         .where(TestVersion.branch == target.branch)
#     ).scalar_one()
#     target.version_int = max_rev + 1


# New simplified version that always sets version_int=1
@event.listens_for(TestVersion, "before_insert")
def _set_single_version(mapper: Any, connection: Any, target: Any) -> None:
    """Always set version_int=1 for single version mode."""
    target.version_int = 1


class Step(Base):
    __tablename__ = "steps"

    id = Column(Integer, primary_key=True)
    version_id = Column(
        Integer, ForeignKey("test_versions.id", ondelete="CASCADE"), index=True
    )
    order = Column(Integer, nullable=False)  # 0-based
    type: Any = Column(Enum(StepType), nullable=False)
    payload = Column(JSONB, nullable=False)  # YAML fragment (author time)

    version = relationship("TestVersion", back_populates="steps")


# NEW: Test dependency association table
test_dependencies = Table(
    "test_dependencies",
    Base.metadata,
    Column(
        "test_id",
        Integer,
        ForeignKey("test_cases.id", ondelete="CASCADE"),
        primary_key=True,
    ),
    Column(
        "dependency_id",
        Integer,
        ForeignKey("test_cases.id", ondelete="CASCADE"),
        primary_key=True,
    ),
    Column("created_at", DateTime(timezone=True), server_default=func.now()),
    UniqueConstraint("test_id", "dependency_id", name="uix_test_dependency"),
    CheckConstraint("test_id != dependency_id", name="chk_no_self_dependency"),
    Index("ix_test_dependencies_test_id", "test_id"),
    Index("ix_test_dependencies_dependency_id", "dependency_id"),
)


# ────────────────────────────────────────────────────────────────────────────
#  Step Healing entity for AI recovery
# ────────────────────────────────────────────────────────────────────────────
class StepHealing(Base):
    __tablename__ = "step_healings"

    id = Column(Integer, primary_key=True)
    run_id = Column(
        Integer, ForeignKey("runs.id", ondelete="CASCADE"), nullable=False, index=True
    )
    step_id = Column(String(255), nullable=False, index=True)  # payload.id from command
    original_selector = Column(String(1024), nullable=False)
    healed_selector = Column(String(1024), nullable=False)
    applied_at = Column(DateTime(timezone=True), server_default=sa.text("now()"))
    status = Column(
        String(50), nullable=False, default="applied", index=True
    )  # applied | failed
    details = Column(JSONB)  # AI prompt/response, confidence, reason, etc.

    # Relationships
    run = relationship("Run", backref=backref("healings", cascade="all, delete-orphan"))

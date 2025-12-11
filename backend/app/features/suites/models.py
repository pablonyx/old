from __future__ import annotations

import enum
import uuid
from typing import Any

import sqlalchemy as sa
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
from backend.app.features.runs.models import RunStatus, RunTrigger


class NotificationTrigger(enum.Enum):
    """When to send notifications for suite runs."""

    on_failure = "on_failure"
    always = "always"


class Suite(Base):
    __tablename__ = "suites"
    __table_args__ = (
        UniqueConstraint("organization_id", "name", name="uix_suite_org_name"),
    )

    id = Column(Integer, primary_key=True)
    organization_id = Column(
        Integer, ForeignKey("organizations.id", ondelete="CASCADE"), index=True
    )
    name = Column(String, nullable=False)
    description = Column(String)
    selector_type: Any = Column(
        Enum("glob", "list", name="suite_selector_type"), default="list"
    )
    selector_value = Column(Text)  # glob pattern or NULL if list
    default_env_id = Column(Integer, ForeignKey("environments.id"))
    created_by = Column(Integer, ForeignKey("users.id"))
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    notifications_enabled = Column(Boolean, default=False, nullable=False)
    notification_trigger: Any = Column(
        Enum(NotificationTrigger),
        default=NotificationTrigger.on_failure,
        nullable=False,
        server_default="on_failure",
    )
    base_url_id = Column(
        Integer, ForeignKey("base_urls.id", ondelete="SET NULL"), nullable=True
    )
    browser_settings = Column(JSONB, default=dict, nullable=False, server_default="{}")

    # Auth module reuse settings
    default_auth_module_id = Column(
        Integer, ForeignKey("test_cases.id", ondelete="SET NULL"), nullable=True
    )
    enable_auth_module_reuse = Column(Boolean, default=True, nullable=False)
    auth_module_variables = Column(JSONB, nullable=True)  # Store auth credentials

    # Suite-level variables
    variables = Column(JSONB, default=dict, nullable=False, server_default="{}")

    organization = relationship("Organization", back_populates="suites")
    default_env = relationship("Environment")
    base_url = relationship("BaseUrl")
    default_auth_module = relationship(
        "TestCase",
        foreign_keys=[default_auth_module_id],
        post_update=True,
        backref="suites_using_as_auth",
    )
    tests = relationship(
        "TestCase",
        back_populates="suite",
        cascade="all, delete-orphan",
        foreign_keys="TestCase.suite_id",
    )
    suite_runs = relationship("SuiteRun", back_populates="suite", cascade="all, delete")
    draft_tests = relationship(
        "DraftTest", back_populates="suite", cascade="all, delete"
    )


# SuiteTest model removed - tests now have direct suite_id foreign key
# class SuiteTest(Base):
#     __tablename__ = "suite_tests"
#     __table_args__ = (UniqueConstraint("suite_id", "test_id", name="uix_suite_test"),)
#
#     suite_id = Column(
#         Integer, ForeignKey("suites.id", ondelete="CASCADE"), primary_key=True
#     )
#     test_id = Column(
#         Integer, ForeignKey("test_cases.id", ondelete="CASCADE"), primary_key=True
#     )
#
#     suite = relationship("Suite", back_populates="tests")
#     test = relationship("TestCase")


class Schedule(Base):
    __tablename__ = "schedules"

    id = Column(Integer, primary_key=True)
    suite_id = Column(Integer, ForeignKey("suites.id", ondelete="CASCADE"), index=True)
    cron = Column(String, nullable=False)  # e.g. "0 3 * * *"
    timezone = Column(String, default="UTC")
    active = Column(Boolean, default=True)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class SuiteRun(Base):
    """
    Container for multiple test runs executed as part of a suite.
    Tracks aggregate status and metadata for the suite execution.
    """

    __tablename__ = "suite_runs"
    __table_args__ = (
        Index(
            "ix_suite_runs_suite_id_created_at", "suite_id", sa.text("created_at DESC")
        ),
    )

    id = Column(String, primary_key=True, default=lambda: str(uuid.uuid4()))
    suite_id = Column(
        Integer, ForeignKey("suites.id", ondelete="CASCADE"), nullable=True
    )
    trigger: Any = Column(Enum(RunTrigger), nullable=False)
    environment_id = Column(
        Integer, ForeignKey("environments.id", ondelete="SET NULL"), nullable=True
    )
    status: Any = Column(Enum(RunStatus), default=RunStatus.queued, nullable=False)
    started_at = Column(DateTime(timezone=True), nullable=True)
    ended_at = Column(DateTime(timezone=True), nullable=True)
    created_by_id = Column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    ci_meta = Column(JSONB, nullable=True)  # build_number, commit, workflow_url, etc.
    created_at = Column(
        DateTime(timezone=True), server_default=func.now(), nullable=True
    )

    # Relationships
    suite = relationship("Suite", back_populates="suite_runs")
    created_by = relationship("User")
    environment = relationship("Environment")
    runs = relationship(
        "Run",
        back_populates="suite_run",
        cascade="all, delete",
        primaryjoin="Run.suite_run_id == SuiteRun.id",
    )

    @property
    def duration_ms(self) -> int:
        """Calculate the duration in milliseconds if start and end times are available."""
        if self.started_at and self.ended_at:
            return int((self.ended_at - self.started_at).total_seconds() * 1000)
        return 0

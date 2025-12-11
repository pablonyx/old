from __future__ import annotations

from typing import Any

from sqlalchemy import (
    JSON,
    Column,
    DateTime,
    Enum,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from backend.app.core.db import Base
from backend.app.features.users.models import Role


class Organization(Base):
    __tablename__ = "organizations"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)
    slug = Column(String, unique=True, index=True)
    logo_url = Column(String)
    preferences = Column(JSON, nullable=False, default=lambda: {"raw_code": False})
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    # Organization variables (encrypted)
    variables_ciphertext = Column(Text, nullable=True)
    variables_updated_at = Column(DateTime(timezone=True), nullable=True)
    variables_updated_by = Column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )

    # Relationships
    users = relationship(
        "Membership", back_populates="organization", cascade="all, delete"
    )
    invites = relationship(
        "Invite", back_populates="organization", cascade="all, delete"
    )
    # Back-references
    environments = relationship(
        "Environment", back_populates="organization", cascade="all, delete"
    )
    tests = relationship(
        "TestCase", back_populates="organization", cascade="all, delete"
    )
    suites = relationship("Suite", back_populates="organization", cascade="all, delete")
    runs = relationship("Run", back_populates="organization", cascade="all, delete")
    api_keys = relationship("ApiKey", back_populates="organization")
    gmail_integration = relationship(
        "GmailIntegration",
        back_populates="organization",
        uselist=False,
        cascade="all, delete",
    )
    linear_integration = relationship(
        "LinearIntegration",
        back_populates="organization",
        uselist=False,
        cascade="all, delete",
    )
    slack_integration = relationship(
        "SlackIntegration",
        back_populates="organization",
        uselist=False,
        cascade="all, delete",
    )
    scenario_tables = relationship(
        "ScenarioTable",
        back_populates="organization",
        cascade="all, delete",
    )
    draft_tests = relationship(
        "DraftTest",
        back_populates="organization",
        cascade="all, delete",
    )
    swarm_jobs = relationship(
        "SwarmJob",
        back_populates="organization",
        cascade="all, delete",
    )
    scout_runs = relationship(
        "ScoutRun",
        back_populates="organization",
        cascade="all, delete",
        lazy="dynamic",
    )


class Membership(Base):
    __tablename__ = "memberships"
    __table_args__ = (
        UniqueConstraint("user_id", "organization_id", name="uix_membership"),
    )

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    organization_id = Column(
        Integer, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    role: Any = Column(Enum(Role), default=Role.member, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    user = relationship("User", back_populates="organizations")
    organization = relationship("Organization", back_populates="users")

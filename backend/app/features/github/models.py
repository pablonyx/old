"""GitHub integration models."""
from __future__ import annotations

from typing import Any

from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    String,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from backend.app.core.db import Base


class GitHubInstallation(Base):
    """GitHub App installation information."""

    __tablename__ = "github_installations"
    __table_args__ = (
        UniqueConstraint("organization_id", "installation_id", name="uix_org_installation"),
    )

    id = Column(Integer, primary_key=True)
    organization_id = Column(
        Integer, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    installation_id = Column(Integer, unique=True, nullable=False)  # GitHub App installation ID
    account_name = Column(String(255), nullable=False)  # GitHub org/user name
    account_type = Column(String(50))  # "Organization" or "User"
    repositories: Any = Column(JSONB)  # List of accessible repos
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

    # Relationships
    organization = relationship("Organization")
    configurations = relationship("GitHubRepoConfig", back_populates="installation", cascade="all, delete")


class GitHubRepoConfig(Base):
    """Configuration for GitHub repository integration."""

    __tablename__ = "github_repo_configs"
    __table_args__ = (
        UniqueConstraint("installation_id", "repo_full_name", name="uix_installation_repo"),
    )

    id = Column(Integer, primary_key=True)
    installation_id = Column(
        Integer, ForeignKey("github_installations.id", ondelete="CASCADE"), nullable=False
    )
    repo_full_name = Column(String(255), nullable=False)  # owner/repo
    default_suite_id = Column(Integer, ForeignKey("suites.id", ondelete="SET NULL"))
    pr_checks_enabled = Column(Boolean, default=True, nullable=False)
    auto_promote_on_merge = Column(Boolean, default=True, nullable=False)
    staging_url_pattern = Column(String(255))  # e.g., "https://{branch}-preview.vercel.app"
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())

    # Relationships
    installation = relationship("GitHubInstallation", back_populates="configurations")
    suite = relationship("Suite")

"""GitHub integration schemas."""
from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class GitHubInstallationBase(BaseModel):
    """Base schema for GitHub installation."""

    installation_id: int
    account_name: str
    account_type: str
    repositories: Optional[List[str]] = None


class GitHubInstallationCreate(GitHubInstallationBase):
    """Schema for creating GitHub installation."""

    pass


class GitHubInstallationRead(GitHubInstallationBase):
    """Schema for reading GitHub installation."""

    id: int
    organization_id: int
    created_at: datetime
    updated_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class GitHubRepoConfigBase(BaseModel):
    """Base schema for repository configuration."""

    default_suite_id: Optional[int] = None
    pr_checks_enabled: bool = True
    auto_promote_on_merge: bool = True
    staging_url_pattern: Optional[str] = None


class GitHubRepoConfigCreate(GitHubRepoConfigBase):
    """Schema for creating repository configuration."""

    repo_full_name: str


class GitHubRepoConfigUpdate(GitHubRepoConfigBase):
    """Schema for updating repository configuration."""

    pass


class GitHubRepoConfigRead(GitHubRepoConfigBase):
    """Schema for reading repository configuration."""

    id: int
    installation_id: int
    repo_full_name: str
    created_at: datetime
    updated_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class GitHubWebhookPayload(BaseModel):
    """Base schema for GitHub webhook payloads."""

    action: str
    installation: Optional[Dict[str, Any]] = None
    repository: Optional[Dict[str, Any]] = None
    sender: Dict[str, Any]


class PromoteByBranchRequest(BaseModel):
    """Request schema for promoting tests by branch."""

    branch_name: str = Field(..., description="Branch name to promote tests from")
    repo_full_name: str = Field(..., description="Full repository name (owner/repo)")


class PromoteByBranchResponse(BaseModel):
    """Response schema for promoting tests by branch."""

    promoted_count: int
    tests: List[Dict[str, Any]]


class TestPromotionStatus(BaseModel):
    """Schema for test promotion status."""

    is_dev_branch_test: bool
    created_from_branch: Optional[str] = None
    created_from_pr: Optional[int] = None
    promoted_to_production: bool
    promoted_at: Optional[datetime] = None
    github_repo: Optional[str] = None

"""GitHub integration endpoints."""
import hashlib
import hmac
from typing import Any, Dict

from fastapi import APIRouter, Depends, Header, HTTPException, Request, status
from sqlalchemy.orm import Session

from backend.app.core.category_logger import get_logger
from backend.app.core.config import settings
from backend.app.core.db import get_db

logger = get_logger(__name__)
from backend.app.core.security import get_current_user
from backend.app.features.users.schemas import SessionResponse

from .schemas import (
    GitHubInstallationRead,
    GitHubRepoConfigCreate,
    GitHubRepoConfigRead,
    GitHubRepoConfigUpdate,
)
from .service import GitHubService

router = APIRouter(prefix="/api/v1/github", tags=["github"])


def verify_github_signature(body: bytes, signature: str) -> bool:
    """Verify GitHub webhook signature."""
    if not settings.GITHUB_WEBHOOK_SECRET:
        # If no secret configured, skip verification (dev only)
        return True

    expected = hmac.new(
        settings.GITHUB_WEBHOOK_SECRET.encode(), body, hashlib.sha256
    ).hexdigest()
    return hmac.compare_digest(f"sha256={expected}", signature or "")


@router.post("/webhook")
async def github_webhook(
    request: Request,
    x_hub_signature_256: str = Header(None),
    x_github_event: str = Header(None),
    db: Session = Depends(get_db),
) -> Dict[str, str]:
    """
    Handle GitHub webhooks.

    Processes various GitHub events including:
    - installation: App installation/uninstallation
    - pull_request: PR opened/closed/merged
    - check_run: Test rerequests
    """
    body = await request.body()

    # Verify signature in production
    if settings.ENV != "development":
        if not verify_github_signature(body, x_hub_signature_256):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid signature"
            )

    payload = await request.json()
    service = GitHubService(db)

    try:
        if x_github_event == "installation":
            # Handle app installation/uninstallation
            await service.handle_installation(payload)

        elif x_github_event == "pull_request":
            action = payload.get("action")
            if action in ["opened", "synchronize", "reopened"]:
                # Create check run for PR
                await service.create_pr_check(payload)
            elif action == "closed" and payload.get("pull_request", {}).get("merged"):
                # Promote tests created on this branch
                await service.promote_branch_tests(payload)

        elif x_github_event == "check_run":
            if payload.get("action") == "rerequested":
                # Re-run tests
                await service.rerun_check(payload)

        return {"status": "ok"}

    except Exception as e:
        # Log error but return 200 to prevent GitHub retries
        logger.error("Error processing webhook", error=str(e))
        return {"status": "error", "message": str(e)}


@router.post("/app/setup")
async def setup_github_app(
    installation_id: int,
    code: str,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> Dict[str, Any]:
    """
    Complete GitHub App setup after OAuth flow.

    Called after user authorizes the GitHub App installation.
    """
    service = GitHubService(db)
    installation = await service.complete_setup(
        installation_id, code, current_user.organization_id
    )
    return {"installation": GitHubInstallationRead.from_orm(installation)}


@router.get("/installations")
async def get_github_installations(
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> Dict[str, Any]:
    """Get GitHub installations for the current organization."""
    service = GitHubService(db)
    installations = service.get_installations(current_user.organization_id)
    return {
        "installations": [
            GitHubInstallationRead.from_orm(inst) for inst in installations
        ]
    }


@router.get("/repos")
async def get_configured_repos(
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> Dict[str, Any]:
    """Get configured repositories for the current organization."""
    service = GitHubService(db)
    configs = service.get_repo_configs(current_user.organization_id)
    return {
        "repositories": [GitHubRepoConfigRead.from_orm(config) for config in configs]
    }


@router.post("/repos/configure")
async def configure_repository(
    config: GitHubRepoConfigCreate,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> GitHubRepoConfigRead:
    """Configure a GitHub repository for test automation."""
    service = GitHubService(db)

    # Verify user has access to this repository
    if not service.verify_repo_access(
        current_user.organization_id, config.repo_full_name
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied to this repository",
        )

    repo_config = service.configure_repository(current_user.organization_id, config)
    return GitHubRepoConfigRead.from_orm(repo_config)


@router.put("/repos/{repo_full_name:path}/config")
async def update_repository_config(
    repo_full_name: str,
    config: GitHubRepoConfigUpdate,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> GitHubRepoConfigRead:
    """Update repository configuration."""
    service = GitHubService(db)

    # Verify user has access
    if not service.verify_repo_access(current_user.organization_id, repo_full_name):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied to this repository",
        )

    updated_config = service.update_repo_config(repo_full_name, config)
    if not updated_config:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Repository configuration not found",
        )

    return GitHubRepoConfigRead.from_orm(updated_config)

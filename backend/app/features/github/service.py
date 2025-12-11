"""GitHub integration service."""
from datetime import datetime
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from backend.app.core.category_logger import get_logger
from backend.app.core.config import settings

logger = get_logger(__name__)
from backend.app.features.suites.crud import get_suite_by_id
from backend.app.features.tests.models import TestCase

from .models import GitHubInstallation, GitHubRepoConfig
from .schemas import GitHubRepoConfigCreate, GitHubRepoConfigUpdate


class GitHubService:
    """Service for GitHub integration operations."""

    def __init__(self, db: Session):
        self.db = db

    async def handle_installation(self, payload: Dict[str, Any]) -> None:
        """Handle GitHub App installation webhook."""
        action = payload.get("action")
        installation = payload.get("installation", {})

        if action == "created":
            # App was installed
            await self._create_installation(installation, payload.get("repositories", []))
        elif action == "deleted":
            # App was uninstalled
            await self._delete_installation(installation.get("id"))

    async def create_pr_check(self, payload: Dict[str, Any]) -> None:
        """Create a check run for a pull request."""
        pr = payload.get("pull_request", {})
        repo = payload.get("repository", {})

        # Get repository configuration
        config = self._get_repo_config(repo.get("full_name"))
        if not config or not config.pr_checks_enabled:
            return

        # Create pending check run via GitHub API
        # This would use the GitHub API client to create a check
        # For now, we'll just log the intent
        logger.info("Would create check run for PR", pr_number=pr.get('number'), repo=repo.get('full_name'))

    async def promote_branch_tests(self, payload: Dict[str, Any]) -> None:
        """Promote tests created on a branch when PR is merged."""
        pr = payload.get("pull_request", {})
        repo = payload.get("repository", {})

        # Get repository configuration
        config = self._get_repo_config(repo.get("full_name"))
        if not config or not config.auto_promote_on_merge:
            return

        branch_name = pr.get("head", {}).get("ref")
        if not branch_name:
            return

        # Find and promote tests
        tests = self.db.query(TestCase).filter(
            TestCase.created_from_branch == branch_name,
            TestCase.github_repo == repo.get("full_name"),
            TestCase.promoted_to_production == False
        ).all()

        promoted_count = 0
        for test in tests:
            test.promoted_to_production = True
            test.promoted_at = datetime.utcnow()

            # Clear dev branch settings
            test.is_dev_branch_test = False
            test.dev_override_base_url = None
            test.dev_branch_name = None

            promoted_count += 1

        self.db.commit()
        logger.info("Promoted tests from branch", promoted_count=promoted_count, branch_name=branch_name)

    async def rerun_check(self, payload: Dict[str, Any]) -> None:
        """Handle check run re-request."""
        check_run = payload.get("check_run", {})
        # Would trigger a new test run here
        logger.info("Would re-run check", check_id=check_run.get('id'))

    async def complete_setup(
        self,
        installation_id: int,
        code: str,
        organization_id: int
    ) -> GitHubInstallation:
        """Complete GitHub App setup after OAuth."""
        # In a real implementation, we would:
        # 1. Exchange code for access token
        # 2. Get installation details from GitHub API
        # 3. Store the installation

        # For now, create a placeholder
        installation = GitHubInstallation(
            organization_id=organization_id,
            installation_id=installation_id,
            account_name="placeholder",
            account_type="Organization",
            repositories=[]
        )
        self.db.add(installation)
        self.db.commit()
        self.db.refresh(installation)
        return installation

    def get_installations(self, organization_id: int) -> List[GitHubInstallation]:
        """Get all GitHub installations for an organization."""
        return self.db.query(GitHubInstallation).filter(
            GitHubInstallation.organization_id == organization_id
        ).all()

    def get_repo_configs(self, organization_id: int) -> List[GitHubRepoConfig]:
        """Get all repository configurations for an organization."""
        return (
            self.db.query(GitHubRepoConfig)
            .join(GitHubInstallation)
            .filter(GitHubInstallation.organization_id == organization_id)
            .all()
        )

    def verify_repo_access(self, organization_id: int, repo_full_name: str) -> bool:
        """Verify organization has access to a repository."""
        # Check if any installation has access to this repo
        installation = (
            self.db.query(GitHubInstallation)
            .filter(
                GitHubInstallation.organization_id == organization_id,
                GitHubInstallation.repositories.contains([repo_full_name])
            )
            .first()
        )
        return installation is not None

    def configure_repository(
        self,
        organization_id: int,
        config: GitHubRepoConfigCreate
    ) -> GitHubRepoConfig:
        """Configure a repository for test automation."""
        # Find the installation that has access to this repo
        installation = (
            self.db.query(GitHubInstallation)
            .filter(
                GitHubInstallation.organization_id == organization_id,
                GitHubInstallation.repositories.contains([config.repo_full_name])
            )
            .first()
        )

        if not installation:
            raise ValueError("No installation found with access to this repository")

        # Create or update configuration
        repo_config = self.db.query(GitHubRepoConfig).filter(
            GitHubRepoConfig.installation_id == installation.id,
            GitHubRepoConfig.repo_full_name == config.repo_full_name
        ).first()

        if not repo_config:
            repo_config = GitHubRepoConfig(
                installation_id=installation.id,
                repo_full_name=config.repo_full_name
            )
            self.db.add(repo_config)

        # Update configuration
        for field, value in config.dict(exclude={"repo_full_name"}).items():
            if value is not None:
                setattr(repo_config, field, value)

        self.db.commit()
        self.db.refresh(repo_config)
        return repo_config

    def update_repo_config(
        self,
        repo_full_name: str,
        update: GitHubRepoConfigUpdate
    ) -> Optional[GitHubRepoConfig]:
        """Update repository configuration."""
        repo_config = self.db.query(GitHubRepoConfig).filter(
            GitHubRepoConfig.repo_full_name == repo_full_name
        ).first()

        if not repo_config:
            return None

        for field, value in update.dict(exclude_unset=True).items():
            setattr(repo_config, field, value)

        self.db.commit()
        self.db.refresh(repo_config)
        return repo_config

    def _get_repo_config(self, repo_full_name: str) -> Optional[GitHubRepoConfig]:
        """Get repository configuration by full name."""
        return self.db.query(GitHubRepoConfig).filter(
            GitHubRepoConfig.repo_full_name == repo_full_name
        ).first()

    async def _create_installation(
        self,
        installation: Dict[str, Any],
        repositories: List[Dict[str, Any]]
    ) -> None:
        """Create a new GitHub installation record."""
        # Extract repository names
        repo_names = [repo.get("full_name") for repo in repositories if repo.get("full_name")]

        # Create installation
        db_installation = GitHubInstallation(
            installation_id=installation.get("id"),
            account_name=installation.get("account", {}).get("login", ""),
            account_type=installation.get("account", {}).get("type", ""),
            repositories=repo_names
        )
        self.db.add(db_installation)
        self.db.commit()

    async def _delete_installation(self, installation_id: int) -> None:
        """Delete a GitHub installation and its configurations."""
        installation = self.db.query(GitHubInstallation).filter(
            GitHubInstallation.installation_id == installation_id
        ).first()

        if installation:
            self.db.delete(installation)
            self.db.commit()

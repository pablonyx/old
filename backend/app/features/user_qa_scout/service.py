"""Business logic for Scout runs."""

from typing import Any, Dict, Optional
from uuid import UUID

import structlog
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.features.user_qa_scout.models import ScoutRun, ScoutRunStatus
from backend.app.features.user_qa_scout.schemas import (
    ScoutRunCreate,
    ScoutRunUpdate,
)

logger = structlog.get_logger(__name__)


class ScoutService:
    """Service for managing scout runs."""

    def create_scout_run(
        self,
        db: Session,
        organization_id: int,
        data: ScoutRunCreate,
        suite_id: Optional[int] = None,
        auth_module_id: Optional[int] = None,
        auth_variables: Optional[Dict[str, Any]] = None,
    ) -> ScoutRun:
        """Create a new scout run."""
        scout_run = ScoutRun(
            organization_id=organization_id,
            entry_url=str(data.entry_url),
            max_pages=data.max_pages,
            status=ScoutRunStatus.PENDING,
            suite_id=suite_id,  # Add suite context
        )

        db.add(scout_run)
        db.commit()
        db.refresh(scout_run)

        # Store auth module info in metadata for the executor
        if auth_module_id:
            scout_run.run_metadata = {
                "auth_module_id": auth_module_id,
                "auth_variables": auth_variables or {},
            }
            db.commit()

        logger.info(
            "Created scout run",
            run_id=str(scout_run.id),
            organization_id=organization_id,
            entry_url=str(data.entry_url),
            suite_id=suite_id,
            auth_module_id=auth_module_id,
        )

        return scout_run

    def get_scout_run(
        self,
        db: Session,
        run_id: UUID,
        organization_id: Optional[int] = None,
    ) -> Optional[ScoutRun]:
        """Get a scout run by ID."""
        query = select(ScoutRun).where(ScoutRun.id == run_id)

        if organization_id is not None:
            query = query.where(ScoutRun.organization_id == organization_id)

        result = db.execute(query)
        return result.scalar_one_or_none()

    def list_scout_runs(
        self,
        db: Session,
        organization_id: int,
        limit: int = 20,
        offset: int = 0,
    ) -> list[ScoutRun]:
        """List scout runs for an organization."""
        query = (
            select(ScoutRun)
            .where(ScoutRun.organization_id == organization_id)
            .order_by(ScoutRun.created_at.desc())
            .limit(limit)
            .offset(offset)
        )

        result = db.execute(query)
        return list(result.scalars().all())

    def update_scout_run(
        self,
        db: Session,
        run_id: UUID,
        data: ScoutRunUpdate,
    ) -> Optional[ScoutRun]:
        """Update a scout run."""
        result = db.execute(select(ScoutRun).where(ScoutRun.id == run_id))
        scout_run = result.scalar_one_or_none()

        if not scout_run:
            return None

        # Update fields
        update_data = data.model_dump(exclude_unset=True)
        for field, value in update_data.items():
            setattr(scout_run, field, value)

        db.commit()
        db.refresh(scout_run)
        return scout_run

    def trigger_scout_run(self, run_id: UUID) -> None:
        """Trigger a scout run via Celery task."""
        from backend.app.features.user_qa_scout.tasks import execute_scout_run

        logger.info(f"Triggering scout run {run_id} via Celery")
        execute_scout_run.delay(str(run_id))


# Singleton instance
scout_service = ScoutService()

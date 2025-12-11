"""Business logic for User Flow synthesis."""

from typing import List, Optional
from uuid import UUID

import structlog
from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.features.user_qa_scout.models import ScoutRun, ScoutRunStatus
from backend.app.features.user_qa_synth.models import UserFlow
from backend.app.features.user_qa_synth.schemas import (
    FlowSynthesisRequest,
    UserFlowUpdate,
)
from backend.app.features.user_qa_synth.synth import FlowSynthesizer

logger = structlog.get_logger(__name__)


class FlowSynthService:
    """Service for managing user flow synthesis."""

    def __init__(self) -> None:
        self.synthesizer = FlowSynthesizer()

    async def synthesize_flows_from_scout(
        self,
        db: Session,
        request: FlowSynthesisRequest,
    ) -> List[UserFlow]:
        """Synthesize flows from a completed scout run."""
        # Get scout run
        result = db.execute(select(ScoutRun).where(ScoutRun.id == request.scout_run_id))
        scout_run = result.scalar_one_or_none()

        if not scout_run:
            raise ValueError(f"Scout run {request.scout_run_id} not found")

        if scout_run.status != ScoutRunStatus.COMPLETED:
            raise ValueError(
                f"Scout run must be completed, current status: {scout_run.status}"
            )

        if not scout_run.log_url:
            raise ValueError("Scout run has no event log URL")

        # Check if flows already exist
        existing_flows = (
            db.execute(
                select(UserFlow).where(UserFlow.scout_run_id == request.scout_run_id)
            )
            .scalars()
            .all()
        )

        if existing_flows:
            logger.info(
                f"Found {len(existing_flows)} existing flows for scout run {request.scout_run_id}"
            )
            return list(existing_flows)

        # Trigger async flow generation via Celery
        logger.info(f"Triggering flow generation for scout run {request.scout_run_id}")

        from backend.app.features.user_qa_synth.tasks import generate_flows_with_agent

        # Start the task
        task = generate_flows_with_agent.delay(str(request.scout_run_id))

        # Mark scout run as having flows synthesized (in progress)
        scout_run.run_metadata = scout_run.run_metadata or {}
        scout_run.run_metadata["flow_generation_task_id"] = task.id
        scout_run.run_metadata["flow_generation_status"] = "in_progress"
        db.commit()

        logger.info(f"Flow generation task started: {task.id}")

        # Return empty list - frontend will need to poll for results
        return []

    async def get_user_flow(
        self,
        db: Session,
        flow_id: UUID,
        organization_id: Optional[int] = None,
    ) -> Optional[UserFlow]:
        """Get a user flow by ID."""
        query = select(UserFlow).where(UserFlow.id == flow_id)

        if organization_id is not None:
            # Join with scout run to check organization
            query = query.join(ScoutRun).where(
                ScoutRun.organization_id == organization_id
            )

        result = db.execute(query)
        return result.scalar_one_or_none()

    async def list_user_flows(
        self,
        db: Session,
        scout_run_id: Optional[UUID] = None,
        organization_id: Optional[int] = None,
        limit: int = 50,
        offset: int = 0,
    ) -> List[UserFlow]:
        """List user flows."""
        query = select(UserFlow)

        if scout_run_id:
            query = query.where(UserFlow.scout_run_id == scout_run_id)

        if organization_id is not None:
            query = query.join(ScoutRun).where(
                ScoutRun.organization_id == organization_id
            )

        query = (
            query.order_by(UserFlow.confidence_score.desc()).limit(limit).offset(offset)
        )

        result = db.execute(query)
        return list(result.scalars().all())

    async def update_user_flow(
        self,
        db: Session,
        flow_id: UUID,
        data: UserFlowUpdate,
    ) -> Optional[UserFlow]:
        """Update a user flow."""
        result = db.execute(select(UserFlow).where(UserFlow.id == flow_id))
        flow = result.scalar_one_or_none()

        if not flow:
            return None

        # Update fields
        if data.title is not None:
            flow.title = data.title
        if data.description is not None:
            flow.description = data.description
        if data.steps is not None:
            flow.steps_json = [step.model_dump() for step in data.steps]
        if data.confidence_score is not None:
            flow.confidence_score = data.confidence_score

        db.commit()
        db.refresh(flow)
        return flow

    async def delete_user_flow(
        self,
        db: Session,
        flow_id: UUID,
    ) -> bool:
        """Delete a user flow."""
        result = db.execute(select(UserFlow).where(UserFlow.id == flow_id))
        flow = result.scalar_one_or_none()

        if not flow:
            return False

        db.delete(flow)
        db.commit()
        return True


# Singleton instance
flow_synth_service = FlowSynthService()

"""Business logic for Swarm execution."""

from typing import Any, Dict, List, Optional
from uuid import UUID

import structlog
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from backend.app.features.swarm.models import SwarmJob
from backend.app.features.user_qa_swarm.models import FlowRun, PersonaType
from backend.app.features.user_qa_swarm.schemas import (
    FlowSuccessMatrix,
    SwarmExecutionRequest,
)
from backend.app.features.user_qa_swarm.tasks import execute_swarm_job
from backend.app.features.user_qa_synth.models import UserFlow

logger = structlog.get_logger(__name__)


class SwarmExecutionService:
    """Service for managing swarm execution."""

    async def start_swarm_execution(
        self,
        db: Session,
        organization_id: int,
        request: SwarmExecutionRequest,
    ) -> SwarmJob:
        """Start a new swarm execution job."""
        # Verify all flows exist and belong to organization
        flows = []
        for flow_id in request.flow_ids:
            result = db.execute(
                select(UserFlow)
                .join(UserFlow.scout_run)
                .where(
                    UserFlow.id == flow_id,
                    UserFlow.scout_run.has(organization_id=organization_id),
                )
            )
            flow = result.scalar_one_or_none()

            if not flow:
                raise ValueError(f"Flow {flow_id} not found or access denied")

            flows.append(flow)

        # Create swarm job
        swarm_job = SwarmJob(
            organization_id=organization_id,
            base_url=flows[0].scout_run.entry_url if flows else "",
            agent_count=request.agent_count * len(request.personas),
        )

        db.add(swarm_job)
        db.commit()
        db.refresh(swarm_job)

        # Start async execution
        execute_swarm_job.delay(
            str(swarm_job.id),
            [str(f.id) for f in flows],
            request.agent_count,
        )

        logger.info(
            f"Started swarm job {swarm_job.id} with {len(flows)} flows "
            f"and {request.agent_count} agents per persona"
        )

        return swarm_job

    async def get_flow_runs(
        self,
        db: Session,
        swarm_job_id: Optional[UUID] = None,
        flow_id: Optional[UUID] = None,
        persona: Optional[PersonaType] = None,
        limit: int = 100,
        offset: int = 0,
    ) -> List[FlowRun]:
        """Get flow runs with filters."""
        query = select(FlowRun)

        if swarm_job_id:
            query = query.where(FlowRun.swarm_job_id == swarm_job_id)
        if flow_id:
            query = query.where(FlowRun.user_flow_id == flow_id)
        if persona:
            query = query.where(FlowRun.persona == persona)

        query = query.order_by(FlowRun.created_at.desc()).limit(limit).offset(offset)

        result = db.execute(query)
        return list(result.scalars().all())

    async def get_flow_success_matrix(
        self,
        db: Session,
        swarm_job_id: UUID,
    ) -> FlowSuccessMatrix:
        """Get success matrix for a swarm job."""
        # Get all flow runs for this job
        result = db.execute(
            select(FlowRun)
            .where(FlowRun.swarm_job_id == swarm_job_id)
            .options(
                # Eager load flow information
                selectinload(FlowRun.user_flow)
            )
        )
        flow_runs = result.scalars().all()

        # Build matrix
        matrix: Dict[str, Dict[str, Dict[str, Any]]] = {}
        flows_map = {}
        personas = set()

        for run in flow_runs:
            flow_id = str(run.user_flow_id)
            persona = run.persona.value

            # Track unique flows and personas
            if flow_id not in flows_map:
                flows_map[flow_id] = {
                    "id": flow_id,
                    "title": run.user_flow.title,
                    "description": run.user_flow.description,
                }
            personas.add(persona)

            # Initialize matrix structure
            if flow_id not in matrix:
                matrix[flow_id] = {}
            if persona not in matrix[flow_id]:
                matrix[flow_id][persona] = {
                    "total_runs": 0,
                    "successful_runs": 0,
                    "failed_runs": 0,
                    "avg_duration_ms": 0,
                    "total_errors": 0,
                    "total_rage_clicks": 0,
                }

            # Update metrics
            stats = matrix[flow_id][persona]
            stats["total_runs"] += 1

            if run.status.value == "completed":
                stats["successful_runs"] += 1
            elif run.status.value == "failed":
                stats["failed_runs"] += 1

            if run.duration_ms:
                # Update running average
                prev_avg = stats["avg_duration_ms"]
                prev_count = stats["total_runs"] - 1
                stats["avg_duration_ms"] = (
                    prev_avg * prev_count + run.duration_ms
                ) / stats["total_runs"]

            stats["total_errors"] += run.error_count
            stats["total_rage_clicks"] += run.rage_click_count

        return FlowSuccessMatrix(
            flows=list(flows_map.values()),
            personas=sorted(personas),
            matrix=matrix,
        )

    async def get_recent_bugs(
        self,
        db: Session,
        organization_id: int,
        limit: int = 50,
    ) -> List[Dict[str, Any]]:
        """Get recent bugs discovered by swarm."""
        # This would integrate with the existing bug reporting system
        # For now, return mock data showing the structure

        # In real implementation, query bug_reports table
        # filtered by organization and ordered by first_seen

        return []


# Singleton instance
swarm_execution_service = SwarmExecutionService()

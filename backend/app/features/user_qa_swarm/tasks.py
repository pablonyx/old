"""Celery tasks for swarm execution."""

from typing import Any, Dict, List
from uuid import UUID

import structlog
from celery import chord, shared_task

from backend.app.core.db import SessionLocal
from backend.app.features.swarm.models import SwarmJob, SwarmJobStatusEnum
from backend.app.features.user_qa_swarm.executor import FlowExecutor
from backend.app.features.user_qa_swarm.models import (
    FlowRun,
    FlowRunStatus,
    PersonaType,
)
from backend.app.features.user_qa_synth.models import UserFlow

logger = structlog.get_logger(__name__)


@shared_task
def execute_flow_task(flow_id: str, persona: str, flow_run_id: str) -> Dict[str, Any]:
    """Execute a single flow with a specific persona."""
    with SessionLocal() as db:
        # Get flow
        flow = db.query(UserFlow).filter(UserFlow.id == UUID(flow_id)).first()
        if not flow:
            return {"error": f"Flow {flow_id} not found"}

        # Create executor and run
        executor = FlowExecutor()

        # Run async execution in sync context
        from backend.app.core.async_utils import run_async_in_sync

        result: Dict[str, Any] = run_async_in_sync(
            executor.execute_flow(
                flow=flow,
                persona=PersonaType(persona),
                flow_run_id=UUID(flow_run_id),
                db=db,
            )
        )
        return result


@shared_task
def execute_swarm_job(
    swarm_job_id: str, flow_ids: List[str], agent_count: int = 25
) -> Dict[str, Any]:
    """Execute a swarm job with multiple flows and personas."""
    with SessionLocal() as db:
        # Update swarm job status
        swarm_job = db.query(SwarmJob).filter(SwarmJob.id == UUID(swarm_job_id)).first()
        if not swarm_job:
            return {"error": f"Swarm job {swarm_job_id} not found"}

        swarm_job.status = SwarmJobStatusEnum.RUNNING
        db.commit()

        # Create flow runs for each combination
        flow_runs = []
        for flow_id in flow_ids:
            for persona in PersonaType:
                # Create multiple agents per persona
                for _ in range(agent_count):
                    flow_run = FlowRun(
                        user_flow_id=UUID(flow_id),
                        swarm_job_id=UUID(swarm_job_id),
                        persona=persona,
                        status=FlowRunStatus.PENDING,
                    )
                    db.add(flow_run)
                    flow_runs.append(flow_run)

        db.commit()

        # Create tasks for each flow run
        tasks = [
            execute_flow_task.s(
                str(run.user_flow_id),
                run.persona.value,
                str(run.id),
            )
            for run in flow_runs
        ]

        # Use chord to execute all tasks and then call completion handler
        workflow = chord(tasks)(complete_swarm_job.s(swarm_job_id))

        logger.info(
            "Started swarm job execution",
            swarm_job_id=swarm_job_id,
            total_runs=len(flow_runs),
            workflow_id=workflow.id,
        )

        return {
            "swarm_job_id": swarm_job_id,
            "total_runs": len(flow_runs),
            "status": "started",
            "workflow_id": workflow.id,
        }


@shared_task
def complete_swarm_job(
    results: List[Dict[str, Any]], swarm_job_id: str
) -> Dict[str, Any]:
    """Called when all flow executions are complete."""
    with SessionLocal() as db:
        swarm_job = db.query(SwarmJob).filter(SwarmJob.id == UUID(swarm_job_id)).first()
        if not swarm_job:
            logger.error(f"Swarm job {swarm_job_id} not found in completion handler")
            return {"error": "Swarm job not found"}

        # Check if any tasks failed
        failed_count = sum(1 for r in results if r.get("status") == "failed")

        if failed_count > 0:
            swarm_job.status = SwarmJobStatusEnum.FAILED
            logger.warning(
                f"Swarm job {swarm_job_id} completed with {failed_count} failures"
            )
        else:
            swarm_job.status = SwarmJobStatusEnum.COMPLETED
            logger.info(f"Swarm job {swarm_job_id} completed successfully")

        db.commit()

        return {
            "swarm_job_id": swarm_job_id,
            "total_runs": len(results),
            "failed_runs": failed_count,
            "status": swarm_job.status.value,
        }

"""Utilities for managing step results in test runs."""

from sqlalchemy.orm import Session

from backend.app.features.runs.models import StepResult
from backend.app.features.runs.schemas import StepResultCreate


def create_step_result(db: Session, step_result_data: StepResultCreate) -> StepResult:
    """Create a new step result record for a test run."""

    # Convert from schema to DB model
    db_step_result = StepResult(
        run_id=step_result_data.run_id,
        step_order=step_result_data.step_order,
        status=step_result_data.status,
        error_message=step_result_data.error_message,
        started_at=step_result_data.started_at,
        ended_at=step_result_data.ended_at,
    )

    db.add(db_step_result)
    db.commit()
    db.refresh(db_step_result)

    return db_step_result

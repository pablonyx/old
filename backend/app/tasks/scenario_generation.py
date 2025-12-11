"""Background task for generating scenario table data with AI."""
import os
from typing import Any, Dict

import structlog

from backend.app.core.async_utils import run_async_in_sync
from backend.app.core.db import SessionLocal
from backend.app.db.redis import sync_redis_client
from backend.app.features.scenario_tables import crud
from backend.app.features.scenario_tables.ai_generation_service import (
    ScenarioDataGenerator,
)
from backend.app.features.scenario_tables.schemas import (
    GenerateDataRequest,
    GenerationProgress,
    ScenarioColumn,
    ScenarioRow,
)
from backend.app.tasks import celery_app
from backend.app.tasks.types import ScenarioGenerationResult

logger = structlog.get_logger(__name__)


def update_progress(job_id: str, progress: GenerationProgress) -> None:
    """Update progress in Redis."""
    sync_redis_client.setex(
        f"scenario_generation:{job_id}", 300, progress.model_dump_json()  # 5 minute TTL
    )


@celery_app.task(bind=True, name="generate_scenario_data")
def generate_scenario_data_task(
    self: Any,
    job_id: str,
    scenario_table_id: int,
    request: Dict[str, Any],  # Serialized GenerateDataRequest
    organization_id: int,
    user_id: int,
) -> ScenarioGenerationResult:
    """Generate scenario table data using AI in the background."""
    logger.info(f"Starting scenario data generation job {job_id}")

    # Convert request dict back to Pydantic model
    generation_request = GenerateDataRequest(**request)

    # Run the async function in the current event loop
    result: ScenarioGenerationResult = run_async_in_sync(
        _generate_scenario_data_async(
            self,
            job_id,
            scenario_table_id,
            generation_request,
            organization_id,
            user_id,
        )
    )
    return result


async def _generate_scenario_data_async(
    task: Any,
    job_id: str,
    scenario_table_id: int,
    generation_request: GenerateDataRequest,
    organization_id: int,
    user_id: int,
) -> ScenarioGenerationResult:
    """Async implementation of scenario data generation."""
    db = None
    try:
        # Get database session
        db = SessionLocal()

        # Get scenario table
        scenario_table = crud.get_scenario_table(db, scenario_table_id, organization_id)
        if not scenario_table:
            raise ValueError("Scenario table not found or access denied")

        # Parse existing columns
        columns = [ScenarioColumn(**col) for col in scenario_table.columns]
        logger.info(f"Scenario table columns: {scenario_table.columns}")
        logger.info(f"Parsed columns: {[col.name for col in columns]}")
        logger.info(f"Column specs from request: {generation_request.column_specs}")
        logger.debug(f"Worker process PID: {os.getpid()}")

        # Initialize generator
        generator = ScenarioDataGenerator()

        # Define async progress callback that can be awaited
        async def async_progress_callback(progress: GenerationProgress) -> None:
            progress.job_id = job_id
            update_progress(job_id, progress)

            # Update Celery task state
            task.update_state(
                state="PROGRESS",
                meta={
                    "current": progress.current_row,
                    "total": progress.total_rows,
                    "percentage": progress.percentage,
                },
            )

        # Generate data
        if generation_request.mode == "preview":
            # For preview, generate only 3 rows
            generated_rows, metadata = await generator.generate_data(
                columns=columns,
                column_specs=generation_request.column_specs,
                row_count=min(3, generation_request.row_count),
                batch_size=3,
                progress_callback=async_progress_callback,
            )

            # Update progress with preview data
            final_progress = GenerationProgress(
                job_id=job_id,
                current_row=len(generated_rows),
                total_rows=len(generated_rows),
                percentage=100.0,
                status="completed",
                generated_data=generated_rows,
            )
            update_progress(job_id, final_progress)

        else:
            # Generate full dataset
            generated_rows, metadata = await generator.generate_data(
                columns=columns,
                column_specs=generation_request.column_specs,
                row_count=generation_request.row_count,
                batch_size=10,
                progress_callback=async_progress_callback,
            )

            # Process based on mode
            if generation_request.mode == "replace":
                # Replace all existing scenarios
                final_scenarios = [row.model_dump() for row in generated_rows]
            elif generation_request.mode == "append":
                # Append to existing scenarios
                existing_scenarios = [
                    ScenarioRow(**s) for s in scenario_table.scenarios
                ]
                all_scenarios = existing_scenarios + generated_rows
                final_scenarios = [row.model_dump() for row in all_scenarios]

            # Update generation metadata
            metadata_dict = metadata.model_dump()
            # Add the job ID to metadata
            metadata_dict["generation_job_id"] = job_id

            # Update scenario table with generated data
            scenario_table.scenarios = final_scenarios
            scenario_table.generation_metadata = metadata_dict

            # Save to database
            db.commit()

            # Update final progress
            final_progress = GenerationProgress(
                job_id=job_id,
                current_row=generation_request.row_count,
                total_rows=generation_request.row_count,
                percentage=100.0,
                status="completed",
            )
            update_progress(job_id, final_progress)

        logger.info(f"Completed scenario data generation job {job_id}")
        return ScenarioGenerationResult(
            status="completed",
            rows_generated=len(generated_rows),
            message=f"Successfully generated {len(generated_rows)} rows",
            error=None,
        )

    except Exception as e:
        logger.error(f"Error in scenario data generation job {job_id}: {str(e)}")
        logger.exception("Full traceback:")

        # Update progress with error
        error_progress = GenerationProgress(
            job_id=job_id,
            current_row=0,
            total_rows=generation_request.row_count,
            percentage=0.0,
            status="failed",
            error=str(e),
        )
        update_progress(job_id, error_progress)

        raise
    finally:
        if db is not None:
            db.close()

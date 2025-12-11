"""
Extended endpoint for running tests with organizational scenario tables.
"""
from typing import Any, Dict, List, Optional, Union

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from backend.app.core.category_logger import get_logger
from backend.app.core.schemas import StepType

logger = get_logger(__name__)
from backend.app.features.apikeys.schemas import ApiKeyRead
from backend.app.features.runs.crud import create_run
from backend.app.features.runs.models import Run, RunStatus, RunTrigger
from backend.app.features.runs.schemas import RunCreate, RunRead
from backend.app.features.scenario_tables import crud as scenario_crud
from backend.app.features.tests import crud as test_crud
from backend.app.features.tests.models import TestCase
from backend.app.features.users.schemas import SessionResponse
from backend.app.tasks import celery_app


def create_scenario_runs_from_table(
    test_id: int,
    scenario_table_id: int,
    environment_id: Optional[int],
    base_url_override: Optional[str],
    skip_auth_module: bool,
    trigger: RunTrigger,
    ci_meta: Optional[Dict[str, Any]],
    actor: Union[SessionResponse, ApiKeyRead],
    db: Session,
) -> List[RunRead]:
    """Create runs for all enabled scenarios in an organizational scenario table."""

    # Determine organization and user based on authentication method
    if isinstance(actor, SessionResponse):
        user = actor.user
        org_id = user.default_org_id
        user_id = user.id
    else:  # API key
        api_key = actor
        org_id = api_key.organization_id
        user_id = None

    # Get the test
    test = (
        db.query(TestCase)
        .filter(TestCase.id == test_id, TestCase.organization_id == org_id)
        .first()
    )
    if not test:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Test with ID {test_id} not found",
        )

    # Get the scenario table
    scenario_table = scenario_crud.get_scenario_table(db, scenario_table_id, org_id)
    if not scenario_table:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Scenario table with ID {scenario_table_id} not found",
        )

    # Check if the scenario table is linked to this test
    link = (
        db.query(scenario_crud.TestScenarioTableLink)
        .filter(
            scenario_crud.TestScenarioTableLink.test_id == test_id,
            scenario_crud.TestScenarioTableLink.scenario_table_id == scenario_table_id,
        )
        .first()
    )

    if not link or not link.enabled:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Scenario table is not linked to this test or is disabled",
        )

    # Get enabled scenarios from the table
    scenarios = scenario_table.scenarios or []
    enabled_scenarios = [s for s in scenarios if s.get("enabled", True)]

    if not enabled_scenarios:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No enabled scenarios found in the scenario table",
        )

    # Get the saved state
    latest_version = test_crud.get_latest_test_version(db, test.id)
    if not latest_version:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Test has no saved steps. Please save the test first.",
        )

    # Check for PENDING steps
    steps = test_crud.get_steps(db, latest_version.id)
    pending_steps = [s for s in steps if s.type == StepType.PENDING]
    if pending_steps:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot run test with {len(pending_steps)} uncompiled step(s).",
        )

    # Create runs for each enabled scenario
    runs = []
    for idx, scenario in enumerate(enabled_scenarios):
        # Merge ci_meta with scenario data
        merged_meta = ci_meta.copy() if ci_meta else {}
        if base_url_override:
            merged_meta["base_url_override"] = base_url_override
        if skip_auth_module:
            merged_meta["skip_auth_module"] = True

        # Add scenario variables to ci_meta for injection
        merged_meta["scenario_variables"] = scenario.get("data", {})
        merged_meta["scenario_table_id"] = scenario_table_id
        merged_meta["scenario_table_name"] = scenario_table.name

        # Build RunCreate object with scenario data
        run_create = RunCreate(
            organization_id=org_id,
            test_version_id=latest_version.id,
            trigger=trigger,
            environment_id=environment_id,
            ci_meta=merged_meta,
            status=RunStatus.queued,
            user_id=user_id,
            scenario_index=idx,
            scenario_name=scenario.get("name", f"Scenario {idx + 1}"),
            scenario_data=scenario.get("data", {}),
        )

        run: Run = create_run(db, run_create)

        # Enqueue executor task
        logger.debug("Triggering run executor task", run_id=run.id)
        task_result = celery_app.send_task(
            "backend.app.tasks.run_executor.run_executor",
            args=[str(run.id)],
            queue="runs",
        )
        logger.debug(
            "Celery task queued",
            task_result=str(task_result),
            run_id=run.id,
            scenario_name=run.scenario_name,
        )

        runs.append(RunRead.model_validate(run))

    return runs

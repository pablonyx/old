"""
API endpoints for organizational scenario tables.
"""
import uuid
from typing import List

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from backend.app.core.category_logger import get_logger

import backend.app.features.tests as test_crud
from backend.app.dependencies import (
    get_current_user,
    get_db,
)
from backend.app.features.scenario_tables import crud

logger = get_logger(__name__)
from backend.app.features.scenario_tables.schemas import (
    CsvImportOptions,
    CsvImportResult,
    GenerateDataRequest,
    GenerateDataResponse,
    GenerationProgress,
    ScenarioTableCreate,
    ScenarioTableListItem,
    ScenarioTableRead,
    ScenarioTableUpdate,
    TestScenarioTableLink,
    TestScenarioTableLinkRead,
)
from backend.app.features.users.schemas import SessionResponse
from backend.app.redis_client import get_redis

router = APIRouter(prefix="/scenario-tables", tags=["scenario-tables"])


@router.post("", response_model=ScenarioTableRead)
def create_scenario_table(
    scenario_table: ScenarioTableCreate,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> ScenarioTableRead:
    """Create a new scenario table for the organization."""
    logger.debug("Creating scenario table", name=scenario_table.name, description=scenario_table.description)

    db_scenario_table = crud.create_scenario_table(
        db,
        scenario_table,
        current_user.organization_id,
        created_by=current_user.user.id,
    )

    # Add linked test count
    result = ScenarioTableRead.model_validate(db_scenario_table)
    result.linked_test_count = 0
    return result


@router.get("", response_model=List[ScenarioTableListItem])
def list_scenario_tables(
    skip: int = 0,
    limit: int = 100,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> List[ScenarioTableListItem]:
    """List all scenario tables for the organization."""
    tables_with_counts = crud.get_scenario_table_with_counts(
        db, current_user.organization_id
    )
    return [ScenarioTableListItem(**table_data) for table_data in tables_with_counts]


@router.get("/{scenario_table_id}", response_model=ScenarioTableRead)
def get_scenario_table(
    scenario_table_id: int,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> ScenarioTableRead:
    """Get a specific scenario table."""
    db_scenario_table = crud.get_scenario_table(
        db, scenario_table_id, current_user.organization_id
    )
    if not db_scenario_table:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Scenario table not found",
        )

    # Add linked test count
    linked_count = len(db_scenario_table.test_scenario_links)
    result = ScenarioTableRead.model_validate(db_scenario_table)
    result.linked_test_count = linked_count
    return result


@router.put("/{scenario_table_id}", response_model=ScenarioTableRead)
def update_scenario_table(
    scenario_table_id: int,
    scenario_table_update: ScenarioTableUpdate,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> ScenarioTableRead:
    """Update a scenario table."""
    db_scenario_table = crud.update_scenario_table(
        db, scenario_table_id, scenario_table_update, current_user.organization_id
    )
    if not db_scenario_table:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Scenario table not found",
        )

    # Add linked test count
    linked_count = len(db_scenario_table.test_scenario_links)
    result = ScenarioTableRead.model_validate(db_scenario_table)
    result.linked_test_count = linked_count
    return result


@router.delete("/{scenario_table_id}")
def delete_scenario_table(
    scenario_table_id: int,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> dict[str, str]:
    """Delete a scenario table."""
    success = crud.delete_scenario_table(
        db, scenario_table_id, current_user.organization_id
    )
    if not success:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Scenario table not found",
        )
    return {"message": "Scenario table deleted successfully"}


# Test-specific endpoints for linking scenario tables
@router.post("/tests/{test_id}/link", response_model=TestScenarioTableLinkRead)
def link_scenario_table_to_test(
    test_id: int,
    link_data: TestScenarioTableLink,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> TestScenarioTableLinkRead:
    """Link a scenario table to a test."""
    # Verify test exists and belongs to organization
    db_test = test_crud.get_test_case(db, test_id)
    if not db_test or db_test.organization_id != current_user.organization_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Test not found",
        )

    # Verify scenario table exists and belongs to organization
    db_scenario_table = crud.get_scenario_table(
        db, link_data.scenario_table_id, current_user.organization_id
    )
    if not db_scenario_table:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Scenario table not found",
        )

    db_link = crud.link_test_to_scenario_table(
        db,
        test_id,
        link_data.scenario_table_id,
        link_data.enabled,
    )

    return TestScenarioTableLinkRead.model_validate(db_link)


@router.delete("/tests/{test_id}/link/{scenario_table_id}")
def unlink_scenario_table_from_test(
    test_id: int,
    scenario_table_id: int,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> dict[str, str]:
    """Unlink a scenario table from a test."""
    # Verify test exists and belongs to organization
    db_test = test_crud.get_test_case(db, test_id)
    if not db_test or db_test.organization_id != current_user.organization_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Test not found",
        )

    success = crud.unlink_test_from_scenario_table(db, test_id, scenario_table_id)
    if not success:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Link not found",
        )

    return {"message": "Scenario table unlinked successfully"}


@router.get("/tests/{test_id}/links", response_model=List[TestScenarioTableLinkRead])
def get_test_scenario_tables(
    test_id: int,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> List[TestScenarioTableLinkRead]:
    """Get all scenario tables linked to a test."""
    # Verify test exists and belongs to organization
    db_test = test_crud.get_test_case(db, test_id)
    if not db_test or db_test.organization_id != current_user.organization_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Test not found",
        )

    links = crud.get_test_scenario_tables(db, test_id)
    return [TestScenarioTableLinkRead.model_validate(link) for link in links]


@router.post("/{scenario_table_id}/import-csv", response_model=CsvImportResult)
async def import_csv(
    scenario_table_id: int,
    file: UploadFile = File(...),
    options: str = Form("{}"),  # JSON string of CsvImportOptions
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> CsvImportResult:
    """Import CSV file into scenario table."""
    # Validate file type
    if not file.filename or not file.filename.endswith(".csv"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="File must be a CSV file",
        )

    # Validate file size (5MB max)
    contents = await file.read()
    if len(contents) > 5 * 1024 * 1024:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="File size must be less than 5MB",
        )

    # Parse options
    try:
        import_options = CsvImportOptions.model_validate_json(options)
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid options: {str(e)}",
        ) from e

    # Decode CSV content
    try:
        csv_content = contents.decode("utf-8")
    except UnicodeDecodeError:
        # Try with latin-1 encoding
        try:
            csv_content = contents.decode("latin-1")
        except Exception as e:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Unable to decode CSV file. Please ensure it's UTF-8 or Latin-1 encoded.",
            ) from e

    # Import CSV
    result = crud.import_csv_to_scenario_table(
        db,
        scenario_table_id,
        csv_content,
        import_options,
        current_user.organization_id,
    )

    return result


@router.post("/{scenario_table_id}/generate-data", response_model=GenerateDataResponse)
async def generate_scenario_data(
    scenario_table_id: int,
    request: GenerateDataRequest,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> GenerateDataResponse:
    """Generate scenario table data using AI."""
    # Get Redis instance
    redis = await get_redis()

    # Verify scenario table exists and belongs to organization
    db_table = crud.get_scenario_table(
        db, scenario_table_id, current_user.organization_id
    )
    if not db_table:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Scenario table not found",
        )

    # Generate job ID
    job_id = f"gen-{uuid.uuid4().hex[:8]}"

    # Store initial status in Redis
    await redis.setex(
        f"scenario_generation:{job_id}",
        300,  # 5 minute TTL
        GenerationProgress(
            job_id=job_id,
            current_row=0,
            total_rows=request.row_count,
            percentage=0.0,
            status="pending",
        ).model_dump_json(),
    )

    # Import here to avoid circular dependency
    from backend.app.tasks.scenario_generation import generate_scenario_data_task

    # Queue Celery task
    generate_scenario_data_task.delay(
        job_id=job_id,
        scenario_table_id=scenario_table_id,
        request=request.model_dump(),
        organization_id=current_user.organization_id,
        user_id=current_user.user.id,
    )

    # Estimate time based on row count
    estimated_seconds = min(5 + (request.row_count * 0.5), 120)  # Cap at 2 minutes

    return GenerateDataResponse(
        job_id=job_id,
        status="pending",
        estimated_time_seconds=int(estimated_seconds),
        message=f"Generating {request.row_count} rows of data...",
    )


@router.get(
    "/{scenario_table_id}/generation-status/{job_id}", response_model=GenerationProgress
)
async def get_generation_status(
    scenario_table_id: int,
    job_id: str,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> GenerationProgress:
    """Get the status of a data generation job."""
    # Get Redis instance
    redis = await get_redis()

    # Verify scenario table exists and belongs to organization
    db_table = crud.get_scenario_table(
        db, scenario_table_id, current_user.organization_id
    )
    if not db_table:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Scenario table not found",
        )

    # Get status from Redis
    status_json = await redis.get(f"scenario_generation:{job_id}")
    if not status_json:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Generation job not found or expired",
        )

    return GenerationProgress.model_validate_json(status_json)

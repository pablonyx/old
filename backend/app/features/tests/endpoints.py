import json
from datetime import datetime
from typing import Any, Dict, List, Optional, Union, cast

import yaml
from fastapi import APIRouter, Body, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy.orm import Session

from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.core.config import settings
from backend.app.core.schemas import StepType
from backend.app.db import redis as redis_client
from backend.app.db.redis import sync_redis_client
from backend.app.db.redis import update_step_draft as redis_update_step_draft
from backend.app.db.session import get_db
from backend.app.dependencies import (
    get_actor,
    get_current_org,
    get_current_user,
)
from backend.app.features.apikeys.schemas import ApiKeyRead
from backend.app.features.organizations.schemas import OrganizationRead
from backend.app.features.runs.crud import (
    create_run,
    get_run_step_counts,
    get_run_with_step_results,
    list_runs_for_test_by_slug,
    update_run,
)
from backend.app.features.runs.models import Run, RunStatus, RunTrigger
from backend.app.features.runs.schemas import (
    RunCreate,
    RunListItem,
    RunRead,
    RunRequestPayload,
    RunUpdate,
    RunWithStepResults,
)
from backend.app.features.tests import crud as test_crud
from backend.app.features.tests import service as test_service
from backend.app.features.tests.models import ExecutionMode, Step, TestCase
from backend.app.features.tests.schemas import (
    AuthModuleMetadata,
    AuthStepsResponse,
    BaseUrlCreate,
    BaseUrlRead,
    BaseUrlUpdate,
    DevBranchConfig,
    FileRead,
    StepCreate,
    StepDraft,
    StepResponse,
    TestCaseBase,
    TestCaseCreate,
    TestCaseRead,
    TestCaseUpdate,
    TestDetailResponse,
    TestListItem,
    TestResponse,
    TestsByBaseUrlItem,
    TestsByBaseUrlResponse,
    TestStatsByBaseUrlResponse,
    TestVersionCreate,
)
from backend.app.features.tests.service import can_use_as_auth_module
from backend.app.features.users.schemas import SessionResponse
from backend.app.tasks import celery_app

# Initialize logger
logger = get_logger(__name__)

router = APIRouter(prefix="/tests", tags=["tests"])


# ────────────────────────────────────────────────────────────────────────────
#  Base URL endpoints - MUST BE DEFINED BEFORE /{slug} ROUTES
# ────────────────────────────────────────────────────────────────────────────


@router.get("/step-modules", response_model=List[TestListItem])
def list_step_modules(
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> List[TestListItem]:
    """Get all tests marked as step modules."""
    test_crud.get_test_cases(db, org.id, is_step_module=True)
    # Convert to TestListItem format
    result: List[TestListItem] = test_crud.get_tests_with_latest_info(
        db, org.id, is_step_module=True
    )
    return result


@router.post("/{slug}/draft/step/convert-ai", response_model=Dict[str, Any])
def convert_ai_step_to_regular_steps(
    slug: str,
    step_id: str = Body(...),
    db: Session = Depends(get_db),
    org: OrganizationRead = Depends(get_current_org),
    user: SessionResponse = Depends(get_current_user),
) -> Dict[str, Any]:
    """Convert an AI_NL step with cached substeps to regular steps."""
    try:
        # Get the test case by slug
        test_case = test_crud.get_test_case_by_slug(db, org.id, slug)
        if not test_case:
            raise HTTPException(status_code=404, detail="Test case not found")

        # Verify access
        if test_case.organization_id != org.id:
            raise HTTPException(status_code=403, detail="Access denied")

        # Get current steps from Redis
        redis_key = redis_client.step_draft_key(org.id, user.user.id, slug)
        steps_json = sync_redis_client.get(redis_key)
        if not steps_json:
            raise HTTPException(status_code=404, detail="No draft steps found")

        steps = json.loads(steps_json)

        # Find the AI_NL step
        ai_step_index = None
        ai_step = None
        for i, step in enumerate(steps):
            if step.get("payload", {}).get("id") == step_id:
                if step.get("type") != "AI_NL":
                    raise HTTPException(
                        status_code=400, detail="Step is not an AI_NL step"
                    )
                ai_step_index = i
                ai_step = step
                break

        if ai_step_index is None:
            raise HTTPException(status_code=404, detail="Step not found")

        # Get cached substeps
        if not ai_step:
            raise HTTPException(status_code=404, detail="AI step not found")

        cached_substeps = ai_step.get("payload", {}).get("cachedSubsteps", [])
        if not cached_substeps:
            raise HTTPException(status_code=400, detail="No cached substeps to convert")

        # Create new regular steps from cached substeps
        new_steps = []
        for i, substep in enumerate(cached_substeps):
            # Convert runner command format to step format
            payload = {
                "id": f"{step_id}-converted-{i}",
                "order": ai_step.get("payload", {}).get("order", 0)
                + (i + 1) * 0.01,  # Place after AI step
                "title": substep.get("args", {}).get("title", ""),
                "creationMode": "converted_from_ai",
                **substep.get("args", {}),
            }

            # Preserve cache if it exists
            if "cache" in substep:
                payload["cache"] = substep["cache"]

            new_step = {
                "type": substep.get("verb", substep.get("type", "UNKNOWN")),
                "timestamp": datetime.utcnow().isoformat(),
                "payload": payload,
            }
            new_steps.append(new_step)

        # Remove the AI_NL step and insert the new steps
        updated_steps = steps[:ai_step_index] + new_steps + steps[ai_step_index + 1 :]

        # Reorder steps
        for i, step in enumerate(updated_steps):
            step["payload"]["order"] = i

        # Save updated steps to Redis
        sync_redis_client.setex(
            redis_key, 3600, json.dumps(updated_steps)  # 1 hour TTL
        )

        return {
            "success": True,
            "message": f"Converted AI step to {len(new_steps)} regular steps",
            "steps": updated_steps,
        }

    except Exception as e:
        import traceback

        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e)) from e


@router.post("/{slug}/draft/step", response_model=Dict[str, Any])
def add_step_draft(
    slug: str,
    step_data: StepDraft,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> Dict[str, Any]:
    """Add a step draft to a test case."""
    logger.info(f"[ADD_STEP_DRAFT] Starting for slug={slug}")
    logger.info(f"[ADD_STEP_DRAFT] Step type: {step_data.type}")
    logger.info(f"[ADD_STEP_DRAFT] Step payload: {step_data.payload}")

    # Special logging for WAIT steps to debug mode changes
    if step_data.type == "WAIT" and "waitMode" in step_data.payload:
        logger.info(
            f"[ADD_STEP_DRAFT] WAIT step with waitMode: {step_data.payload.get('waitMode')}"
        )
        logger.info(
            f"[ADD_STEP_DRAFT] Full WAIT payload: {json.dumps(step_data.payload, indent=2)}"
        )

    # Check if the test case exists
    test_case = test_crud.get_test_case_by_slug(db, int(org.id), slug)

    # Create the test case if it doesn't exist
    if not test_case:
        try:
            # For auto-generated slugs, use a cleaner name
            name = slug
            if slug.startswith("test-") and slug[5:].isdigit():
                date = datetime.now().strftime("%Y-%m-%d")
                name = f"New Test ({date})"
            else:
                name = slug.replace("-", " ").title()

            test_case = test_crud.create_test_case(
                db,
                int(org.id),
                user_data.user.id,
                TestCaseCreate(
                    slug=str(slug),
                    name=name,
                    description="Created automatically from Studio",
                    file_ids=[],  # No files for auto-created tests
                ),
            )
        except Exception as e:
            import traceback

            traceback.print_exc()
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to create test case: {str(e)}",
            ) from e

    # Don't auto-load saved steps as drafts - let frontend handle this
    # if test_case:
    #     test_service.load_saved_steps_as_drafts_if_needed(
    #         test_case, int(org.id), user_data.user.id, slug, db, redis_client
    #     )

    # Add the step draft to Redis
    try:
        # Get current drafts to determine the order for the new step
        current_drafts = redis_client.get_step_drafts(
            int(org.id), user_data.user.id, slug
        )

        # Convert Pydantic model → dict and ensure 'order'
        step_dict = step_data.dict()

        # 1️⃣ Deduplicate – if a draft with same payload.id already exists, replace it instead of appending
        existing_index = next(
            (
                i
                for i, d in enumerate(current_drafts)
                if str(d.get("payload", {}).get("id"))
                == str(step_dict.get("payload", {}).get("id"))
            ),
            None,
        )

        if existing_index is not None:
            logger.info(
                f"[ADD_STEP_DRAFT] Found existing step at index {existing_index}, updating instead of appending"
            )

            # Log before/after for WAIT steps
            if step_data.type == "WAIT":
                logger.info(
                    f"[ADD_STEP_DRAFT] BEFORE update: {current_drafts[existing_index]}"
                )
                logger.info(f"[ADD_STEP_DRAFT] AFTER update will be: {step_dict}")

            # Log order values for all steps
            logger.info(
                "[ADD_STEP_DRAFT] Current order values before update:",
                category=LogCategory.TEST,
            )
            for i, draft in enumerate(current_drafts):
                draft_id = draft.get("payload", {}).get("id", "unknown")
                draft_order = draft.get("payload", {}).get("order", "unknown")
                logger.info(f"  Step {i}: id={draft_id}, order={draft_order}")

            logger.info(
                f"[ADD_STEP_DRAFT] New step order value: {step_dict.get('payload', {}).get('order', 'unknown')}"
            )

            # Keep original order, just overwrite the contents
            redis_update_step_draft(
                int(org.id), user_data.user.id, slug, existing_index, step_dict
            )
        else:
            # Append at the end, compute order based on current list length
            if "order" not in step_dict.get("payload", {}):
                step_dict["payload"]["order"] = len(current_drafts)

            redis_client.add_step_draft(int(org.id), user_data.user.id, slug, step_dict)

        # Return the current drafts
        drafts = redis_client.get_step_drafts(int(org.id), user_data.user.id, slug)
        # Sort drafts by order before returning
        if drafts:
            drafts = sorted(
                drafts, key=lambda d: d.get("payload", {}).get("order", float("inf"))
            )
        return {"message": "Step draft added", "drafts": drafts}
    except Exception as e:
        import traceback

        traceback.print_exc()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to add step draft: {str(e)}",
        ) from e


@router.post("/{slug}/draft/save", response_model=Dict[str, Any])
def save_draft_steps(
    slug: str,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> Dict[str, Any]:
    """Save all draft steps as the test's saved state."""
    # Check if the test case exists
    try:
        test_case = test_crud.get_test_case_by_slug(db, int(org.id), slug)

        # Create the test case if it doesn't exist
        if not test_case:
            try:
                # For auto-generated slugs, use a cleaner name
                name = slug
                if slug.startswith("test-") and slug[5:].isdigit():
                    date = datetime.now().strftime("%Y-%m-%d")
                    name = f"New Test ({date})"
                else:
                    name = slug.replace("-", " ").title()

                test_case = test_crud.create_test_case(
                    db,
                    int(org.id),
                    user_data.user.id,
                    TestCaseCreate(
                        slug=str(slug),
                        name=name,
                        description="Created automatically from Studio",
                        file_ids=[],  # No files for auto-created tests
                    ),
                )
            except Exception as e:
                raise HTTPException(
                    status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                    detail=f"Failed to create test case: {str(e)}",
                ) from e

        # Get all step drafts
        drafts = redis_client.get_step_drafts(int(org.id), user_data.user.id, slug)

        if not drafts:
            # log
            return {"message": "No draft steps to save"}
            # raise HTTPException(
            #     status_code=status.HTTP_400_BAD_REQUEST, detail="No draft steps to save"
            # )

        try:
            logger.info(
                "[SAVE_DRAFT_STEPS] Storing order - sorting drafts by order field"
            )

            logger.info(
                f"[SAVE_DRAFT_STEPS] Drafts before sorting: {len(drafts)} items"
            )
            for i, d in enumerate(drafts):
                step_type = d.get("type", "unknown")
                step_id = d.get("payload", {}).get("id")
                step_order = d.get("payload", {}).get("order")
                logger.info(
                    f"  Draft {i}: type={step_type}, id={step_id}, order={step_order}"
                )

                # Special logging for WAIT steps
                if step_type == "WAIT":
                    wait_mode = d.get("payload", {}).get("waitMode", "unknown")
                    logger.info(f"    WAIT step details: waitMode={wait_mode}")

            # Sort drafts by their order field to preserve user's reordering
            drafts_sorted = sorted(
                drafts, key=lambda d: d.get("payload", {}).get("order", 0)
            )
            logger.info(
                f"[SAVE_DRAFT_STEPS] Drafts after sorting: {len(drafts_sorted)} items"
            )
            for i, d in enumerate(drafts_sorted):
                step_type = d.get("type", "unknown")
                step_id = d.get("payload", {}).get("id")
                step_order = d.get("payload", {}).get("order")
                logger.info(
                    f"  Draft {i}: type={step_type}, id={step_id}, order={step_order}"
                )

                # Special logging for WAIT steps
                if step_type == "WAIT":
                    wait_mode = d.get("payload", {}).get("waitMode", "unknown")
                    logger.info(
                        f"    WAIT step details: waitMode={wait_mode}, full payload={json.dumps(d.get('payload', {}), indent=2)}"
                    )

            # Generate canonical YAML
            yaml_data = {
                "schemaVersion": "1.0.0",
                "name": test_case.name,
                "slug": test_case.slug,
                "tags": test_case.default_tags,
                "branch": "main",  # Always use main branch
                "steps": [d["payload"] for d in drafts_sorted],
            }

            yaml_content = yaml.dump(yaml_data, sort_keys=False)

            # Create a TestVersionCreate object (internal use only)
            test_version_data = TestVersionCreate(
                branch="main",  # Always use main branch
                yaml_blob=yaml_content,
                name=str(test_case.name)
                if not hasattr(test_case.name, "class_")
                else "",
                description=str(test_case.description)
                if test_case.description
                and not hasattr(test_case.description, "class_")
                else None,
                steps=[
                    StepCreate(
                        type=d["type"],
                        payload=d["payload"],
                        order=d["payload"].get("order", i),
                    )
                    for i, d in enumerate(drafts_sorted)
                ],
            )

            # Set first_saved_at if this is the first save
            if test_case and test_case.first_saved_at is None:
                test_case.first_saved_at = datetime.now()
                db.commit()
                db.refresh(test_case)

            # Update or create the single saved state (internally uses version)
            test_crud.update_or_create_single_version(
                db, int(test_case.id), org.id, user_data.user.id, test_version_data
            )

            # Clear the drafts
            redis_client.delete_step_drafts(int(org.id), user_data.user.id, slug)

            # Return success without exposing version details
            return {
                "message": "Test saved successfully",
                "test_id": test_case.id,
                "slug": test_case.slug,
            }
        except Exception as e:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to save test: {str(e)}",
            ) from e
    except Exception as e:
        import traceback

        traceback.print_exc()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to save test: {str(e)}",
        ) from e


@router.get("/base-urls", response_model=List[BaseUrlRead])
def list_base_urls(
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> List[BaseUrlRead]:
    """List all base URLs for the organization."""
    base_urls = test_crud.get_base_urls(db, org.id)
    return [BaseUrlRead.from_orm(base_url) for base_url in base_urls]


@router.post("/base-urls", response_model=BaseUrlRead)
def create_base_url(
    data: BaseUrlCreate,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> BaseUrlRead:
    """Create a new base URL."""
    try:
        base_url = test_crud.create_base_url(db, org.id, data)
        return BaseUrlRead.from_orm(base_url)
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(e)
        ) from e


@router.get("/base-urls/{base_url_id}", response_model=BaseUrlRead)
def get_base_url(
    base_url_id: int,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> BaseUrlRead:
    """Get a specific base URL."""
    base_url = test_crud.get_base_url(db, org.id, base_url_id)
    if not base_url:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Base URL not found"
        )
    return BaseUrlRead.from_orm(base_url)


@router.patch("/base-urls/{base_url_id}", response_model=BaseUrlRead)
def update_base_url(
    base_url_id: int,
    data: BaseUrlUpdate,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> BaseUrlRead:
    """Update a base URL."""
    try:
        base_url = test_crud.update_base_url(db, org.id, base_url_id, data)
        if not base_url:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Base URL not found"
            )
        return BaseUrlRead.from_orm(base_url)
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(e)
        ) from e


@router.delete("/base-urls/{base_url_id}", response_model=Dict[str, Any])
def delete_base_url(
    base_url_id: int,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> Dict[str, Any]:
    """Delete a base URL."""
    try:
        success = test_crud.delete_base_url(db, org.id, base_url_id)
        if not success:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND, detail="Base URL not found"
            )
        return {"message": "Base URL deleted successfully"}
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(e)
        ) from e


@router.get("/auth-modules/{base_url_id}", response_model=List[TestListItem])
async def get_available_auth_modules(
    base_url_id: int,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> List[TestListItem]:
    """Get tests that can be used as auth modules (same base URL)."""
    # Get all tests with matching base_url_id
    tests: List[TestListItem] = test_crud.get_tests_with_latest_info(
        db,
        org_id=org.id,
        base_url_filter=base_url_id,  # Need to add this parameter to the function
    )
    return tests


# mypy app/features/tests/endpoints.py
@router.get("", response_model=List[TestListItem])
def list_tests(
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
    skip: int = 0,
    limit: int = 100,
    tag: Optional[str] = None,
    search: Optional[str] = None,
    base_url_filter: Optional[int] = None,
    suite_id: Optional[int] = None,
) -> List[TestListItem]:
    """List all tests with their latest version and status information."""
    try:
        tests: List[TestListItem] = test_crud.get_tests_with_latest_info(
            db,
            org.id,
            skip=skip,
            limit=limit,
            tag=tag,
            search=search,
            base_url_filter=base_url_filter,
            suite_id=suite_id,
        )

        # Check for draft steps for each test
        for test in tests:
            if test.slug:
                drafts = redis_client.get_step_drafts(
                    org.id, user_data.user.id, test.slug
                )
                test.has_draft = len(drafts) > 0

        return tests
    except Exception as e:
        import traceback

        traceback.print_exc()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch tests: {str(e)}",
        ) from e


@router.get("/by-base-url", response_model=TestsByBaseUrlResponse)
def list_tests_by_base_url(
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> TestsByBaseUrlResponse:
    """List all tests grouped by their base URL."""
    try:
        # Get all base URLs for the organization
        test_crud.get_base_urls(db, org.id)

        # Get all tests
        all_tests = test_crud.get_tests_with_latest_info(db, org.id, limit=1000)

        # Group tests by base URL
        tests_by_base_url: TestsByBaseUrlResponse = TestsByBaseUrlResponse(
            no_base_url=[], by_base_url={}
        )

        for test in all_tests:
            if test.base_url:
                base_url_key = test.base_url.url
                if base_url_key not in tests_by_base_url.by_base_url:
                    tests_by_base_url.by_base_url[base_url_key] = TestsByBaseUrlItem(
                        base_url=test.base_url, tests=[]
                    )
                tests_by_base_url.by_base_url[base_url_key].tests.append(test)
            else:
                tests_by_base_url.no_base_url.append(test)

        return tests_by_base_url
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch tests by base URL: {str(e)}",
        ) from e


@router.get("/stats/by-base-url", response_model=TestStatsByBaseUrlResponse)
def get_test_stats_by_base_url(
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> TestStatsByBaseUrlResponse:
    """Get test count statistics grouped by base URL."""
    try:
        return test_service.get_test_stats_by_base_url(org.id, db)
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to fetch test statistics: {str(e)}",
        ) from e


@router.post("", response_model=TestCaseRead)
def create_test_case(
    data: TestCaseCreate,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> TestCaseRead:
    """Create a new test case."""
    try:
        # Get user ID from current user

        # Create the test case with dependencies
        test_case = test_crud.create_test_with_dependencies(db, data, int(org.id))
        return TestCaseRead.from_orm(test_case)

    except ValueError as e:
        import traceback

        traceback.print_exc()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(e)
        ) from e
    except Exception as e:
        import traceback

        traceback.print_exc()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(e)
        ) from e


@router.get("/{slug}", response_model=TestDetailResponse)
def get_test_details(
    slug: str,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> TestDetailResponse:
    """Get test details with saved steps or drafts (no version concept exposed)."""

    # Get the test case with its saved steps (internally uses version)
    result = test_crud.get_test_by_slug_with_latest_version(
        db, org.id, str(slug), "main"  # Always use main branch
    )

    if not result:
        # Return a minimal response for new test cases
        return TestDetailResponse(
            test=None,
            yaml=None,
            has_draft=False,
            steps=[],
            is_auth_module=False,
            is_setup_module=False,
            is_teardown_module=False,
            dependency_ids=[],
        )

    # Extract dependency IDs from the dependencies relationship
    dependency_ids = []
    if result["test"] and hasattr(result["test"], "dependencies"):
        try:
            # Load dependencies if not already loaded
            dependencies = (
                result["test"].dependencies.all()
                if hasattr(result["test"].dependencies, "all")
                else []
            )
            dependency_ids = [dep.id for dep in dependencies if dep is not None]
        except Exception:
            # If dependencies relationship is not loaded, leave as empty list
            dependency_ids = []

    # Format the response without exposing version details
    response = TestDetailResponse(
        test=TestResponse(
            id=result["test"].id,
            slug=result["test"].slug,
            name=result["test"].name,
            description=result["test"].description,
            business_logic_description=result["test"].business_logic_description,
            default_tags=result["test"].default_tags or [],
            suite_id=result["test"].suite_id,
            # Get base_url from suite relationship
            base_url=BaseUrlRead(
                id=result["test"].suite.base_url.id,
                organization_id=result["test"].suite.base_url.organization_id,
                url=result["test"].suite.base_url.url,
                created_at=result["test"].suite.base_url.created_at,
            )
            if hasattr(result["test"], "suite")
            and result["test"].suite
            and hasattr(result["test"].suite, "base_url")
            and result["test"].suite.base_url
            else None,
            auth_module_id=result["test"].auth_module_id,
            created_at=result["test"].created_at,
            runCount=getattr(result["test"], "runCount", 0),
            is_dev_branch_test=result["test"].is_dev_branch_test,
            first_saved_at=result["test"].first_saved_at,
            execution_mode=result["test"].execution_mode,
            files=[
                FileRead(
                    id=str(ref.file.id) if ref.file and hasattr(ref.file, "id") else "",
                    file_name=getattr(ref.file, "file_name", "unknown")
                    if ref.file
                    else "unknown",
                    content_type=getattr(ref.file, "content_type", "")
                    if ref.file
                    else "",
                    size_bytes=getattr(ref.file, "size_bytes", 0) if ref.file else 0,
                    created_at=getattr(ref.file, "created_at", datetime.now())
                    if ref.file
                    else datetime.now(),
                    organization_id=getattr(ref.file, "organization_id", org.id)
                    if ref.file
                    else org.id,
                )
                for ref in result["test"].file_references
                if ref
                and ref.file
                and hasattr(ref.file, "id")  # Only include if file has required data
            ]
            if result["test"].file_references
            else [],
        )
        if result["test"]
        else None,
        yaml=None,
        has_draft=False,
        steps=[],
        is_auth_module=result["test"].is_auth_module,
        is_setup_module=result["test"].is_setup_module,
        is_teardown_module=result["test"].is_teardown_module,
        dependency_ids=dependency_ids,
    )

    # Include saved data from the version (but don't expose that it's from a version)
    if result["version"]:
        response.yaml = result["version"].yaml_blob

        # Fetch and add saved steps
        steps = (
            db.query(Step)
            .filter(Step.version_id == result["version"].id)
            .order_by(Step.order)
            .all()
        )

        response.steps = [
            StepResponse(type=step.type.value, payload=step.payload, order=step.order)
            for step in steps
        ]

    # Check if there are any drafts
    drafts = redis_client.get_step_drafts(int(org.id), user_data.user.id, slug)
    response.has_draft = len(drafts) > 0

    logger.info(f"[GET_TEST_DETAILS] Found {len(drafts)} drafts for slug={slug}")
    for draft in drafts:
        if draft.get("type") == "WAIT":
            wait_mode = draft.get("payload", {}).get("waitMode", "unknown")
            draft_id = draft.get("payload", {}).get("id", "unknown")
            logger.info(
                f"[GET_TEST_DETAILS] WAIT draft found: id={draft_id}, waitMode={wait_mode}"
            )

    return response


@router.delete("/{id}", response_model=Dict[str, Any])
def delete_test_case(
    id: int,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> Dict[str, Any]:
    test_case = test_crud.get_test_case_by_id(db, org.id, id)
    if not test_case:
        raise HTTPException(status_code=404, detail="Test case not found")
    test_crud.delete_test_case(db, int(test_case.id), org.id)
    return {"message": "Test case deleted"}


@router.post("/{test_id}/duplicate", response_model=TestCaseRead, status_code=201)
def duplicate_test(
    test_id: int,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> TestCaseRead:
    """Duplicate a test case with all its data."""
    try:
        new_test = test_crud.duplicate_test_case(
            db,
            test_id,
            org.id,
            user_id=user_data.user.id,  # Pass the current user's ID
        )
        return TestCaseRead.from_orm(new_test)
    except ValueError as e:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(e)) from e
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to duplicate test: {str(e)}",
        ) from e


@router.delete("", response_model=Dict[str, Any])
def delete_multiple_test_cases(
    test_ids: List[str] = Body(...),
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> Dict[str, Any]:
    """Delete multiple test cases by their IDs."""
    deleted_count = 0
    errors = []

    for test_id in test_ids:
        try:
            # Check if test exists and belongs to the org
            test_case = (
                db.query(TestCase)
                .filter(TestCase.id == test_id, TestCase.organization_id == org.id)
                .first()
            )

            if test_case:
                test_crud.delete_test_case(db, int(test_case.id), org.id)
                deleted_count += 1
            else:
                errors.append(f"Test with ID {test_id} not found or not accessible")
        except Exception as e:
            errors.append(f"Error deleting test {test_id}: {str(e)}")

    return {
        "message": f"Deleted {deleted_count} test(s)",
        "deleted_count": deleted_count,
        "errors": errors if errors else None,
    }


# ────────────────────────────────────────────────────────────────────────────
#  Browser Configuration Endpoints
# ────────────────────────────────────────────────────────────────────────────


# ────────────────────────────────────────────────────────────────────────────
#  File-Test Association Endpoints
# ────────────────────────────────────────────────────────────────────────────


@router.get("/{slug}/files", response_model=List[FileRead])
def get_test_files(
    slug: str,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> List[FileRead]:
    """Get all files associated with a test case."""
    files: List[FileRead] = test_service.get_test_files_by_slug(slug, org.id, db)
    return files


@router.get("/{slug}/files/available", response_model=List[FileRead])
def get_available_files_for_upload(
    slug: str,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> List[FileRead]:
    """Get files available for FILE_UPLOAD steps in a test."""
    files: List[FileRead] = test_service.get_available_files_for_upload_step(
        slug, org.id, db
    )
    return files


@router.post("/{test_id}/files", response_model=Dict[str, Any])
def associate_files_with_test(
    test_id: int,
    file_ids: List[str] = Body(...),
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> Dict[str, Any]:
    """Associate files with a test case."""
    success = test_service.associate_files_with_test(test_id, file_ids, org.id, db)
    if not success:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Test case not found or files do not exist",
        )

    return {"message": f"Associated {len(file_ids)} files with test"}


@router.delete("/{test_id}/files/{file_id}", response_model=Dict[str, Any])
def remove_file_from_test(
    test_id: int,
    file_id: int,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> Dict[str, Any]:
    """Remove a file association from a test case."""
    success = test_service.remove_file_from_test(test_id, file_id, org.id, db)
    if not success:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Test case or file association not found",
        )

    return {"message": "File removed from test"}


# ────────────────────────────────────────────────────────────────────────────
#  Draft Steps Endpoints
# ────────────────────────────────────────────────────────────────────────────


@router.post("/{slug}/draft/add", response_model=Dict[str, Any])
def add_step_draft_legacy(
    slug: str,
    step_data: StepDraft,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> Dict[str, Any]:
    """Legacy endpoint to add a step draft to a test case."""
    return add_step_draft(slug, step_data, db, user_data, org)


@router.get("/{slug}/drafts", response_model=List[Dict[str, Any]])
def get_draft_steps(
    slug: str,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> List[Dict[str, Any]]:
    """Get draft steps for a test case identified by slug."""
    logger.info(f"[GET_DRAFT_STEPS] Fetching drafts for slug={slug}")

    # Get drafts from Redis
    drafts = redis_client.get_step_drafts(int(org.id), user_data.user.id, slug)
    logger.info(
        f"[GET_DRAFT_STEPS] Retrieved {len(drafts) if drafts else 0} drafts from Redis"
    )

    # Ensure we return a list of dicts
    if not isinstance(drafts, list):
        logger.warning(
            "[GET_DRAFT_STEPS] Drafts is not a list, returning empty array",
            category=LogCategory.TEST,
        )
        return []

    # Filter valid drafts and sort by order
    valid_drafts = [draft for draft in drafts if isinstance(draft, dict)]
    logger.info(f"[GET_DRAFT_STEPS] {len(valid_drafts)} valid drafts after filtering")

    # Log any WAIT steps found
    for draft in valid_drafts:
        if draft.get("type") == "WAIT":
            wait_mode = draft.get("payload", {}).get("waitMode", "unknown")
            logger.info(
                f"[GET_DRAFT_STEPS] Found WAIT step with waitMode={wait_mode}, id={draft.get('payload', {}).get('id')}"
            )

    # Sort by the order field in the payload
    sorted_drafts = sorted(
        valid_drafts, key=lambda d: d.get("payload", {}).get("order", float("inf"))
    )

    logger.info(
        f"[GET_DRAFT_STEPS] Returning {len(sorted_drafts)} sorted draft steps for {slug}"
    )
    return sorted_drafts


@router.post(
    "/direct-save", response_model=Dict[str, Any], status_code=status.HTTP_201_CREATED
)
def save_test_direct(
    data: TestVersionCreate,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> Dict[str, Any]:
    """
    Save a test directly without using drafts.
    This is used by the Studio UI to save tests directly.
    """
    try:
        # Check if test case already exists
        test_case = test_crud.get_test_case_by_slug(
            db, int(org.id), data.slug if data.slug is not None else ""
        )

        # If it doesn't exist, create it
        if not test_case:
            test_case = test_crud.create_test_case(
                db,
                int(org.id),
                user_data.user.id,
                TestCaseCreate(
                    slug=str(data.slug) if data.slug is not None else "",
                    name=data.name,
                    description=data.description or f"Test case for {data.slug}",
                    suite_id=1,  # TODO: Get suite ID from context or use default
                    file_ids=[],  # No files for direct save unless specified
                ),
            )

            # Update test case with provided details including business_logic_description
            if (
                data.slug is not None
                and data.slug.startswith("test-")
                and data.slug[5:].isdigit()
                and data.name
                and data.name != test_case.name
            ):
                # Create a proper TestCaseUpdate object
                update_data = TestCaseUpdate(
                    name=data.name,
                    description=data.description or test_case.description,
                    business_logic_description=getattr(
                        data, "business_logic_description", None
                    )
                    or test_case.business_logic_description,
                )

                # Update the test case with the new name and description
                test_case = test_crud.update_test_case(
                    db, int(test_case.id), int(org.id), update_data
                )

        # Set first_saved_at if this is the first save
        if test_case and test_case.first_saved_at is None:
            test_case.first_saved_at = datetime.now()
            db.commit()
            db.refresh(test_case)

        # Prepare steps to ensure they have the right structure
        updated_steps = []
        for step_data in data.steps:
            # Make sure step payloads have both command and playwright fields
            if "schema" in step_data.payload and step_data.payload["schema"] == "1.0.0":
                payload = step_data.payload.copy()

                # Add missing fields to avoid validation errors
                if "command" in payload and "playwright" not in payload:
                    payload["playwright"] = payload["command"]
                elif "playwright" in payload and "command" not in payload:
                    payload["command"] = payload["playwright"]

                # Update the step
                updated_steps.append(
                    StepCreate(
                        type=step_data.type, payload=payload, order=step_data.order
                    )
                )
            else:
                # If not a schema 1.0.0 payload, just pass it through
                updated_steps.append(step_data)

        # Create a copy of the data with the corrected name and steps
        updated_data = TestVersionCreate(
            branch="main",  # Always use main branch
            yaml_blob=data.yaml_blob,
            name=test_case.name if test_case else "",
            description=data.description
            or (test_case.description if test_case else ""),
            slug=data.slug,
            steps=updated_steps,
        )

        # Save the test (internally uses version but we hide that)
        test_crud.update_or_create_single_version(
            db,
            int(test_case.id) if test_case else 0,
            int(org.id),
            user_data.user.id,
            updated_data,
        )

        # Return success without exposing version details
        return {
            "message": "Test saved successfully",
            "test_id": test_case.id if test_case else 0,
            "slug": test_case.slug if test_case else "",
            "is_first_save": test_case.first_saved_at is None if test_case else True,
        }
    except ValueError as e:
        # Print more details about the steps to help debug validation issues
        if hasattr(data, "steps") and data.steps:
            for _i, step in enumerate(data.steps):
                if hasattr(step, "payload"):
                    pass
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail=str(e)
        ) from e
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to save test: {str(e)}",
        ) from e


def get_test_case_by_slug(db: Session, org_id: int, slug: str) -> Optional[Any]:
    return test_crud.get_test_case_by_slug(db, org_id, slug)


@router.get("/{slug}/runs", response_model=List[RunListItem])
def get_test_runs(
    slug: str,
    limit: int = 10,
    offset: int = 0,
    status: Optional[RunStatus] = None,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> List[RunListItem]:
    """Get paginated run history for a test case identified by slug."""
    user = current_user.user
    org_id = user.default_org_id

    # Get runs for this test
    runs: List[RunListItem] = list_runs_for_test_by_slug(
        db, org_id, slug, limit=limit, offset=offset, status=status
    )

    # Enhance each run with step counts
    for run in runs:
        # Get step counts (passed/failed/total) if any step results exist
        step_counts = get_run_step_counts(db, run.id)
        run.steps_total = step_counts["total"]
        run.steps_passed = step_counts["passed"]
        run.steps_failed = step_counts["failed"]

    return runs


@router.get("/{slug}/runs/{run_id}", response_model=RunWithStepResults)
def get_test_run_detail(
    slug: str,
    run_id: str,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> RunWithStepResults:
    """Get detailed information for a specific test run including step results."""
    org_id = current_user.user.default_org_id

    # First verify this test exists and belongs to the org
    test = test_crud.get_test_case_by_slug(db, org_id, slug)
    if not test:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Test with slug '{slug}' not found",
        )

    # Get run with pre-loaded step results
    run = get_run_with_step_results(db, run_id, org_id)
    if not run:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Run with ID '{run_id}' not found",
        )

    # Get step counts
    run_obj = cast(Run, run)  # Cast to ensure mypy knows it's not None
    step_counts = get_run_step_counts(db, run_obj.id)
    run.steps_total = step_counts["total"]
    run.steps_passed = step_counts["passed"]
    run.steps_failed = step_counts["failed"]

    return run


@router.patch("/{slug}/runs/{run_id}", response_model=RunWithStepResults)
def update_test_run(
    slug: str,
    run_id: str,
    run_data: RunUpdate,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> RunWithStepResults:
    """Update a specific test run (used by runners to update status)."""
    org_id = current_user.user.default_org_id

    # First verify this test exists and belongs to the org
    test = test_crud.get_test_case_by_slug(db, org_id, slug)
    if not test:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Test with slug '{slug}' not found",
        )

    # Update the run
    run = update_run(db, run_id, org_id, run_data)
    if not run:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Run with ID '{run_id}' not found",
        )

    # Get step results for the run
    run = get_run_with_step_results(db, run_id, org_id)
    if not run:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Run with ID '{run_id}' not found after update",
        )

    # Get step counts
    run_obj = cast(Run, run)  # Cast to ensure mypy knows it's not None
    step_counts = get_run_step_counts(db, run_obj.id)
    run.steps_total = step_counts["total"]
    run.steps_passed = step_counts["passed"]
    run.steps_failed = step_counts["failed"]

    return run


@router.post("/{test_id}/runs", response_model=Union[RunRead, List[RunRead]])
def create_test_run(
    test_id: int,
    payload: RunRequestPayload,
    actor: Union[SessionResponse, ApiKeyRead] = Depends(get_actor),
    db: Session = Depends(get_db),
) -> Union[RunRead, List[RunRead]]:
    """Create run(s) for a test and enqueue the executor task(s).

    The caller supplies test_id (numeric primary key) and optional environment_id.
    The test's saved state is automatically used for execution.
    If the test has scenarios and expand_scenarios=True, creates multiple runs.
    """
    # Determine organization and user based on authentication method
    if isinstance(actor, SessionResponse):
        user = actor.user
        org_id = user.default_org_id
        user_id = user.id
    else:  # API key
        api_key = actor
        if not api_key:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED, detail="API key is required"
            )
        org_id = api_key.organization_id
        user_id = None
    # Resolve test and get its saved state
    test = (
        db.query(TestCase)
        .filter(TestCase.id == test_id, TestCase.organization_id == org_id)
        .first()
    )
    if not test:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Test with ID {test_id} not found in organization {org_id}",
        )

    # Check if this should run with organizational scenario table
    if payload.scenario_table_id:
        from backend.app.features.tests.endpoints_scenario_runs import (
            create_scenario_runs_from_table,
        )

        return create_scenario_runs_from_table(
            test_id=test_id,
            scenario_table_id=payload.scenario_table_id,
            environment_id=payload.environment_id,
            base_url_override=payload.base_url_override,
            skip_auth_module=payload.skip_auth_module,
            trigger=payload.trigger,
            ci_meta=payload.ci_meta,
            actor=actor,
            db=db,
        )

    # Natural language tests don't need saved steps
    if test.execution_mode == ExecutionMode.natural_language:
        # For NL tests, we just need the business logic description
        if not test.business_logic_description:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Natural language test has no description. Please add a test description.",
            )
        # Create a dummy version for NL tests if needed
        latest_version = test_crud.get_latest_test_version(db, test.id)
        if not latest_version:
            # Create an empty version for NL tests
            # TestVersionCreate is already imported at the top
            version_data = TestVersionCreate(
                slug=test.slug,
                name=test.name,
                description=test.description,
                business_logic_description=test.business_logic_description,
                steps=[],
                branch="main",
                yaml_blob="",  # Empty YAML for NL tests
            )
            latest_version = test_crud.create_test_version(
                db, test.id, org_id, user_id or 0, version_data
            )
    else:
        # Get the saved state (internally uses version but we hide that)
        latest_version = test_crud.get_latest_test_version(db, test.id)
        if not latest_version:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Test has no saved steps. Please save the test first.",
            )

    # Skip step validation for natural language tests
    if test.execution_mode != ExecutionMode.natural_language:
        # Check for PENDING steps in the test
        steps = test_crud.get_steps(db, latest_version.id)
        pending_steps = [s for s in steps if s.type == StepType.PENDING]
        if pending_steps:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Cannot run test with {len(pending_steps)} uncompiled step(s). Please compile all natural language steps first.",
            )

    # Also check auth module steps if attached
    if test.auth_module_id:
        auth_version = test_crud.get_latest_test_version(db, test.auth_module_id)
        if auth_version:
            auth_steps = test_crud.get_steps(db, auth_version.id)
            auth_pending = [s for s in auth_steps if s.type == StepType.PENDING]
            if auth_pending:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Cannot run test: auth module has {len(auth_pending)} uncompiled step(s).",
                )

    # Merge ci_meta and base_url_override if provided
    merged_meta = payload.ci_meta.copy() if payload.ci_meta else {}
    if payload.base_url_override:
        merged_meta["base_url_override"] = payload.base_url_override

    # Add skip_auth_module flag to ci_meta
    if payload.skip_auth_module:
        merged_meta["skip_auth_module"] = True

    # Add execution_context to ci_meta if provided
    if payload.execution_context:
        merged_meta["execution_context"] = payload.execution_context

    # Log auth module info for observability
    if test.auth_module_id and not payload.skip_auth_module:
        (db.query(TestCase).filter(TestCase.id == test.auth_module_id).first())

    # Check if we should expand scenarios
    logger.info(f"[SCENARIO DEBUG] Checking scenario expansion for test {test_id}")
    logger.info(
        f"[SCENARIO DEBUG] expand_scenarios parameter: {payload.expand_scenarios}"
    )

    should_expand = test_crud.should_expand_scenarios_for_test(db, test)
    logger.info(
        f"[SCENARIO DEBUG] should_expand_scenarios_for_test returned: {should_expand}"
    )

    if payload.expand_scenarios and should_expand:
        logger.info(f"[SCENARIO DEBUG] Expanding scenarios for test {test_id}")
        # Create multiple runs for scenarios
        base_run_data = {
            "organization_id": org_id,
            "test_version_id": latest_version.id,
            "trigger": payload.trigger if payload.trigger else RunTrigger.manual,
            "environment_id": payload.environment_id,
            "ci_meta": merged_meta or None,
            "status": RunStatus.queued,
            "user_id": user_id,
            "execution_mode": "natural_language"
            if test.execution_mode == ExecutionMode.natural_language
            else None,
        }

        runs = test_crud.create_runs_for_test_scenarios(
            db=db, test=test, base_run_data=base_run_data
        )
        logger.info(f"[SCENARIO DEBUG] Created {len(runs)} runs for test {test_id}")

        db.commit()

        # Queue all runs
        for run in runs:
            logger.info(
                f"[SCENARIO DEBUG] Queuing run {run.id} for scenario: {run.scenario_name}"
            )
            # Use v2 executor based on RUNNER_VERSION setting
            task_name = (
                "backend.app.tasks.run_executor_v2.run_executor_v2"
                if settings.RUNNER_VERSION == "v2"
                else "backend.app.tasks.run_executor.run_executor"
            )
            task_result = celery_app.send_task(
                task_name,
                args=[str(run.id)],
                queue="runs",
            )
            logger.info(
                f"[SCENARIO DEBUG] Celery task queued: {task_result} for run ID: {run.id} (scenario: {run.scenario_name})"
            )

        # Return list of runs
        return [RunRead.model_validate(run) for run in runs]
    else:
        logger.info(
            f"[SCENARIO DEBUG] Creating single run (no scenario expansion) for test {test_id}"
        )
        # Single run (existing behavior)
        run_create = RunCreate(
            organization_id=org_id,
            test_version_id=latest_version.id,
            trigger=payload.trigger if payload.trigger else RunTrigger.manual,
            environment_id=payload.environment_id,
            ci_meta=merged_meta or None,
            status=RunStatus.queued,
            user_id=user_id,
            execution_mode="natural_language"
            if test.execution_mode == ExecutionMode.natural_language
            else None,
        )

        new_run: Run = create_run(db, run_create)  # Persist

        # Enqueue executor task
        # Use v2 executor based on RUNNER_VERSION setting
        task_name = (
            "backend.app.tasks.run_executor_v2.run_executor_v2"
            if settings.RUNNER_VERSION == "v2"
            else "backend.app.tasks.run_executor.run_executor"
        )
        task_result = celery_app.send_task(
            task_name,
            args=[str(new_run.id)],
            queue="runs",
        )

        # Prepare response (step counts zero initially)
        run_with_steps = get_run_with_step_results(db, new_run.id, org_id)
        if run_with_steps:
            step_counts = get_run_step_counts(db, new_run.id)
            run_with_steps.steps_total = step_counts["total"]
            run_with_steps.steps_passed = step_counts["passed"]
            run_with_steps.steps_failed = step_counts["failed"]

        return new_run  # fallback


@router.post("/{test_id}/runs/organizational-scenarios", response_model=List[RunRead])
def create_organizational_scenario_runs(
    test_id: int,
    payload: RunRequestPayload,
    actor: Union[SessionResponse, ApiKeyRead] = Depends(get_actor),
    db: Session = Depends(get_db),
) -> List[RunRead]:
    """Create runs for all scenarios in an organizational scenario table linked to this test."""
    if not payload.scenario_table_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="scenario_table_id is required",
        )

    from backend.app.features.tests.endpoints_scenario_runs import (
        create_scenario_runs_from_table,
    )

    result: List[RunRead] = create_scenario_runs_from_table(
        test_id=test_id,
        scenario_table_id=payload.scenario_table_id,
        environment_id=payload.environment_id,
        base_url_override=payload.base_url_override,
        skip_auth_module=payload.skip_auth_module,
        trigger=payload.trigger,
        ci_meta=payload.ci_meta,
        actor=actor,
        db=db,
    )
    return result


@router.post("/{test_id}/runs/scenarios", response_model=List[RunRead])
def create_scenario_test_runs(
    test_id: int,
    payload: RunRequestPayload,
    actor: Union[SessionResponse, ApiKeyRead] = Depends(get_actor),
    db: Session = Depends(get_db),
) -> List[RunRead]:
    """Create runs for all enabled scenarios in a test with scenario table.

    This endpoint checks if the test has scenario tables enabled and creates
    one run for each enabled scenario, injecting the scenario variables.
    """
    # Determine organization and user based on authentication method
    if isinstance(actor, SessionResponse):
        user = actor.user
        org_id = user.default_org_id
        user_id = user.id
    else:  # API key
        api_key = actor
        if not api_key:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED, detail="API key is required"
            )
        org_id = api_key.organization_id
        user_id = None

    # Resolve test and check if it has scenario tables
    test = (
        db.query(TestCase)
        .filter(TestCase.id == test_id, TestCase.organization_id == org_id)
        .first()
    )
    if not test:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Test with ID {test_id} not found in organization {org_id}",
        )

    # Check if scenario tables are enabled
    # if not test.scenario_table_enabled:
    #     raise HTTPException(
    #         status_code=status.HTTP_400_BAD_REQUEST,
    #         detail="Test does not have scenario tables enabled",
    #     )

    # Get enabled scenarios
    scenarios = test.scenario_table_data or []
    enabled_scenarios = [s for s in scenarios if s.get("enabled", True)]

    if not enabled_scenarios:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No enabled scenarios found in test",
        )

    # Get the saved state (internally uses version but we hide that)
    latest_version = test_crud.get_latest_test_version(db, test.id)
    if not latest_version:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Test has no saved steps. Please save the test first.",
        )

    # Check for PENDING steps in the test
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
        merged_meta = payload.ci_meta.copy() if payload.ci_meta else {}
        if payload.base_url_override:
            merged_meta["base_url_override"] = payload.base_url_override
        if payload.skip_auth_module:
            merged_meta["skip_auth_module"] = True

        # Build RunCreate object with scenario data
        run_create = RunCreate(
            organization_id=org_id,
            test_version_id=latest_version.id,
            trigger=payload.trigger if payload.trigger else RunTrigger.manual,
            environment_id=payload.environment_id,
            ci_meta=merged_meta or None,
            status=RunStatus.queued,
            user_id=user_id,
            scenario_index=idx,
            scenario_name=scenario.get("name", f"Scenario {idx + 1}"),
            scenario_data=scenario.get("data", {}),
        )

        run: Run = create_run(db, run_create)  # Persist

        # Enqueue executor task
        # Use v2 executor based on RUNNER_VERSION setting
        task_name = (
            "backend.app.tasks.run_executor_v2.run_executor_v2"
            if settings.RUNNER_VERSION == "v2"
            else "backend.app.tasks.run_executor.run_executor"
        )
        celery_app.send_task(
            task_name,
            args=[str(run.id)],
            queue="runs",
        )

        runs.append(run)

    return runs


@router.put("/{slug}/draft/step/{step_id}", response_model=Dict[str, Any])
def update_step_draft_endpoint(
    slug: str,
    step_id: str,
    step_data: StepDraft,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> Dict[str, Any]:
    """Update an existing step draft identified by its payload.id."""
    logger.info(
        "[UPDATE_STEP_DRAFT] ============ UPDATE REQUEST RECEIVED ============",
        category=LogCategory.TEST,
    )
    logger.info(f"[UPDATE_STEP_DRAFT] Starting update: slug={slug}, step_id={step_id}")
    logger.info(f"[UPDATE_STEP_DRAFT] User: {user_data.user.email}")
    logger.info(f"[UPDATE_STEP_DRAFT] Step type: {step_data.type}")
    logger.info(f"[UPDATE_STEP_DRAFT] Step payload: {step_data.payload}")

    # Special logging for WAIT steps
    if step_data.type == "WAIT":
        logger.info(
            "[UPDATE_STEP_DRAFT] WAIT step update detected", category=LogCategory.TEST
        )
        logger.info(
            f"[UPDATE_STEP_DRAFT] waitMode: {step_data.payload.get('waitMode')}"
        )
        logger.info(
            f"[UPDATE_STEP_DRAFT] Full WAIT payload: {json.dumps(step_data.payload, indent=2)}"
        )

    # Fetch existing drafts for this test
    drafts = redis_client.get_step_drafts(int(org.id), user_data.user.id, slug)
    logger.info(f"[UPDATE_STEP_DRAFT] Current drafts count: {len(drafts)}")

    # Log all drafts to see what we have
    for i, draft in enumerate(drafts):
        draft_type = draft.get("type", "unknown")
        draft_id = draft.get("payload", {}).get("id", "unknown")
        logger.info(f"[UPDATE_STEP_DRAFT] Draft {i}: type={draft_type}, id={draft_id}")
        if draft_type == "WAIT":
            current_mode = draft.get("payload", {}).get("waitMode", "unknown")
            logger.info(
                f"[UPDATE_STEP_DRAFT] Current WAIT mode for {draft_id}: {current_mode}"
            )

    # Locate the draft by payload.id
    try:
        index = next(
            i
            for i, d in enumerate(drafts)
            if str(d.get("payload", {}).get("id")) == str(step_id)
        )
        logger.info(f"[Backend] Found step at index {index}")
        logger.info(f"[Backend] Current step data: {drafts[index]}")
    except StopIteration:
        logger.error(f"[Backend] Step draft not found: {step_id}")
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Step draft not found"
        ) from None

    # Update the draft in Redis (reuses helper to keep expiry)
    logger.info(
        "[UPDATE_STEP_DRAFT] Updating Redis with new step data",
        category=LogCategory.TEST,
    )
    step_dict = step_data.dict()
    logger.info(f"[UPDATE_STEP_DRAFT] Step dict to save: {step_dict}")
    logger.info(
        f"[UPDATE_STEP_DRAFT] Step payload order: {step_dict.get('payload', {}).get('order')}"
    )

    # Log before and after for WAIT steps
    if step_data.type == "WAIT":
        logger.info(
            f"[UPDATE_STEP_DRAFT] BEFORE - Current step at index {index}: {drafts[index]}"
        )
        logger.info(f"[UPDATE_STEP_DRAFT] AFTER - New step data: {step_dict}")

    success = redis_update_step_draft(
        int(org.id), user_data.user.id, slug, index, step_dict
    )

    if not success:
        logger.error(
            "[Backend] Failed to update step draft in Redis", category=LogCategory.TEST
        )
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to update step draft",
        )

    # Return updated list for convenience
    updated_drafts = redis_client.get_step_drafts(int(org.id), user_data.user.id, slug)
    logger.info(
        f"[Backend] Update successful. Updated drafts count: {len(updated_drafts)}"
    )

    # Log the order of all steps after update
    step_orders = []
    for draft in updated_drafts:
        step_orders.append(
            {
                "id": draft.get("payload", {}).get("id"),
                "order": draft.get("payload", {}).get("order"),
                "title": draft.get("payload", {}).get("title", "No title"),
            }
        )
    logger.info(f"[Backend] Step orders after update: {step_orders}")

    return {"message": "Step draft updated", "drafts": updated_drafts}


@router.delete("/{slug}/draft/step/{step_id}", response_model=dict[str, Any])
def delete_step_draft(
    slug: str,
    step_id: str,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> dict[str, Any]:
    drafts = redis_client.get_step_drafts(int(org.id), user_data.user.id, slug)

    # keep everything except the one we're deleting
    new_drafts = [d for d in drafts if str(d.get("payload", {}).get("id")) != step_id]

    # overwrite + preserve expiry
    redis_client.set_step_drafts(int(org.id), user_data.user.id, slug, new_drafts)

    return {"message": "deleted", "drafts": new_drafts}


@router.get("/{slug}/draft/debug", response_model=Dict[str, Any])
def debug_draft_steps(
    slug: str,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> Dict[str, Any]:
    """Debug endpoint to check draft state and WAIT steps."""
    drafts = redis_client.get_step_drafts(int(org.id), user_data.user.id, slug)

    wait_steps = []
    all_steps = []

    for i, draft in enumerate(drafts):
        step_info = {
            "index": i,
            "id": draft.get("payload", {}).get("id"),
            "type": draft.get("type"),
            "order": draft.get("payload", {}).get("order"),
            "title": draft.get("payload", {}).get("title", "No title"),
        }
        all_steps.append(step_info)

        if draft.get("type") == "WAIT":
            wait_info = {
                "index": i,
                "id": draft.get("payload", {}).get("id"),
                "waitMode": draft.get("payload", {}).get("waitMode"),
                "condition": draft.get("payload", {}).get("condition"),
                "targetText": draft.get("payload", {}).get("targetText"),
                "fixedDuration": draft.get("payload", {}).get("fixedDuration"),
                "maxTimeout": draft.get("payload", {}).get("maxTimeout"),
                "order": draft.get("payload", {}).get("order"),
            }
            wait_steps.append(wait_info)

    return {
        "total_drafts": len(drafts),
        "all_steps": all_steps,
        "wait_steps": wait_steps,
        "redis_key": f"draft:steps:{org.id}:{user_data.user.id}:{slug}",
        "timestamp": datetime.now().isoformat(),
    }


@router.post("/{slug}/draft/reorder", response_model=Dict[str, Any])
def reorder_draft_steps(
    slug: str,
    step_ids: List[str] = Body(..., description="Ordered list of step IDs"),
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> Dict[str, Any]:
    """Reorder draft steps based on provided step ID order."""
    drafts = redis_client.get_step_drafts(int(org.id), user_data.user.id, slug)

    # Create a map of step ID to draft
    draft_map = {draft.get("payload", {}).get("id"): draft for draft in drafts}

    # Reorder based on provided IDs
    reordered_drafts = []
    for i, step_id in enumerate(step_ids):
        if step_id in draft_map:
            draft = draft_map[step_id]
            # Update the order field
            draft["payload"]["order"] = i
            reordered_drafts.append(draft)
            logger.info(f"[REORDER] Step {step_id} now has order {i}")
        else:
            logger.warning(f"[REORDER] Step ID {step_id} not found in drafts")

    # Save the reordered drafts
    redis_client.set_step_drafts(int(org.id), user_data.user.id, slug, reordered_drafts)

    return {
        "message": "Steps reordered successfully",
        "total_steps": len(reordered_drafts),
        "order": [
            {
                "id": draft.get("payload", {}).get("id"),
                "order": draft.get("payload", {}).get("order"),
                "type": draft.get("type"),
                "title": draft.get("payload", {}).get("title", "No title"),
            }
            for draft in reordered_drafts
        ],
    }


@router.delete("/{slug}/draft/clear", response_model=Dict[str, Any])
def clear_draft_steps(
    slug: str,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> Dict[str, Any]:
    """Clear all draft steps for current user, reverting to saved version."""
    redis_client.delete_step_drafts(int(org.id), user_data.user.id, slug)
    return {"message": "Draft steps cleared", "drafts": []}


@router.get("/{slug}/auth-steps", response_model=AuthStepsResponse)
def get_auth_steps(
    slug: str,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> AuthStepsResponse:
    """
    Return the latest version's steps of the auth module attached to `slug`.
    Also includes auth module metadata like expected_redirect_url.
    Empty dict if none attached.
    """
    test_case = test_crud.get_test_case_by_slug(db, org.id, slug)
    if not test_case or not test_case.auth_module_id:
        return AuthStepsResponse(steps=[], auth_module=None)

    # Get the auth module test
    auth_module = (
        db.query(TestCase).filter(TestCase.id == test_case.auth_module_id).first()
    )
    if not auth_module:
        return AuthStepsResponse(steps=[], auth_module=None)

    auth_tv = test_crud.get_latest_test_version(db, test_case.auth_module_id)
    if not auth_tv:
        return AuthStepsResponse(steps=[], auth_module=None)

    steps = test_crud.get_steps(db, auth_tv.id)

    # Include auth module metadata
    auth_module_data = AuthModuleMetadata(
        id=auth_module.id,
        name=auth_module.name,
        expected_redirect_url=auth_module.expected_redirect_url,
        login_start_url=auth_module.login_start_url,
    )

    return AuthStepsResponse(
        steps=[
            StepResponse(type=s.type.value, payload=s.payload, order=s.order)
            for s in steps
        ],
        auth_module=auth_module_data,
    )


@router.patch("/{slug}/auth-module", response_model=Dict[str, Any])
def update_auth_module(
    slug: str,
    auth_module_id: Optional[int] = Body(...),
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> Dict[str, Any]:
    """Update the auth module for a test case."""
    test_case = test_crud.get_test_case_by_slug(db, org.id, slug)
    if not test_case:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Test case with slug '{slug}' not found",
        )

    # Validate that the auth module exists and has the same base URL if provided
    if auth_module_id is not None and auth_module_id != 0:
        auth_module = test_crud.get_test_case_by_id(db, org.id, auth_module_id)
        if not auth_module:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Auth module with ID {auth_module_id} not found",
            )
        if auth_module.suite_id != test_case.suite_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Auth module must have the same base URL as the test case",
            )

    # Update the test case using the proper CRUD function
    update_data = TestCaseUpdate(auth_module_id=auth_module_id)
    updated_test = test_crud.update_test_case(
        db, test_case.id, int(org.id), update_data
    )

    if not updated_test:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to update test case",
        )

    return {"message": "Auth module updated successfully"}


# Hide/deprecate the versions endpoint by commenting it out or making it internal
# @router.get("/{slug}/versions", response_model=List[TestVersionResponse])
# def get_test_versions(...):
#     """This endpoint is deprecated in single-version mode."""
#     pass


@router.get("/{slug}/latest", response_model=TestDetailResponse)
def get_latest_test_version(
    slug: str,
    branch: str = "main",  # Parameter kept for compatibility but ignored
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> TestDetailResponse:
    """Legacy endpoint - redirects to get_test_details for backward compatibility."""

    return get_test_details(slug, db, user_data, org)


@router.patch("/{test_id}", response_model=TestCaseRead)
def update_test_metadata(
    test_id: int,
    data: TestCaseUpdate,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> TestCaseRead:
    """Update test case metadata (name, description, business logic, etc)."""
    test_case = test_crud.update_test_case(db, test_id, int(org.id), data)
    if not test_case:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Test case not found"
        )
    # Convert TestCase to TestCaseRead
    return TestCaseRead.from_orm(test_case)


@router.get("/auth-modules", response_model=List[TestCaseBase])
def list_auth_modules(
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> List[TestCaseBase]:
    """List all tests marked as auth modules in the organization."""
    auth_modules: List[TestCaseBase] = (
        db.query(TestCase)
        .filter(
            TestCase.organization_id == org.id,
            TestCase.is_auth_module is True,
        )
        .all()
    )
    return auth_modules


@router.post("/execute-plan", response_model=List[List[int]])
def get_test_execution_plan(
    test_ids: List[int],
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> List[List[int]]:
    """Get the execution plan for given test IDs with dependencies."""
    from backend.app.features.tests.service import get_execution_plan

    # Validate all tests belong to user's org
    tests = (
        db.query(TestCase)
        .filter(
            TestCase.id.in_(test_ids),
            TestCase.organization_id == org.id,
        )
        .all()
    )

    if len(tests) != len(test_ids):
        raise HTTPException(status_code=404, detail="One or more tests not found")

    execution_plan: List[List[int]] = get_execution_plan(db, test_ids)
    return execution_plan


@router.put("/{test_id}/dependencies", response_model=TestCaseRead)
def update_test_dependencies(
    test_id: int,
    dependency_ids: List[int],
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> TestCaseRead:
    """Update test dependencies."""
    from backend.app.features.tests.crud import update_test_dependencies

    try:
        test = update_test_dependencies(db, test_id, dependency_ids, org.id)
        return test
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e


@router.get("/{test_id}/validate-auth-module")
def validate_auth_module(
    test_id: int,
    for_test_id: Optional[int] = None,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> Dict[str, Any]:
    """Check if a test can be used as an auth module."""

    # Validate ownership
    test = (
        db.query(TestCase)
        .filter(
            TestCase.id == test_id,
            TestCase.organization_id == org.id,
        )
        .first()
    )

    if not test:
        raise HTTPException(status_code=404, detail="Test not found")

    valid, reason = can_use_as_auth_module(db, test_id, for_test_id)

    return {"valid": valid, "reason": reason}


@router.post("/{test_id}/dev-branch", response_model=TestCaseRead)
def configure_dev_branch(
    test_id: int,
    config: DevBranchConfig,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> TestCaseRead:
    """Configure a test as a development branch test."""
    # Get the test
    test = test_crud.get_test_case_by_id(db, test_id, org.id)
    if not test:
        raise HTTPException(status_code=404, detail="Test not found")

    # Update dev branch fields
    test.is_dev_branch_test = config.is_dev_branch_test

    db.commit()
    db.refresh(test)

    return test


@router.get("/dev-branch-status", response_model=Dict[str, Any])
def get_dev_branch_status(
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> Dict[str, Any]:
    """Get current git branch and list tests tied to it."""
    # Detect current git branch
    import subprocess

    try:
        result = subprocess.run(
            ["git", "rev-parse", "--abbrev-ref", "HEAD"],
            capture_output=True,
            text=True,
            timeout=5,
        )
        current_branch = result.stdout.strip() if result.returncode == 0 else "main"
    except Exception:
        current_branch = "main"

    # Find tests for this branch
    tests = (
        db.query(TestCase)
        .filter(
            TestCase.organization_id == org.id,
            TestCase.is_dev_branch_test is True,
        )
        .all()
    )

    return {
        "current_branch": current_branch,
        "tests": [TestCaseRead.from_orm(test) for test in tests],
        "count": len(tests),
    }


@router.post("/promote-by-branch")
async def promote_tests_by_branch(
    branch_name: str = Body(..., embed=True),
    repo_full_name: Optional[str] = Body(None, embed=True),
    db: Session = Depends(get_db),
    actor: Union[ApiKeyRead, SessionResponse, None] = Depends(get_actor),
) -> Dict[str, Any]:
    """
    Promote all tests created on a specific branch to production.

    This endpoint is typically called by the GitHub integration when a PR is merged.
    It removes dev branch settings and marks tests as promoted.
    """
    if not actor:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required"
        )

    # Get organization ID from actor
    org_id = actor.organization_id

    # Build query
    query = db.query(TestCase).filter(
        TestCase.organization_id == org_id,
        TestCase.created_from_branch == branch_name,
        TestCase.promoted_to_production is False,
    )

    # Filter by repo if provided
    if repo_full_name:
        query = query.filter(TestCase.github_repo == repo_full_name)

    # Get tests to promote
    tests = query.all()

    promoted_tests = []
    for test in tests:
        # Remove dev branch overrides
        test.is_dev_branch_test = False
        test.promoted_to_production = True
        test.promoted_at = datetime.utcnow()

        promoted_tests.append({"id": test.id, "name": test.name, "slug": test.slug})

    db.commit()

    return {
        "promoted_count": len(promoted_tests),
        "tests": promoted_tests,
        "branch": branch_name,
        "repo": repo_full_name,
    }


@router.get("/{test_id}/promotion-status")
async def get_test_promotion_status(
    test_id: int,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> Dict[str, Any]:
    """
    Get promotion status and metadata for a test.

    Shows branch tracking information and promotion history.
    """
    # Get test and verify access
    test = test_crud.get_test_by_id(db, test_id, current_user.organization_id)
    if not test:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Test not found"
        )

    return {
        "test_id": test.id,
        "test_name": test.name,
        "is_dev_branch_test": test.is_dev_branch_test,
        "created_from_branch": test.created_from_branch,
        "created_from_pr": test.created_from_pr,
        "promoted_to_production": test.promoted_to_production,
        "promoted_at": test.promoted_at,
        "github_repo": test.github_repo,
    }


# ────────────────────────────────────────────────────────────────────────────
#  Scenario Table Endpoints
# ────────────────────────────────────────────────────────────────────────────


@router.get("/{test_id}/scenario-table")
async def get_scenario_table(
    test_id: int,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> Dict[str, Any]:
    """Get scenario table configuration for a test."""
    test = test_crud.get_test_by_id(db, test_id, current_user.organization_id)
    if not test:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Test not found"
        )

    return {
        "test_id": test.id,
        "enabled": test.scenario_table_enabled,
        "columns": test.scenario_table_columns or [],
        "data": test.scenario_table_data or [],
    }


@router.put("/{test_id}/scenario-table")
async def update_scenario_table(
    test_id: int,
    body: Dict[str, Any] = Body(...),
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> Dict[str, Any]:
    """Update scenario table configuration for a test."""
    test = test_crud.get_test_by_id(db, test_id, current_user.organization_id)
    if not test:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Test not found"
        )

    enabled = body.get("enabled", False)
    columns = body.get("columns", [])
    data = body.get("data", [])

    # Validate scenario data matches columns
    if enabled and data:
        column_names = {col["name"] for col in columns}
        for idx, scenario in enumerate(data):
            scenario_keys = set(scenario.get("data", {}).keys())
            if not scenario_keys.issubset(column_names):
                extra_keys = scenario_keys - column_names
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f"Scenario {idx} has invalid columns: {extra_keys}",
                )

    # Update test
    test.scenario_table_enabled = enabled
    test.scenario_table_columns = columns
    test.scenario_table_data = data

    db.commit()
    db.refresh(test)

    return {
        "test_id": test.id,
        "enabled": test.scenario_table_enabled,
        "columns": test.scenario_table_columns,
        "data": test.scenario_table_data,
    }


# ────────────────────────────────────────────────────────────────────────────
#  AI Step Compilation Endpoints
# ────────────────────────────────────────────────────────────────────────────


class CompileStepRequest(BaseModel):
    """Request body for compiling AI_NL steps."""

    substeps: List[Dict[str, Any]]
    # Optional: include the full step data for draft steps
    step_data: Optional[Dict[str, Any]] = None


@router.post("/draft/steps/{step_id}/compile", response_model=Dict[str, Any])
async def compile_draft_ai_nl_step(
    step_id: str,
    request: CompileStepRequest,
    user_data: SessionResponse = Depends(get_current_user),
) -> Dict[str, Any]:
    """Compile a draft AI_NL step without requiring it to be saved to the database."""
    logger.info(f"Compile draft endpoint called for step_id={step_id}")

    if not request.step_data:
        raise HTTPException(
            status_code=400, detail="step_data is required for draft steps"
        )

    # Working with a draft step that's not yet saved
    # Validate substeps format
    valid_substeps = []
    for substep in request.substeps:
        # Handle both formats:
        # 1. substeps with top-level verb field
        # 2. substeps with action in metadata field (from AI execution)
        verb = None
        args = {}
        reasoning = ""

        if isinstance(substep, dict):
            # Check for top-level verb field first
            if "verb" in substep:
                verb = substep["verb"]
                args = substep.get("args", {})
                reasoning = substep.get("reasoning", "")
            # Otherwise check for metadata.action format (from AI execution)
            elif (
                "metadata" in substep
                and isinstance(substep["metadata"], dict)
                and "action" in substep["metadata"]
            ):
                verb = substep["metadata"]["action"]
                # Extract args from metadata, excluding action and confidence
                metadata = substep["metadata"].copy()
                metadata.pop("action", None)
                metadata.pop("confidence", None)
                args = metadata
                reasoning = substep.get("content", "")

            if verb:
                valid_substeps.append(
                    {
                        "verb": verb,
                        "args": args,
                        "reasoning": reasoning,
                    }
                )

    updated_payload = {
        **request.step_data.get("payload", {}),
        "mode": "compiled",
        "cachedSubsteps": valid_substeps,
        "cacheMetadata": {
            "compiledAt": datetime.utcnow().isoformat(),
            "compiledBy": user_data.user.email,
            "version": 1,
            "compiledCount": len(valid_substeps),
        },
    }

    return {
        "success": True,
        "compiledStep": {"type": "AI_NL", "payload": updated_payload},
        "compiled_count": len(valid_substeps),
        "message": f"Successfully compiled {len(valid_substeps)} substeps",
    }


@router.post("/{test_id}/steps/{step_id}/compile", response_model=Dict[str, Any])
async def compile_ai_nl_step(
    test_id: int,
    step_id: str,
    request: CompileStepRequest,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> Dict[str, Any]:
    """Compile an AI_NL step by executing it once and caching the substeps.

    This endpoint:
    1. Finds the AI_NL step in the test
    2. Executes it to generate substeps
    3. Caches the substeps in the step's payload
    4. Updates the mode from 'ai' to 'compiled'
    """
    from backend.app.features.ai.ai_execution_service import AIExecutionService

    # Get the test case
    logger.info(f"Compile endpoint called for test_id={test_id}, step_id={step_id}")
    logger.info(
        f"Request body: substeps count={len(request.substeps)}, has step_data={request.step_data is not None}"
    )

    test_case = test_crud.get_test_case_by_id(db, org.id, test_id)
    if not test_case:
        logger.warning(f"Test case not found: test_id={test_id}, org_id={org.id}")
        raise HTTPException(
            status_code=404,
            detail=f"Test case {test_id} not found for organization {org.id}",
        )

    # For draft steps (Studio mode), return a simplified response
    if request.step_data:
        # Working with a draft step that's not yet saved
        # Validate substeps format
        valid_substeps = []
        for substep in request.substeps:
            # Handle both formats:
            # 1. substeps with top-level verb field
            # 2. substeps with action in metadata field (from AI execution)
            verb = None
            args = {}
            reasoning = ""

            if isinstance(substep, dict):
                # Check for top-level verb field first
                if "verb" in substep:
                    verb = substep["verb"]
                    args = substep.get("args", {})
                    reasoning = substep.get("reasoning", "")
                # Otherwise check for metadata.action format (from AI execution)
                elif (
                    "metadata" in substep
                    and isinstance(substep["metadata"], dict)
                    and "action" in substep["metadata"]
                ):
                    verb = substep["metadata"]["action"]
                    # Extract args from metadata, excluding action and confidence
                    metadata = substep["metadata"].copy()
                    metadata.pop("action", None)
                    metadata.pop("confidence", None)
                    args = metadata
                    reasoning = substep.get("content", "")

                if verb:
                    substep_data = {
                        "verb": verb,
                        "args": args,
                        "reasoning": reasoning,
                    }

                    # Preserve cache if it exists
                    if "cache" in substep:
                        substep_data["cache"] = substep["cache"]

                    valid_substeps.append(substep_data)

        updated_payload = {
            **request.step_data.get("payload", {}),
            "mode": "compiled",
            "cachedSubsteps": valid_substeps,
            "cacheMetadata": {
                "compiledAt": datetime.utcnow().isoformat(),
                "compiledBy": user_data.user.email,
                "version": 1,
                "compiledCount": len(valid_substeps),
            },
        }

        return {
            "success": True,
            "compiledStep": {"type": "AI_NL", "payload": updated_payload},
            "compiled_count": len(request.substeps),
            "message": f"Successfully compiled {len(request.substeps)} substeps",
        }

    # Import here to avoid circular imports
    from backend.app.db.redis import get_step_drafts, update_step_draft

    # Try to get draft steps from Redis first (Studio draft mode)
    draft_steps = get_step_drafts(org.id, user_data.user.id, test_case.slug)

    if draft_steps:
        logger.info(
            f"Found {len(draft_steps)} draft steps in Redis for test {test_case.slug}"
        )

        # Find the AI_NL step in draft steps
        for i, step in enumerate(draft_steps):
            if step.get("payload", {}).get("id") == step_id:
                # Verify this is an AI_NL step
                if step.get("type") != "AI_NL":
                    raise HTTPException(
                        status_code=400, detail=f"Step {step_id} is not an AI_NL step"
                    )

                # Update the step with compiled substeps
                # Validate substeps format
                valid_substeps = []
                for substep in request.substeps:
                    if (
                        isinstance(substep, dict)
                        and "verb" in substep
                        and "args" in substep
                    ):
                        substep_data = {
                            "verb": substep["verb"],
                            "args": substep.get("args", {}),
                            "reasoning": substep.get("reasoning", ""),
                        }

                        # Preserve cache if it exists
                        if "cache" in substep:
                            substep_data["cache"] = substep["cache"]

                        valid_substeps.append(substep_data)

                step["payload"]["mode"] = "compiled"
                step["payload"]["cachedSubsteps"] = valid_substeps
                step["payload"]["cacheMetadata"] = {
                    "compiledAt": datetime.utcnow().isoformat(),
                    "compiledBy": user_data.user.email,
                    "version": 1,
                    "compiledCount": len(valid_substeps),
                }

                # Update the draft step in Redis
                update_step_draft(org.id, user_data.user.id, test_case.slug, i, step)

                return {
                    "success": True,
                    "compiledStep": step,
                    "compiled_count": len(valid_substeps),
                    "message": f"Successfully compiled {len(valid_substeps)} substeps in draft",
                }

        logger.warning(f"Step {step_id} not found in draft steps")

    # Only check for saved version if no draft steps exist
    latest_version = test_crud.get_latest_test_version(db, test_id)
    if not latest_version:
        logger.info(
            "No saved version and no draft steps found", category=LogCategory.TEST
        )
        raise HTTPException(
            status_code=400,
            detail="Test has no saved version and no draft steps found. Please provide step_data in the request or ensure steps are in draft.",
        )

    # Get all steps
    steps = test_crud.get_steps(db, latest_version.id)

    # Find the AI_NL step
    ai_step = None
    ai_step_index = None
    for i, step in enumerate(steps):
        if step.type == StepType.AI_NL and str(step.payload.get("id")) == step_id:
            ai_step = step
            ai_step_index = i
            break

    if not ai_step:
        raise HTTPException(
            status_code=404, detail=f"AI_NL step with id {step_id} not found"
        )

    # Check if already compiled
    if ai_step.payload.get("mode") == "compiled" and ai_step.payload.get(
        "cachedSubsteps"
    ):
        return {
            "message": "Step is already compiled",
            "cachedSubsteps": ai_step.payload["cachedSubsteps"],
            "cacheMetadata": ai_step.payload.get("cacheMetadata", {}),
        }

    try:
        # Initialize AI execution service
        AIExecutionService()

        # Prepare the execution request
        objective = ai_step.payload.get("objective", "")
        if not objective:
            raise HTTPException(status_code=400, detail="AI_NL step has no objective")

        # Execute the AI step to generate substeps
        # Note: This is a simplified version - in production you'd want to:
        # 1. Start a browser session
        # 2. Navigate to the test URL
        # 3. Execute any prerequisite steps
        # 4. Then execute this AI_NL step

        # For now, we'll return a mock compilation
        # In a real implementation, you would call the AI service

        # Use the substeps provided from the frontend
        cached_substeps = request.substeps

        # Update the step with cached substeps
        updated_payload = {
            **ai_step.payload,
            "mode": "compiled",
            "cachedSubsteps": cached_substeps,
            "cacheMetadata": {
                "compiledAt": datetime.utcnow().isoformat(),
                "compiledBy": user_data.user.email,
                "version": 1,
            },
        }

        # Save the updated step
        all_steps = []
        for i, step in enumerate(steps):
            if i == ai_step_index:
                # Update this step with compiled data
                all_steps.append(
                    {
                        "type": step.type.value,
                        "payload": updated_payload,
                        "order": step.order,
                    }
                )
            else:
                # Keep other steps as-is
                all_steps.append(
                    {
                        "type": step.type.value,
                        "payload": step.payload,
                        "order": step.order,
                    }
                )

        # Create a new test version with the updated steps
        version_data = TestVersionCreate(
            slug=test_case.slug,
            name=test_case.name,
            description=test_case.description,
            business_logic_description=test_case.business_logic_description,
            steps=all_steps,
            branch="main",
            yaml_blob=yaml.dump({"steps": all_steps}),
        )

        test_crud.create_test_version(
            db, test_id, org.id, user_data.user.id, version_data
        )

        return {
            "success": True,
            "compiledStep": {"type": "AI_NL", "payload": updated_payload},
            "compiled_count": len(cached_substeps),
            "message": f"Successfully compiled {len(cached_substeps)} substeps",
        }

    except Exception as e:
        logger.error(f"Failed to compile AI_NL step: {e}")
        raise HTTPException(
            status_code=500, detail=f"Failed to compile step: {str(e)}"
        ) from e

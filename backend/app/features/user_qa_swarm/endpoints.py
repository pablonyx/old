"""API endpoints for Swarm execution."""

from typing import Dict, List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from backend.app.dependencies import get_current_user, get_db
from backend.app.features.swarm.schemas import SwarmJobRead
from backend.app.features.user_qa_swarm.models import PersonaType
from backend.app.features.user_qa_swarm.schemas import (
    FlowRunRead,
    FlowSuccessMatrix,
    SwarmExecutionRequest,
)
from backend.app.features.user_qa_swarm.service import swarm_execution_service
from backend.app.features.users.schemas import SessionResponse

router = APIRouter(prefix="/user-qa/swarm", tags=["User QA Swarm Execution"])


@router.post("/execute", response_model=SwarmJobRead)
async def start_swarm_execution(
    request: SwarmExecutionRequest,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> SwarmJobRead:
    """Start a new swarm execution with multiple flows and personas."""
    if not current_user.organization_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="User must belong to an organization",
        )

    try:
        swarm_job = await swarm_execution_service.start_swarm_execution(
            db=db,
            organization_id=current_user.organization_id,
            request=request,
        )
        return SwarmJobRead.model_validate(swarm_job)
    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(e),
        ) from e
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to start swarm execution: {str(e)}",
        ) from e


@router.get("/runs", response_model=List[FlowRunRead])
async def list_flow_runs(
    swarm_job_id: Optional[UUID] = Query(None),
    flow_id: Optional[UUID] = Query(None),
    persona: Optional[PersonaType] = Query(None),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> List[FlowRunRead]:
    """List flow runs with optional filters."""
    flow_runs = await swarm_execution_service.get_flow_runs(
        db=db,
        swarm_job_id=swarm_job_id,
        flow_id=flow_id,
        persona=persona,
        limit=limit,
        offset=offset,
    )

    return [FlowRunRead.model_validate(run) for run in flow_runs]


@router.get("/matrix/{swarm_job_id}", response_model=FlowSuccessMatrix)
async def get_flow_success_matrix(
    swarm_job_id: UUID,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> FlowSuccessMatrix:
    """Get success matrix showing results per flow and persona."""
    # TODO: Verify user has access to this swarm job

    matrix = await swarm_execution_service.get_flow_success_matrix(
        db=db,
        swarm_job_id=swarm_job_id,
    )

    return matrix


@router.get("/personas", response_model=List[Dict[str, str]])
async def list_personas() -> List[Dict[str, str]]:
    """List available personas with descriptions."""
    return [
        {
            "value": persona.value,
            "name": persona.name.replace("_", " ").title(),
            "description": {
                PersonaType.SPEED_DEMON: "Clicks fast, impatient, prone to rage clicking",
                PersonaType.MOBILE_THUMB: "Fat-finger clicks, slow typing, accidental touches",
                PersonaType.CAREFUL_READER: "Reads everything, hovers on tooltips, methodical",
                PersonaType.CHAOS_USER: "Random actions, back button spam, edge cases",
            }[persona],
        }
        for persona in PersonaType
    ]

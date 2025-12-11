"""API endpoints for User Flow synthesis."""

from typing import Any, Dict, List, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from backend.app.dependencies import get_current_user, get_db
from backend.app.features.user_qa_synth.schemas import (
    FlowSynthesisRequest,
    UserFlowRead,
    UserFlowUpdate,
)
from backend.app.features.user_qa_synth.service import flow_synth_service
from backend.app.features.users.schemas import SessionResponse

router = APIRouter(prefix="/user-qa/flows", tags=["User QA Flow Synthesis"])


@router.post("/from-scout/{scout_run_id}")
async def synthesize_flows_from_scout(
    scout_run_id: UUID,
    max_flows: int = Query(default=20, ge=1, le=50),
    min_confidence: float = Query(default=0.7, ge=0.0, le=1.0),
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> Dict[str, Any]:
    """Synthesize user flows from a completed scout run using TestGeneratorAgent."""
    if not current_user.organization_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="User must belong to an organization",
        )

    request = FlowSynthesisRequest(
        scout_run_id=scout_run_id,
        max_flows=max_flows,
        min_confidence=min_confidence,
    )

    try:
        flows = await flow_synth_service.synthesize_flows_from_scout(
            db=db, request=request
        )

        # If flows already exist, return them
        if flows:
            return {
                "status": "completed",
                "flow_count": len(flows),
                "flows": [UserFlowRead.model_validate(flow) for flow in flows],
            }

        # Otherwise, flow generation was triggered
        return {
            "status": "in_progress",
            "message": "Flow generation started. Please check back in a few moments.",
            "flow_count": 0,
            "flows": [],
        }

    except ValueError as e:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=str(e),
        ) from e
    except Exception as e:
        import traceback

        traceback.print_exc()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to synthesize flows: {str(e)}",
        ) from e


@router.get("/{flow_id}", response_model=UserFlowRead)
async def get_user_flow(
    flow_id: UUID,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> UserFlowRead:
    """Get details of a specific user flow."""
    flow = await flow_synth_service.get_user_flow(
        db=db,
        flow_id=flow_id,
        organization_id=current_user.organization_id,
    )

    if not flow:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User flow not found",
        )

    return UserFlowRead.model_validate(flow)


@router.get("", response_model=List[UserFlowRead])
async def list_user_flows(
    scout_run_id: Optional[UUID] = Query(None),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> List[UserFlowRead]:
    """List user flows, optionally filtered by scout run."""
    flows = await flow_synth_service.list_user_flows(
        db=db,
        scout_run_id=scout_run_id,
        organization_id=current_user.organization_id,
        limit=limit,
        offset=offset,
    )

    return [UserFlowRead.model_validate(flow) for flow in flows]


@router.patch("/{flow_id}", response_model=UserFlowRead)
async def update_user_flow(
    flow_id: UUID,
    data: UserFlowUpdate,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> UserFlowRead:
    """Update a user flow (edit title, description, or steps)."""
    # First check if flow exists and user has access
    flow = await flow_synth_service.get_user_flow(
        db=db,
        flow_id=flow_id,
        organization_id=current_user.organization_id,
    )

    if not flow:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User flow not found",
        )

    # Update the flow
    updated_flow = await flow_synth_service.update_user_flow(
        db=db,
        flow_id=flow_id,
        data=data,
    )

    if not updated_flow:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to update flow",
        )

    return UserFlowRead.model_validate(updated_flow)


@router.delete("/{flow_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_user_flow(
    flow_id: UUID,
    db: Session = Depends(get_db),
    current_user: SessionResponse = Depends(get_current_user),
) -> None:
    """Delete a user flow."""
    # First check if flow exists and user has access
    flow = await flow_synth_service.get_user_flow(
        db=db,
        flow_id=flow_id,
        organization_id=current_user.organization_id,
    )

    if not flow:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User flow not found",
        )

    # Delete the flow
    deleted = await flow_synth_service.delete_user_flow(db=db, flow_id=flow_id)

    if not deleted:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to delete flow",
        )

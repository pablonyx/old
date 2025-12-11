"""Artifacts endpoints."""

from typing import Dict

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from backend.app.db.session import get_db
from backend.app.dependencies import get_current_org, get_current_user
from backend.app.features.artifacts.schemas import ArtifactUrlResponse
from backend.app.features.artifacts.service import (
    get_artifact_with_url,
    verify_artifact_access,
)
from backend.app.features.organizations.schemas import OrganizationRead
from backend.app.features.users.schemas import SessionResponse

router = APIRouter(prefix="/artifacts", tags=["artifacts"])


@router.get("/{artifact_id}", response_model=ArtifactUrlResponse)
def get_artifact_url(
    artifact_id: int,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
    expiry: int = 3600,
) -> Dict[str, str]:
    """
    Get a signed URL for accessing an artifact.

    Args:
        artifact_id: The ID of the artifact
        db: Database session
        user_data: Current user information
        org: Current organization
        expiry: URL expiration time in seconds (default: 1 hour)

    Returns:
        Dictionary with the URL
    """
    # Check if the artifact belongs to the organization
    if not verify_artifact_access(db, artifact_id, org.id):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Artifact with ID {artifact_id} not found or not accessible",
        )

    # Get the artifact with URL
    result = get_artifact_with_url(db, artifact_id, expiry)

    if not result:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to generate URL for artifact",
        )

    return {"url": result["url"]}

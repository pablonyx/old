from typing import Any, Dict, List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from backend.app.core.category_logger import get_logger
from backend.app.db.session import get_db

logger = get_logger(__name__)
from backend.app.dependencies import check_org_permission, get_current_user
from backend.app.features.invites import crud as invite_crud
from backend.app.features.invites.schemas import InviteAccept, InviteCreate, InviteRead
from backend.app.features.organizations import crud as org_crud
from backend.app.features.users import crud as user_crud
from backend.app.features.users.models import Role
from backend.app.features.users.schemas import SessionResponse
from backend.app.services.email import send_invite_email

router = APIRouter(tags=["invites"])


@router.post(
    "/orgs/{org_id}/invites",
    response_model=InviteRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_invite(
    org_id: int,
    invite_data: InviteCreate,
    db: Session = Depends(get_db),
    _: bool = Depends(check_org_permission(Role.admin)),  # Admin+ can invite
) -> InviteRead:
    """Create an invitation to join an organization"""

    # Set organization ID from path parameter
    invite_with_org = InviteCreate(
        email=invite_data.email, role=invite_data.role, organization_id=org_id
    )
    logger.debug("Creating invite", email=invite_data.email, org_id=org_id)

    # Check if user with this email already exists in the organization
    existing_user = user_crud.get_user_by_email(db, invite_data.email)
    if existing_user:
        # If user already exists, check if they're already a member
        if org_crud.check_user_in_org(db, int(existing_user.id), org_id):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="User is already a member of this organization",
            )

    # Create the invite
    invite = invite_crud.create_invite(db, invite_with_org)

    # Get organization details for the email
    organization = org_crud.get_organization(db, org_id)

    # Send invitation email
    if organization is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Organization not found"
        )
    await send_invite_email(invite, organization)

    return invite


@router.get("/orgs/{org_id}/invites", response_model=List[InviteRead])
async def list_organization_invites(
    org_id: int,
    db: Session = Depends(get_db),
    _: bool = Depends(check_org_permission(Role.admin)),  # Admin+ can view invites
) -> List[InviteRead]:
    """List all pending invites for an organization"""
    invites = invite_crud.get_organization_invites(db, org_id)
    return [InviteRead.from_orm(invite) for invite in invites]


@router.delete(
    "/orgs/{org_id}/invites/{invite_id}", status_code=status.HTTP_204_NO_CONTENT
)
async def cancel_invite(
    org_id: int,
    invite_id: int,
    db: Session = Depends(get_db),
    _: bool = Depends(check_org_permission(Role.admin)),  # Admin+ can cancel invites
) -> None:
    """Cancel a pending invitation"""
    # Verify the invite exists and belongs to this organization
    invite = invite_crud.get_invite(db, invite_id)
    if not invite or invite.organization_id != org_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Invite not found"
        )

    # Check if it's already accepted
    if invite.accepted_at:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invite has already been accepted",
        )

    # Delete the invite
    result = invite_crud.delete_invite(db, invite_id)
    if not result:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Invite not found"
        )

    return None


@router.post("/invites/accept", status_code=status.HTTP_200_OK)
async def accept_invitation(
    invite_data: InviteAccept,
    user_data: SessionResponse = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    """Accept an invitation to join an organization"""
    user = user_data.user

    # Get the invite
    invite = invite_crud.get_invite_by_token(db, invite_data.token)
    if not invite:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Invalid invitation token"
        )

    # Check if invite is already accepted
    if invite.accepted_at:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invitation has already been accepted",
        )

    # Check if the invite was for this user's email
    if invite.email.lower() != user.email.lower():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="This invitation was not sent to your email address",
        )

    # Accept the invite
    membership = invite_crud.accept_invite(db, invite_data.token, user.id)
    if not membership:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Failed to accept invitation",
        )

    return {"message": "Successfully joined organization"}


@router.get("/invites/mine", response_model=List[InviteRead])
async def get_my_invitations(
    user_data: SessionResponse = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[InviteRead]:
    """Get all pending invitations for the current user"""
    user = user_data.user
    invites = invite_crud.get_user_invites(db, user.email)
    return [InviteRead.from_orm(invite) for invite in invites]

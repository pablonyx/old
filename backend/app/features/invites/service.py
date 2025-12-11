"""
Service layer for invites feature.
Contains business logic and orchestrates crud operations.
"""
from typing import List, Optional

from sqlalchemy.orm import Session

from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.features.invites import crud
from backend.app.features.invites.models import Invite
from backend.app.features.invites.schemas import InviteCreate
from backend.app.features.organizations.models import Membership

logger = get_logger(__name__)


def create_invitation(org_id: int, invite_data: InviteCreate, db: Session) -> Invite:
    """Create a new invitation to join an organization."""
    logger.info(
        f"Creating invitation for {invite_data.email} to join organization id={org_id}",
        category=LogCategory.API,
    )

    # Set the organization ID
    invite_with_org = InviteCreate(
        email=invite_data.email, role=invite_data.role, organization_id=org_id
    )

    try:
        return crud.create_invite(db, invite_with_org)
    except Exception as e:
        logger.warning(
            f"Failed to create invitation: {str(e)}", category=LogCategory.API
        )
        raise


def list_organization_invites(org_id: int, db: Session) -> List[Invite]:
    """Get all pending invitations for an organization."""
    logger.info(
        f"Listing invitations for organization id={org_id}", category=LogCategory.API
    )
    invites: List[Invite] = crud.get_organization_invites(db, org_id)
    return invites


def get_invitation(invite_id: int, org_id: int, db: Session) -> Optional[Invite]:
    """Get an invitation by ID, verifying it belongs to the organization."""
    invite = crud.get_invite(db, invite_id)
    if not invite or invite.organization_id != org_id:
        return None
    return invite


def cancel_invitation(invite_id: int, org_id: int, db: Session) -> bool:
    """Cancel (delete) a pending invitation."""
    logger.info(
        f"Canceling invitation id={invite_id} for organization id={org_id}",
        category=LogCategory.API,
    )

    # Verify the invite exists and belongs to this organization
    invite = get_invitation(invite_id, org_id, db)
    if not invite:
        logger.warning(
            f"Invitation id={invite_id} not found for organization id={org_id}",
            category=LogCategory.API,
        )
        return False

    # Check if it's already accepted
    if invite.accepted_at:
        logger.warning(
            f"Invitation id={invite_id} already accepted, cannot cancel",
            category=LogCategory.API,
        )
        return False

    try:
        result: bool = crud.delete_invite(db, invite_id)
        return result
    except Exception as e:
        logger.warning(
            f"Failed to cancel invitation: {str(e)}", category=LogCategory.API
        )
        return False


def accept_invitation(token: str, user_id: int, db: Session) -> Optional[Membership]:
    """Accept an invitation and create a membership."""
    logger.info(
        f"Accepting invitation with token={token} for user_id={user_id}",
        category=LogCategory.API,
    )
    try:
        return crud.accept_invite(db, token, user_id)
    except Exception as e:
        logger.warning(
            f"Failed to accept invitation: {str(e)}", category=LogCategory.API
        )
        return None


def get_user_invites(email: str, db: Session) -> List[Invite]:
    """Get all pending invitations for a user by email."""
    logger.info(f"Getting invitations for user email={email}", category=LogCategory.API)
    invites: List[Invite] = crud.get_user_invites(db, email)
    return invites


def get_invite_by_token(token: str, db: Session) -> Optional[Invite]:
    """Get an invitation by its token."""
    return crud.get_invite_by_token(db, token)

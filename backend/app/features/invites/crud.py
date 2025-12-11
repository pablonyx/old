from datetime import datetime
from typing import List, Optional

from sqlalchemy import select
from sqlalchemy.orm import Session

from backend.app.features.invites.models import Invite
from backend.app.features.invites.schemas import InviteCreate
from backend.app.features.organizations.models import Membership


def create_invite(db: Session, invite: InviteCreate) -> Invite:
    """Create a new invite"""
    db_invite = Invite(
        email=invite.email,
        role=invite.role,
        organization_id=invite.organization_id,
    )
    db.add(db_invite)
    db.commit()
    db.refresh(db_invite)
    return db_invite


def get_invite(db: Session, invite_id: int) -> Optional[Invite]:
    """Get invite by ID"""
    return db.query(Invite).filter(Invite.id == invite_id).first()


def get_invite_by_token(db: Session, token: str) -> Optional[Invite]:
    """Get invite by token"""
    return db.query(Invite).filter(Invite.token == token).first()


def get_organization_invites(db: Session, org_id: int) -> List[Invite]:
    """Get all invites for an organization"""
    invites: List[Invite] = (
        db.query(Invite)
        .filter(
            Invite.organization_id == org_id,
            Invite.accepted_at.is_(None),
            Invite.expires_at > datetime.utcnow(),
        )
        .all()
    )
    return invites


def get_user_invites(db: Session, email: str) -> List[Invite]:
    """Get all invites for a user by email"""
    invites: List[Invite] = (
        db.query(Invite)
        .filter(
            Invite.email == email,
            Invite.accepted_at.is_(None),
            Invite.expires_at > datetime.utcnow(),
        )
        .all()
    )
    return invites


def accept_invite(db: Session, token: str, user_id: int) -> Optional[Membership]:
    """Accept an invitation and create membership"""
    db_invite = get_invite_by_token(db, token)

    if not db_invite:
        return None

    # Mark invite as accepted
    db_invite.accepted_at = datetime.utcnow()

    # Create membership
    db_membership = Membership(
        user_id=user_id, organization_id=db_invite.organization_id, role=db_invite.role
    )

    db.add(db_membership)
    db.commit()
    db.refresh(db_membership)

    return db_membership


def delete_invite(db: Session, invite_id: int) -> bool:
    """Delete an invite"""
    db_invite = get_invite(db, invite_id)
    if not db_invite:
        return False

    db.delete(db_invite)
    db.commit()
    return True


def get_pending_invite_by_email(db: Session, email: str) -> Optional[Invite]:
    """Return the first un-expired, un-accepted invite for this email (if any)."""
    stmt = (
        select(Invite)
        .where(
            Invite.email == email.lower(),
            Invite.accepted_at.is_(None),
            Invite.expires_at > datetime.utcnow(),
        )
        .limit(1)
    )
    return db.scalar(stmt)

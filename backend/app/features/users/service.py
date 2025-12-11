"""
Service layer for the users feature.
Contains business logic and orchestrates crud operations.
"""
from datetime import datetime
from typing import List, Optional

from sqlalchemy.orm import Session

from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.features.invites.crud import get_pending_invite_by_email
from backend.app.features.organizations import crud as org_crud
from backend.app.features.organizations.models import Organization
from backend.app.features.users import crud
from backend.app.features.users.models import User
from backend.app.features.users.schemas import UserCreate, UserUpdate

logger = get_logger(__name__)


def get_user_profile(user_id: int, db: Session) -> Optional[User]:
    """Get a user's profile by ID."""
    logger.info(
        f"Retrieving user profile for user_id={user_id}", category=LogCategory.API
    )
    return crud.get_user(db, user_id)


def get_user_by_email(email: str, db: Session) -> Optional[User]:
    """Get a user by email address."""
    logger.info(f"Looking up user by email: {email}", category=LogCategory.API)
    return crud.get_user_by_email(db, email)


def get_user_by_workos_id(workos_id: str, db: Session) -> Optional[User]:
    """Get a user by their WorkOS ID."""
    logger.info(f"Looking up user by WorkOS ID: {workos_id}", category=LogCategory.API)
    return crud.get_user_by_workos_id(db, workos_id)


def create_user(user_data: UserCreate, db: Session) -> User:
    """Create a new user."""
    logger.info(
        f"Creating new user with email: {user_data.email}", category=LogCategory.API
    )
    return crud.create_user(db, user_data)


def update_user_profile(
    user_id: int, user_update: UserUpdate, db: Session
) -> Optional[User]:
    """Update a user's profile."""
    logger.info(f"Updating profile for user_id={user_id}", category=LogCategory.API)
    return crud.update_user(db, user_id, user_update)


def create_user_with_organization(
    user_data: UserCreate, org_name: Optional[str], db: Session
) -> User:
    """Create a new user with their own organization."""
    logger.info(
        f"Creating new user with email: {user_data.email} and organization: {org_name or 'auto-generated'}",
        category=LogCategory.API,
    )
    try:
        user = crud.create_user_with_organization(db, user_data, org_name)
        return user
    except Exception as e:
        logger.warning(
            f"Failed to create user with organization: {str(e)}",
            category=LogCategory.API,
        )
        raise


def get_user_organizations(user_id: int, db: Session) -> List[Organization]:
    """Get all organizations a user belongs to."""
    logger.info(
        f"Retrieving organizations for user_id={user_id}", category=LogCategory.API
    )
    organizations: List[Organization] = crud.get_user_organizations(db, user_id)
    return organizations


def create_user_from_invite(user_data: UserCreate, db: Session) -> Optional[User]:
    """
    If there is a pending invite for the given email, create the user and
    attach him/her to the invited organisation. Returns the created user
    or None when no invite exists.
    """
    invite = get_pending_invite_by_email(db, user_data.email)
    if not invite:
        return None

    # 1. create the user WITHOUT making a fresh organisation
    user = crud.create_user(db, user_data)

    # 2. attach him/her to the org with the role from the invite
    org_crud.add_user_to_organization(db, invite.organization_id, user.id, invite.role)

    # 3. mark invite as accepted
    invite.accepted_at = datetime.utcnow()
    db.commit()

    # 4. update default_org_id so dashboards open in the correct org
    user.default_org_id = invite.organization_id
    db.commit()
    db.refresh(user)
    return user

import random
import string
from datetime import datetime
from typing import Any, List, Optional, cast

from sqlalchemy.orm import Session, joinedload

from backend.app.features.organizations.models import Membership, Organization
from backend.app.features.organizations.schemas import (
    MembershipCreate,
    MembershipUpdate,
    OrganizationCreate,
    OrganizationUpdate,
)
from backend.app.features.users.models import Role


def get_organization(db: Session, org_id: int) -> Optional[Organization]:
    return db.query(Organization).filter(Organization.id == org_id).first()


def get_organization_by_slug(db: Session, slug: str) -> Optional[Organization]:
    return db.query(Organization).filter(Organization.slug == slug).first()


def get_organizations(
    db: Session, skip: int = 0, limit: int = 100
) -> List[Organization]:
    organizations = db.query(Organization).offset(skip).limit(limit).all()
    return cast(List[Organization], organizations)


def create_organization(
    db: Session, org: OrganizationCreate, owner_id: int
) -> Organization:
    # Generate slug if not provided
    slug = org.slug
    if not slug:
        slug = org.name.lower().replace(" ", "-")
        # Add a random suffix for uniqueness
        random_suffix = "".join(
            random.choices(string.ascii_lowercase + string.digits, k=6)
        )
        slug = f"{slug}-{random_suffix}"

    # Handle preferences with defaults
    preferences = {"raw_code": False}  # Default preferences
    if org.preferences:
        preferences.update(org.preferences.dict())

    # Create organization
    db_org = Organization(
        name=org.name, slug=slug, logo_url=org.logo_url, preferences=preferences
    )
    db.add(db_org)
    db.flush()

    # Create membership for owner
    db_membership = Membership(
        user_id=owner_id, organization_id=db_org.id, role=Role.owner
    )
    db.add(db_membership)

    db.commit()
    db.refresh(db_org)

    return db_org


def update_organization(
    db: Session, org_id: int, org_update: OrganizationUpdate
) -> Optional[Organization]:
    db_org = get_organization(db, org_id)
    if not db_org:
        return None

    update_data = org_update.dict(exclude_unset=True)

    # Handle preferences specially
    if "preferences" in update_data and update_data["preferences"] is not None:
        # Merge with existing preferences to preserve other settings
        current_preferences = db_org.preferences or {"raw_code": False}
        new_preferences = (
            update_data["preferences"].dict()
            if hasattr(update_data["preferences"], "dict")
            else update_data["preferences"]
        )
        # Create a NEW dictionary instead of modifying in place
        merged_preferences = {**current_preferences, **new_preferences}
        update_data["preferences"] = merged_preferences

    for key, value in update_data.items():
        setattr(db_org, key, value)

    # If preferences were updated, flag it as modified
    if "preferences" in update_data:
        from sqlalchemy.orm.attributes import flag_modified

        flag_modified(db_org, "preferences")

    db.commit()
    db.refresh(db_org)
    return db_org


def delete_organization(db: Session, org_id: int) -> bool:
    db_org = get_organization(db, org_id)
    if not db_org:
        return False

    # Delete the organization - memberships will cascade due to FK constraint
    db.delete(db_org)
    db.commit()
    return True


def get_organization_with_members(db: Session, org_id: int) -> Optional[Organization]:
    """Get organization with its members loaded"""
    return (
        db.query(Organization)
        .filter(Organization.id == org_id)
        .options(joinedload(Organization.users).joinedload(Membership.user))
        .first()
    )


def get_membership(db: Session, user_id: int, org_id: int) -> Optional[Membership]:
    """Get a user's membership in an organization."""
    return (
        db.query(Membership)
        .filter(Membership.user_id == user_id, Membership.organization_id == org_id)
        .first()
    )


def create_membership(db: Session, membership: MembershipCreate) -> Membership:
    """Create a new membership"""
    db_membership = Membership(
        user_id=membership.user_id,
        organization_id=membership.organization_id,
        role=membership.role,
    )
    db.add(db_membership)
    db.commit()
    db.refresh(db_membership)
    return db_membership


def update_membership(
    db: Session, user_id: int, org_id: int, membership_update: MembershipUpdate
) -> Optional[Membership]:
    """Update an existing membership"""
    db_membership = get_membership(db, user_id, org_id)
    if not db_membership:
        return None

    update_data = membership_update.dict(exclude_unset=True)

    for key, value in update_data.items():
        setattr(db_membership, key, value)

    db.commit()
    db.refresh(db_membership)
    return db_membership


def delete_membership(db: Session, user_id: int, org_id: int) -> bool:
    """Remove a user from an organization"""
    db_membership = get_membership(db, user_id, org_id)
    if not db_membership:
        return False

    db.delete(db_membership)
    db.commit()
    return True


def get_organization_members(db: Session, org_id: int) -> List[Membership]:
    """Get all active members of an organization with complete user details."""
    members = (
        db.query(Membership)
        .filter(Membership.organization_id == org_id)
        .options(joinedload(Membership.user))
        .all()
    )
    return cast(List[Membership], members)


def get_organization_members_and_invites(
    db: Session, org_id: int
) -> tuple[List[Membership], List[Any]]:
    """Get both active members and pending invites for an organization."""
    # Import here to avoid circular imports
    from backend.app.features.invites.models import Invite

    # Get active members with user details
    members = (
        db.query(Membership)
        .filter(Membership.organization_id == org_id)
        .options(joinedload(Membership.user))
        .all()
    )

    # Get pending invites
    invites = (
        db.query(Invite)
        .filter(
            Invite.organization_id == org_id,
            Invite.accepted_at.is_(None),
            Invite.expires_at > datetime.utcnow(),
        )
        .all()
    )

    return cast(List[Membership], members), invites


def update_member_role(
    db: Session, user_id: int, org_id: int, role: Role
) -> Optional[Membership]:
    """Update a member's role in an organization."""
    membership = get_membership(db, user_id, org_id)
    if not membership:
        return None

    # Use setattr to handle Column type properly
    membership.role = role
    db.commit()
    db.refresh(membership)
    return membership


def remove_organization_member(db: Session, user_id: int, org_id: int) -> bool:
    """Remove a member from an organization."""
    membership = get_membership(db, user_id, org_id)
    if not membership:
        return False

    db.delete(membership)
    db.commit()
    return True


def transfer_ownership(
    db: Session, current_owner_id: int, new_owner_id: int, org_id: int
) -> bool:
    """Transfer ownership of an organization."""
    # Get current owner's membership
    current_owner_membership = get_membership(db, current_owner_id, org_id)
    if not current_owner_membership or current_owner_membership.role != Role.owner:
        return False

    # Get new owner's membership
    new_owner_membership = get_membership(db, new_owner_id, org_id)
    if not new_owner_membership:
        return False

    # Begin transaction
    try:
        # Demote current owner to admin - use setattr to handle Column types
        current_owner_membership.role = Role.admin

        # Promote new owner - use setattr to handle Column types
        new_owner_membership.role = Role.owner

        db.commit()
        return True
    except Exception:
        db.rollback()
        return False


def check_user_in_org(
    db: Session, user_id: int, org_id: int, role: Optional[Role] = None
) -> bool:
    """Check if user is a member of the organization with optional role check"""
    query = db.query(Membership).filter(
        Membership.user_id == user_id, Membership.organization_id == org_id
    )

    if role:
        query = query.filter(Membership.role == role)

    return query.first() is not None


def check_user_is_admin_or_owner(db: Session, user_id: int, org_id: int) -> bool:
    """Check if user is an admin or owner of the organization"""
    membership = (
        db.query(Membership)
        .filter(
            Membership.user_id == user_id,
            Membership.organization_id == org_id,
            Membership.role.in_([Role.admin, Role.owner]),
        )
        .first()
    )

    return membership is not None


def add_user_to_organization(
    db: Session, org_id: int, user_id: int, role: Role
) -> Membership:
    """Add a user to an organization with the specified role."""
    membership = Membership(user_id=user_id, organization_id=org_id, role=role)
    db.add(membership)
    db.commit()
    db.refresh(membership)
    return membership

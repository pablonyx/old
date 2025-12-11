import random
import string
from typing import List, Optional

from sqlalchemy.orm import Session

from backend.app.features.organizations.models import Membership, Organization
from backend.app.features.users.models import Role, User
from backend.app.features.users.schemas import UserCreate, UserUpdate


def get_user(db: Session, user_id: int) -> Optional[User]:
    return db.query(User).filter(User.id == user_id).first()


def get_user_by_email(db: Session, email: str) -> Optional[User]:
    return db.query(User).filter(User.email == email).first()


def get_user_by_workos_id(db: Session, workos_id: str) -> Optional[User]:
    return db.query(User).filter(User.workos_id == workos_id).first()


def get_user_by_id(db: Session, user_id: int) -> Optional[User]:
    return db.query(User).filter(User.id == user_id).first()


def get_first_user(db: Session) -> Optional[User]:
    return db.query(User).order_by(User.id).first()


def create_user(db: Session, user: UserCreate) -> User:
    db_user = User(
        email=user.email,
        first_name=user.first_name,
        last_name=user.last_name,
        profile_picture_url=user.profile_picture_url,
        workos_id=user.workos_id,
    )
    db.add(db_user)
    db.commit()
    db.refresh(db_user)
    return db_user


def update_user(db: Session, user_id: int, user_update: UserUpdate) -> Optional[User]:
    db_user = get_user(db, user_id)
    if not db_user:
        return None

    update_data = user_update.dict(exclude_unset=True)

    for key, value in update_data.items():
        setattr(db_user, key, value)

    db.commit()
    db.refresh(db_user)
    return db_user


def create_user_with_organization(
    db: Session, user: UserCreate, org_name: Optional[str] = None
) -> User:
    """Create a user and a personal organization for them"""

    # Create the user first
    db_user = User(
        email=user.email,
        first_name=user.first_name,
        last_name=user.last_name,
        profile_picture_url=user.profile_picture_url,
        workos_id=user.workos_id,
    )
    db.add(db_user)
    db.flush()  # Get the user ID without committing

    # Generate org name if not provided
    if not org_name:
        # Try to use email domain or first name
        if "@" in user.email:
            domain = user.email.split("@")[1].split(".")[0].title()
            org_name = f"{domain} Organization"
        elif user.first_name:
            org_name = f"{user.first_name}'s Workspace"
        else:
            org_name = "My Organization"

    # Generate a slug from the org name
    slug = org_name.lower().replace(" ", "-")

    # Generate a random string for uniqueness
    random_suffix = "".join(random.choices(string.ascii_lowercase + string.digits, k=6))
    slug = f"{slug}-{random_suffix}"

    # Create the organization
    db_org = Organization(name=org_name, slug=slug, preferences={"raw_code": True})
    db.add(db_org)
    db.flush()  # Get the org ID without committing

    # Set the user's default org
    db_user.default_org_id = db_org.id

    # Create the membership as owner
    db_membership = Membership(
        user_id=db_user.id, organization_id=db_org.id, role=Role.owner
    )
    db.add(db_membership)

    # Commit all changes
    db.commit()
    db.refresh(db_user)

    return db_user


def get_user_organizations(db: Session, user_id: int) -> List[Organization]:
    """Get all organizations a user belongs to"""

    # Query the Organization objects through Membership
    orgs: List[Organization] = (
        db.query(Organization)
        .join(Membership, Membership.organization_id == Organization.id)
        .filter(Membership.user_id == user_id)
        .all()
    )

    return orgs


def switch_organization(db: Session, user_id: int, org_id: int) -> Optional[User]:
    """Switch the current organization"""
    db_user = get_user(db, user_id)
    if not db_user:
        return None

    # Check if user is a member of the organization
    membership = (
        db.query(Membership)
        .filter(Membership.user_id == user_id, Membership.organization_id == org_id)
        .first()
    )

    if not membership:
        return None

    # Update the default organization
    db_user.default_org_id = org_id
    db.commit()
    db.refresh(db_user)
    return db_user

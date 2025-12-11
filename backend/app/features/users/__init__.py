"""Users feature module."""

from backend.app.features.users.crud import (
    create_user,
    get_user,
    get_user_by_email,
    get_user_by_workos_id,
    update_user,
)
from backend.app.features.users.models import Role, User
from backend.app.features.users.schemas import UserBase, UserCreate, UserUpdate
from backend.app.features.users.service import (
    create_user_with_organization,
    update_user_profile,
)

__all__ = [
    "Role",
    "User",
    "UserBase",
    "UserCreate",
    "UserUpdate",
    "create_user",
    "get_user",
    "get_user_by_email",
    "get_user_by_workos_id",
    "update_user",
    "create_user_with_organization",
    "update_user_profile",
]

from datetime import datetime
from enum import Enum
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, EmailStr


class Role(str, Enum):
    owner = "owner"
    admin = "admin"
    member = "member"


class UserBase(BaseModel):
    email: EmailStr
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    profile_picture_url: Optional[str] = None


class UserCreate(UserBase):
    workos_id: str


class UserUpdate(BaseModel):
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    profile_picture_url: Optional[str] = None
    default_org_id: Optional[int] = None


class User(UserBase):
    id: int
    workos_id: str
    default_org_id: Optional[int] = None
    created_at: datetime

    class Config:
        from_attributes = True


class UserPublic(BaseModel):
    """Public user information shown to other users"""

    id: int
    email: EmailStr
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    profile_picture_url: Optional[str] = None

    class Config:
        from_attributes = True


# Session-related schemas
class SessionUser(BaseModel):
    """User information in session context"""

    id: int
    email: EmailStr
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    profile_picture_url: Optional[str] = None
    default_org_id: Optional[int] = None
    role: Optional[str] = None

    class Config:
        from_attributes = True


class SessionOrganization(BaseModel):
    """Organization information in session context"""

    id: int
    name: str
    slug: Optional[str] = None
    logo_url: Optional[str] = None
    preferences: Optional[Dict[str, Any]] = None
    created_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class SessionMembership(BaseModel):
    """Membership information in session context"""

    id: Optional[int] = None
    user_id: int
    organization_id: int
    organization_name: str
    organization_logo_url: Optional[str] = None
    role: str
    created_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class SessionResponse(BaseModel):
    """Complete session response"""

    user: SessionUser
    current_org: Optional[SessionOrganization] = None
    memberships: List[SessionMembership] = []
    user_id: Optional[str] = None  # WorkOS ID for backward compatibility
    organization_id: Optional[int] = None  # Current org ID for backward compatibility

    class Config:
        schema_extra = {
            "example": {
                "user": {
                    "id": 1,
                    "email": "user@example.com",
                    "first_name": "John",
                    "last_name": "Doe",
                    "profile_picture_url": "https://example.com/avatar.jpg",
                    "default_org_id": 1,
                },
                "current_org": {
                    "id": 1,
                    "name": "Example Org",
                    "slug": "example-org",
                    "logo_url": "https://example.com/logo.png",
                },
                "memberships": [
                    {
                        "user_id": 1,
                        "organization_id": 1,
                        "organization_name": "Example Org",
                        "role": "owner",
                    }
                ],
            }
        }

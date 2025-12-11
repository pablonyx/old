from datetime import datetime
from typing import Dict, List, Optional

from pydantic import BaseModel, Field, validator

from backend.app.features.users.schemas import Role


class OrganizationPreferences(BaseModel):
    """Organization preferences schema"""

    raw_code: bool = Field(
        default=False, description="Access by default the raw actions"
    )

    class Config:
        schema_extra = {"example": {"raw_code": False}}


class OrganizationBase(BaseModel):
    name: str
    slug: Optional[str] = None
    logo_url: Optional[str] = None


class OrganizationCreate(OrganizationBase):
    preferences: Optional[OrganizationPreferences] = None


class OrganizationUpdate(BaseModel):
    name: Optional[str] = None
    slug: Optional[str] = None
    logo_url: Optional[str] = None
    preferences: Optional[OrganizationPreferences] = None


class OrganizationPreferencesUpdate(BaseModel):
    """Separate schema for updating only preferences"""

    preferences: OrganizationPreferences


# Enhanced user info for member details
class MemberUserDetails(BaseModel):
    """Complete user details for organization members"""

    id: int
    email: str
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    profile_picture_url: Optional[str] = None

    @property
    def display_name(self) -> str:
        """Get a display name for the user"""
        if self.first_name and self.last_name:
            return f"{self.first_name} {self.last_name}"
        elif self.first_name:
            return self.first_name
        else:
            return self.email.split("@")[0]


class OrganizationMember(BaseModel):
    """Organization member with complete user details and role info"""

    id: int
    email: str
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    profile_picture_url: Optional[str] = None
    role: Role
    joined_at: datetime = Field(
        ..., description="When the user joined the organization"
    )

    @property
    def display_name(self) -> str:
        """Get a display name for the user"""
        if self.first_name and self.last_name:
            return f"{self.first_name} {self.last_name}"
        elif self.first_name:
            return self.first_name
        else:
            return self.email.split("@")[0]


class OrganizationInvite(BaseModel):
    """Pending organization invite"""

    id: int
    email: str
    role: Role
    invited_at: datetime = Field(..., description="When the invite was sent")
    expires_at: datetime = Field(..., description="When the invite expires")
    is_expired: bool = Field(..., description="Whether the invite has expired")


class OrganizationMembersAndInvites(BaseModel):
    """Complete membership status including both active members and pending invites"""

    members: List[OrganizationMember] = Field(
        ..., description="Active organization members"
    )
    invites: List[OrganizationInvite] = Field(..., description="Pending invitations")
    total_members: int = Field(..., description="Total number of active members")
    total_invites: int = Field(..., description="Total number of pending invites")


class OrganizationRead(OrganizationBase):
    id: int
    slug: str
    logo_url: Optional[str] = None
    preferences: Optional[OrganizationPreferences] = None
    created_at: datetime

    class Config:
        from_attributes = True
        from_attributes = True


class OrganizationDetailRead(OrganizationRead):
    members: List[OrganizationMember] = []
    member_count: int = Field(0, description="Total number of members")
    user_role: Optional[Role] = None

    class Config:
        from_attributes = True
        from_attributes = True


# Aliases for backward compatibility
Organization = OrganizationRead
OrganizationDetail = OrganizationDetailRead


# Membership management schemas
class MembershipCreate(BaseModel):
    """Schema for creating a new membership"""

    user_id: int
    organization_id: int
    role: Role


class MembershipUserInfo(BaseModel):
    """Schema for user info in membership"""

    id: int
    email: str
    first_name: Optional[str] = None
    last_name: Optional[str] = None
    profile_picture_url: Optional[str] = None


class MembershipRead(BaseModel):
    """Schema for reading membership information"""

    id: int
    user_id: int
    organization_id: int
    role: Role
    created_at: datetime
    user: Optional[MembershipUserInfo] = None

    class Config:
        from_attributes = True
        from_attributes = True


class MembershipUpdateRole(BaseModel):
    """Schema for updating a member's role"""

    role: Role


class MembershipUpdate(BaseModel):
    """Schema for updating a member's role"""

    role: Role


class TransferOwnership(BaseModel):
    """Schema for transferring organization ownership"""

    user_id: int


# Organization Variables Schemas
class OrganizationVariable(BaseModel):
    """Schema for an individual organization variable"""

    name: str = Field(..., description="Variable name (uppercase with underscores)")
    value: str = Field(..., description="Variable value")
    description: Optional[str] = Field(None, description="Variable description")
    is_secret: bool = Field(False, description="Whether the variable is a secret")
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None

    @validator("name")
    def validate_name(cls, v: str) -> str:
        """Ensure variable names are uppercase with underscores only"""
        if not v:
            raise ValueError("Variable name cannot be empty")
        if not v.replace("_", "").isalnum():
            raise ValueError(
                "Variable name can only contain letters, numbers, and underscores"
            )
        if not v.isupper():
            raise ValueError("Variable name must be uppercase")
        if v[0].isdigit():
            raise ValueError("Variable name cannot start with a number")
        return v


class OrganizationVariableUpdate(BaseModel):
    """Schema for updating a variable"""

    value: Optional[str] = None
    description: Optional[str] = None
    is_secret: Optional[bool] = None


class OrganizationVariablesRead(BaseModel):
    """Schema for reading organization variables"""

    variables: Dict[str, OrganizationVariable] = Field(
        default_factory=dict,
        description="Dictionary of variable name to variable details",
    )
    updated_at: Optional[datetime] = None
    updated_by_email: Optional[str] = None


class OrganizationVariablesUpdate(BaseModel):
    """Schema for updating organization variables"""

    variables: Dict[str, OrganizationVariable] = Field(
        ..., description="Complete set of organization variables"
    )

    @validator("variables")
    def validate_variables(
        cls, v: Dict[str, OrganizationVariable]
    ) -> Dict[str, OrganizationVariable]:
        """Validate all variable names"""
        for name in v.keys():
            if not name.replace("_", "").isalnum():
                raise ValueError(
                    f"Variable name '{name}' can only contain letters, numbers, and underscores"
                )
            if not name.isupper():
                raise ValueError(f"Variable name '{name}' must be uppercase")
            if name[0].isdigit():
                raise ValueError(f"Variable name '{name}' cannot start with a number")
        return v

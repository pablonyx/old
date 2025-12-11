from datetime import datetime
from typing import Dict, List

from fastapi import APIRouter, Depends, Form, HTTPException, status
from sqlalchemy.orm import Session

from backend.app.core.category_logger import get_logger
from backend.app.core.db import get_db

logger = get_logger(__name__)
from backend.app.core.s3_service import s3_service
from backend.app.dependencies import check_org_permission, get_current_user
from backend.app.features.organizations import crud as org_crud
from backend.app.features.organizations import service as org_service
from backend.app.features.organizations.models import Membership
from backend.app.features.organizations.schemas import (
    MembershipUpdate,
    Organization,
    OrganizationCreate,
    OrganizationDetail,
    OrganizationInvite,
    OrganizationMember,
    OrganizationMembersAndInvites,
    OrganizationPreferences,
    OrganizationPreferencesUpdate,
    OrganizationUpdate,
    OrganizationVariable,
    OrganizationVariablesRead,
    OrganizationVariablesUpdate,
    TransferOwnership,
)
from backend.app.features.users import crud as user_crud
from backend.app.features.users.models import Role, User
from backend.app.features.users.schemas import Role as SchemaRole
from backend.app.features.users.schemas import SessionResponse

router = APIRouter(prefix="/orgs", tags=["organizations"])


@router.get("", response_model=List[Organization])
async def list_organizations(
    user_data: SessionResponse = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> List[Organization]:
    """List all organizations the current user belongs to"""
    user = user_data.user
    orgs = user_crud.get_user_organizations(db, int(user.id))

    # Convert SQLAlchemy models to Pydantic models
    return [Organization.from_orm(org) for org in orgs]


@router.post("", response_model=Organization, status_code=status.HTTP_201_CREATED)
async def create_organization(
    org_create: OrganizationCreate,
    user_data: SessionResponse = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Organization:
    """Create a new organization with current user as owner"""
    user = user_data.user
    org = org_crud.create_organization(db, org_create, int(user.id))
    return Organization.from_orm(org)


@router.get("/{org_id}", response_model=OrganizationDetail)
async def get_organization(
    org_id: int,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    # _: bool = Depends(check_org_permission()),  # Just check membership
) -> OrganizationDetail:
    """Get organization details including members list"""
    org = org_crud.get_organization_with_members(db, int(org_id))
    if not org:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Organization not found"
        )

    # Create the base organization detail
    org_detail = OrganizationDetail.from_orm(org)

    # Get the current user's role in this organization
    current_user = user_data.user
    user_membership = org_crud.get_membership(db, int(current_user.id), int(org_id))
    if user_membership:
        user_role = (
            SchemaRole(user_membership.role.value)
            if hasattr(user_membership.role, "value")
            else SchemaRole(user_membership.role)
        )
        org_detail.user_role = user_role

    # Process members
    members = []
    for membership in org.users:
        if membership.user:
            user = membership.user
            role = membership.role
            schema_role = (
                SchemaRole(role.value) if hasattr(role, "value") else SchemaRole(role)
            )

            members.append(
                OrganizationMember(
                    id=getattr(user, "id", 0),
                    email=getattr(user, "email", ""),
                    first_name=getattr(user, "first_name", None),
                    last_name=getattr(user, "last_name", None),
                    profile_picture_url=getattr(user, "profile_picture_url", None),
                    role=schema_role,
                    joined_at=membership.created_at,
                )
            )

    org_detail.members = members
    org_detail.member_count = len(members)

    return org_detail


@router.patch("/{org_id}", response_model=Organization)
async def update_organization(
    org_id: int,
    org_update: OrganizationUpdate,
    db: Session = Depends(get_db),
    # Admin+ can update
) -> Organization:
    """Update organization details"""
    updated_org = org_crud.update_organization(db, int(org_id), org_update)
    if not updated_org:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Organization not found"
        )
    return Organization.from_orm(updated_org)


@router.patch("/{org_id}/preferences", response_model=OrganizationPreferences)
async def update_organization_preferences(
    org_id: int,
    preferences_update: OrganizationPreferencesUpdate,
    db: Session = Depends(get_db),
    # _: bool = Depends(
    #     check_org_permission(Role.admin)
    # ),  # Admin+ can update preferences
) -> OrganizationPreferences:
    """Update organization preferences"""
    logger.debug("Updating organization preferences", extra={"org_id": org_id})
    # Create an organization update with just the preferences
    org_update = OrganizationUpdate(preferences=preferences_update.preferences)
    logger.debug("Organization update data", extra={"org_update": org_update.__dict__})

    updated_org = org_crud.update_organization(db, int(org_id), org_update)
    if not updated_org:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Organization not found"
        )

    # Return the updated preferences
    preferences_dict = updated_org.preferences or {"raw_code": False}
    return OrganizationPreferences(**preferences_dict)


@router.get("/{org_id}/preferences", response_model=OrganizationPreferences)
async def get_organization_preferences(
    org_id: int,
    db: Session = Depends(get_db),
    # _: bool = Depends(check_org_permission()),  # Any member can view preferences
) -> OrganizationPreferences:
    """Get organization preferences"""
    org = org_crud.get_organization(db, int(org_id))
    if not org:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Organization not found"
        )

    # Return the preferences
    preferences_dict = org.preferences or {"raw_code": False}
    return OrganizationPreferences(**preferences_dict)


@router.delete("/{org_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_organization(
    org_id: int,
    db: Session = Depends(get_db),
    # _: bool = Depends(check_org_permission(Role.owner)),  # Only owner can delete
) -> None:
    """Delete an organization and all its memberships"""
    result = org_crud.delete_organization(db, int(org_id))
    if not result:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Organization not found"
        )
    return None


@router.get(
    "/{org_id}/members-and-invites", response_model=OrganizationMembersAndInvites
)
async def get_organization_members_and_invites(
    org_id: int,
    db: Session = Depends(get_db),
    # _: bool = Depends(check_org_permission()),  # Any member can view
) -> OrganizationMembersAndInvites:
    """Get both active members and pending invites for an organization with complete user details"""
    members, invites = org_crud.get_organization_members_and_invites(db, int(org_id))

    # Process members
    processed_members = []
    for membership in members:
        if membership.user:
            user = membership.user
            role = membership.role
            schema_role = (
                SchemaRole(role.value) if hasattr(role, "value") else SchemaRole(role)
            )

            processed_members.append(
                OrganizationMember(
                    id=getattr(user, "id", 0),
                    email=getattr(user, "email", ""),
                    first_name=getattr(user, "first_name", None),
                    last_name=getattr(user, "last_name", None),
                    profile_picture_url=getattr(user, "profile_picture_url", None),
                    role=schema_role,
                    joined_at=membership.created_at,
                )
            )

    # Process invites
    processed_invites = []
    for invite in invites:
        schema_role = (
            SchemaRole(invite.role.value)
            if hasattr(invite.role, "value")
            else SchemaRole(invite.role)
        )

        processed_invites.append(
            OrganizationInvite(
                id=invite.id,
                email=invite.email,
                role=schema_role,
                invited_at=invite.created_at,
                expires_at=invite.expires_at,
                is_expired=invite.expires_at < datetime.utcnow(),
            )
        )

    return OrganizationMembersAndInvites(
        members=processed_members,
        invites=processed_invites,
        total_members=len(processed_members),
        total_invites=len(processed_invites),
    )


@router.get("/{org_id}/members", response_model=List[OrganizationMember])
async def list_organization_members(
    org_id: int,
    db: Session = Depends(get_db),
    # _: bool = Depends(check_org_permission()),  # Any member can list
) -> List[OrganizationMember]:
    """List all active members of an organization with complete user details"""
    members = org_crud.get_organization_members(db, int(org_id))
    result: List[OrganizationMember] = []

    for member in members:
        user = member.user
        role = member.role
        if user is None or role is None:
            continue
        # Convert DB role to schema role
        schema_role = (
            SchemaRole(role.value) if hasattr(role, "value") else SchemaRole(role)
        )
        result.append(
            OrganizationMember(
                id=getattr(user, "id", 0),
                email=getattr(user, "email", ""),
                first_name=getattr(user, "first_name", None),
                last_name=getattr(user, "last_name", None),
                profile_picture_url=getattr(user, "profile_picture_url", None),
                role=schema_role,
                joined_at=member.created_at,
            )
        )
    return result


@router.patch("/{org_id}/members/{user_id}", response_model=OrganizationMember)
async def update_member_role(
    org_id: int,
    user_id: int,
    membership_update: MembershipUpdate,
    user_data: SessionResponse = Depends(get_current_user),
    db: Session = Depends(get_db),
    # Admin+ can update roles
) -> OrganizationMember:
    """Update a member's role in the organization"""
    # Check if current user is trying to change their own role
    current_user = user_data.user
    if user_id == int(current_user.id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot change your own role",
        )

    # Check if target user is already an owner (owners can't be demoted except by themselves)
    membership = org_crud.get_membership(db, int(user_id), int(org_id))
    if not membership:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Member not found"
        )

    if getattr(membership, "role", None) == Role.owner:
        current_membership = org_crud.get_membership(
            db, int(current_user.id), int(org_id)
        )
        if (
            not current_membership
            or getattr(current_membership, "role", None) != Role.owner
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only another owner can change an owner's role",
            )

    # Convert schema role to DB role for update
    update_data = membership_update.dict(exclude_unset=True)
    if "role" in update_data and isinstance(update_data["role"], SchemaRole):
        update_data["role"] = Role(update_data["role"].value)
    updated = org_crud.update_membership(
        db, int(user_id), int(org_id), MembershipUpdate(**update_data)
    )
    if not updated:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Member not found"
        )

    # Fetch the user to return in response
    member = db.query(User).filter(User.id == int(user_id)).first()
    if not member:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="User not found"
        )

    # Convert DB role to schema role for response
    schema_role = (
        SchemaRole(updated.role.value)
        if hasattr(updated.role, "value")
        else SchemaRole(updated.role)
    )
    return OrganizationMember(
        id=getattr(member, "id", 0),
        email=getattr(member, "email", ""),
        first_name=getattr(member, "first_name", None),
        last_name=getattr(member, "last_name", None),
        profile_picture_url=getattr(member, "profile_picture_url", None),
        role=schema_role,
        joined_at=updated.created_at,
    )


@router.delete("/{org_id}/members/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
async def remove_member(
    org_id: int,
    user_id: int,
    user_data: SessionResponse = Depends(get_current_user),
    db: Session = Depends(get_db),
    # Admin+ can remove
) -> None:
    """Remove a member from the organization"""
    # Check if current user is trying to remove themselves
    current_user = user_data.user
    if user_id == int(current_user.id):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Use the leave organization endpoint to remove yourself",
        )

    # Check if target user is an owner (owners can't be removed except by themselves)
    membership = org_crud.get_membership(db, int(user_id), int(org_id))
    if not membership:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Member not found"
        )

    if getattr(membership, "role", None) == Role.owner:
        current_membership = org_crud.get_membership(
            db, int(current_user.id), int(org_id)
        )
        if (
            not current_membership
            or getattr(current_membership, "role", None) != Role.owner
        ):
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only another owner can remove an owner",
            )

    # Remove the membership
    result = org_crud.delete_membership(db, int(user_id), int(org_id))
    if not result:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Member not found"
        )

    return None


@router.delete("/{org_id}/leave", status_code=status.HTTP_204_NO_CONTENT)
async def leave_organization(
    org_id: int,
    user_data: SessionResponse = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> None:
    """Leave an organization"""
    user = user_data.user

    # Check if member is an owner and if they're the last owner
    membership = org_crud.get_membership(db, int(user.id), int(org_id))
    if not membership:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Not a member of this organization",
        )

    if getattr(membership, "role", None) == Role.owner:
        # Count other owners
        owners = (
            db.query(Membership)
            .filter(
                Membership.organization_id == org_id,
                Membership.role == Role.owner,
                Membership.user_id != user.id,
            )
            .count()
        )

        if owners == 0:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Cannot leave organization as the last owner. Transfer ownership first.",
            )

    # Remove the membership
    result = org_crud.delete_membership(db, int(user.id), int(org_id))
    if not result:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Not a member of this organization",
        )

    return None


@router.post("/{org_id}/transfer-ownership", status_code=status.HTTP_200_OK)
async def transfer_organization_ownership(
    org_id: int,
    transfer_data: TransferOwnership,
    db: Session = Depends(get_db),
    current_user_data: SessionResponse = Depends(get_current_user),
    _: bool = Depends(
        check_org_permission(Role.owner)
    ),  # Only owners can transfer ownership
) -> Dict[str, str]:
    """Transfer organization ownership to another member"""
    current_user = current_user_data.user

    # Get current owner's membership
    current_membership = org_crud.get_membership(db, int(current_user.id), int(org_id))
    if (
        not current_membership
        or getattr(current_membership, "role", None) != Role.owner
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the organization owner can transfer ownership",
        )

    # Get new owner's membership
    new_owner_membership = org_crud.get_membership(
        db, int(transfer_data.user_id), int(org_id)
    )
    if not new_owner_membership:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User is not a member of this organization",
        )

    # Transfer ownership
    success = org_crud.transfer_ownership(
        db, int(current_user.id), int(transfer_data.user_id), int(org_id)
    )
    if not success:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to transfer ownership",
        )

    return {"message": "Organization ownership transferred successfully"}


@router.post("/{org_id}/upload-logo", response_model=Dict[str, str])
async def upload_organization_logo(
    org_id: int,
    data: str = Form(...),
    db: Session = Depends(get_db),
    # Admin+ can update
) -> Dict[str, str]:
    """Upload an organization logo as base64 data URL to S3"""
    # Ensure we're getting a data URL
    if not data.startswith("data:image/"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid data URL format",
        )

    # Upload to S3
    success, image_url, error = s3_service.upload_organization_logo(org_id, data)

    if not success:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=error or "Failed to upload logo to S3",
        )

    # Update the organization's logo URL
    org_update = OrganizationUpdate(logo_url=image_url)
    updated_org = org_crud.update_organization(db, int(org_id), org_update)

    if not updated_org:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Organization not found"
        )

    # Return the URL
    return {"url": image_url}


async def switch_organization(
    org_id: int,
    db: Session = Depends(get_db),
    current_user_data: SessionResponse = Depends(get_current_user),
) -> None:
    """Switch the current organization"""
    pass


# Organization Variables Endpoints


@router.get("/{org_id}/variables", response_model=OrganizationVariablesRead)
async def get_organization_variables(
    org_id: int,
    include_secrets: bool = True,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    # _: bool = Depends(check_org_permission()),  # Any member can view variables
) -> OrganizationVariablesRead:
    """
    Get all variables for an organization.

    Args:
        org_id: Organization ID
        include_secrets: Whether to include secret values (default: True)

    Returns:
        OrganizationVariablesRead with all variables
    """
    return org_service.get_organization_variables(org_id, db, include_secrets)


@router.put("/{org_id}/variables", response_model=OrganizationVariablesRead)
async def update_organization_variables(
    org_id: int,
    variables: OrganizationVariablesUpdate,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
) -> OrganizationVariablesRead:
    """
    Update all variables for an organization.
    This replaces the entire set of variables.

    Args:
        org_id: Organization ID
        variables: Complete set of organization variables

    Returns:
        Updated OrganizationVariablesRead
    """
    user = user_data.user
    return org_service.update_organization_variables(
        org_id, variables, int(user.id), db
    )


@router.post(
    "/{org_id}/variables/{variable_name}", response_model=OrganizationVariablesRead
)
async def add_or_update_organization_variable(
    org_id: int,
    variable_name: str,
    variable: OrganizationVariable,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
) -> OrganizationVariablesRead:
    """
    Add or update a single variable for an organization.

    Args:
        org_id: Organization ID
        variable_name: Name of the variable (must match variable.name)
        variable: Variable data

    Returns:
        Updated OrganizationVariablesRead
    """
    # Ensure the variable name in the path matches the variable name in the body
    if variable_name != variable.name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Variable name in path must match variable name in body",
        )

    user = user_data.user
    return org_service.add_or_update_organization_variable(
        org_id, variable_name, variable, int(user.id), db
    )


@router.delete(
    "/{org_id}/variables/{variable_name}", response_model=OrganizationVariablesRead
)
async def delete_organization_variable(
    org_id: int,
    variable_name: str,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    # Admin+ can delete
) -> OrganizationVariablesRead:
    """
    Delete a single variable from an organization.

    Args:
        org_id: Organization ID
        variable_name: Name of the variable to delete

    Returns:
        Updated OrganizationVariablesRead
    """
    user = user_data.user
    return org_service.delete_organization_variable(
        org_id, variable_name, int(user.id), db
    )

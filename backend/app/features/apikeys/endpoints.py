from typing import List

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from backend.app.db.session import get_db

# Import get_current_user first to prevent circular imports
# Then import the rest
from backend.app.dependencies import (
    check_org_permission,
    get_api_key,
    get_current_org,
    get_current_org_from_api_key,
    get_current_user,
)
from backend.app.features.apikeys import crud as apikey_crud
from backend.app.features.apikeys.models import ApiKey
from backend.app.features.apikeys.schemas import (
    ApiKeyCreate,
    ApiKeyRead,
    ApiKeyUpdate,
    ApiKeyWithSecret,
)
from backend.app.features.organizations.schemas import OrganizationRead
from backend.app.features.users.models import Role
from backend.app.features.users.schemas import SessionResponse

router = APIRouter(prefix="/apikeys", tags=["api-keys"])


@router.post("", response_model=ApiKeyWithSecret, status_code=status.HTTP_201_CREATED)
async def create_api_key(
    api_key_data: ApiKeyCreate,
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
    db: Session = Depends(get_db),
    _: bool = Depends(check_org_permission(Role.admin)),
) -> ApiKeyWithSecret:
    """
    Create a new API key for the current organization.

    This is the only time the secret will be shown - it cannot be retrieved later.
    """
    user = user_data.user

    # Create the API key
    db_api_key, secret = apikey_crud.create_api_key(
        db, int(org.id), user.id, api_key_data
    )

    # Prepare the response with the secret
    response = ApiKeyWithSecret.from_db(db_api_key, secret)

    return response


@router.get("", response_model=List[ApiKeyRead])
async def get_organization_api_keys(
    org: OrganizationRead = Depends(get_current_org),
    db: Session = Depends(get_db),
    _: bool = Depends(check_org_permission(Role.admin)),
) -> List[ApiKeyRead]:
    """List all API keys for the current organization"""
    api_keys = apikey_crud.get_organization_api_keys(db, int(org.id))
    api_keys_read: List[ApiKeyRead] = [ApiKeyRead.from_orm(key) for key in api_keys]
    return api_keys_read


@router.get("/{api_key_id}", response_model=ApiKeyRead)
async def get_api_key_(
    api_key_id: int,
    org: OrganizationRead = Depends(get_current_org),
    db: Session = Depends(get_db),
    _: bool = Depends(check_org_permission(Role.admin)),
) -> ApiKeyRead:
    """Get details of a specific API key"""
    api_key = apikey_crud.get_api_key_by_id(db, api_key_id)

    if not api_key or api_key.organization_id != org.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="API key not found",
        )

    return ApiKeyRead.from_orm(api_key)


@router.patch("/{api_key_id}", response_model=ApiKeyRead)
async def update_api_key(
    api_key_id: int,
    api_key_data: ApiKeyUpdate,
    org: OrganizationRead = Depends(get_current_org),
    db: Session = Depends(get_db),
    _: bool = Depends(check_org_permission(Role.admin)),
) -> ApiKeyRead:
    """Update an API key's name, or expiration"""
    # First check if the API key exists and belongs to this organization
    api_key = apikey_crud.get_api_key_by_id(db, api_key_id)
    if not api_key or api_key.organization_id != org.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="API key not found",
        )

    # Update the API key
    updated_api_key = apikey_crud.update_api_key(db, api_key_id, api_key_data)
    return ApiKeyRead.from_orm(updated_api_key)


@router.delete("/{api_key_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_api_key(
    api_key_id: int,
    org: OrganizationRead = Depends(get_current_org),
    db: Session = Depends(get_db),
    _: bool = Depends(check_org_permission(Role.admin)),
) -> None:
    """Permanently delete an API key"""
    # First check if the API key exists and belongs to this organization
    api_key = apikey_crud.get_api_key_by_id(db, api_key_id)
    if not api_key or api_key.organization_id != org.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="API key not found",
        )

    # Delete the API key
    apikey_crud.delete_api_key(db, api_key_id)
    return None


@router.post("/{api_key_id}/revoke", response_model=ApiKeyRead)
async def revoke_api_key(
    api_key_id: int,
    org: OrganizationRead = Depends(get_current_org),
    db: Session = Depends(get_db),
    _: bool = Depends(check_org_permission(Role.admin)),
) -> ApiKeyRead:
    """Revoke an API key (deactivate it without deleting)"""
    # First check if the API key exists and belongs to this organization
    api_key = apikey_crud.get_api_key_by_id(db, api_key_id)
    if not api_key or api_key.organization_id != org.id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="API key not found",
        )

    # Revoke the API key
    revoked_api_key = apikey_crud.revoke_api_key(db, api_key_id)
    return ApiKeyRead.from_orm(revoked_api_key)


@router.get("/verify", response_model=ApiKeyRead)
async def verify_api_key_endpoint(
    api_key: ApiKey = Depends(get_api_key),
    org: OrganizationRead = Depends(get_current_org_from_api_key),
) -> ApiKeyRead:
    """
    Endpoint to verify an API key. This is mainly for testing purposes.
    By using the get_api_key dependency, we automatically validate the key.
    """
    # If api_key is not already an ApiKeyRead, convert it
    if not isinstance(api_key, ApiKeyRead):
        return ApiKeyRead.from_orm(api_key)
    return api_key

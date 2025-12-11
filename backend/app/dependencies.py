from typing import Callable, Optional, Tuple, Union

from fastapi import Cookie, Depends, Header, HTTPException, status
from sqlalchemy.orm import Session

from backend.app.core.config import settings
from backend.app.db.session import get_db
from backend.app.features.apikeys import crud as apikey_crud
from backend.app.features.apikeys.models import ApiKey
from backend.app.features.apikeys.schemas import ApiKeyRead
from backend.app.features.auth.token_service import TokenService
from backend.app.features.organizations import crud as org_crud
from backend.app.features.organizations.schemas import OrganizationRead
from backend.app.features.organizations.schemas import OrganizationRead as OrgSchema
from backend.app.features.users import crud as user_crud
from backend.app.features.users.models import Role
from backend.app.features.users.schemas import (
    SessionMembership,
    SessionOrganization,
    SessionResponse,
    SessionUser,
)


async def get_current_user(
    wos_user_id: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
    api_key: Optional[str] = Cookie(None),
    db: Session = Depends(get_db),
) -> SessionResponse:
    """
    Dependency to get the current authenticated user.

    Authentication can be done via:
    1. Cookie (wos_user_id) - for web sessions
    2. Cookie (api_key) - for temporary API key override
    3. Bearer token (Authorization header) - for CLI JWT tokens
    4. Bearer token (Authorization header) - for legacy WorkOS ID tokens

    Returns:
        SessionResponse: Pydantic model with user, current organization and memberships
    """
    if (
        settings.OVERRIDEN_USER_EMAIL
        and api_key
        and api_key == settings.API_KEY_OVERRIDE
    ):
        user = user_crud.get_user_by_email(db, settings.OVERRIDEN_USER_EMAIL)
        if user:
            return SessionResponse(
                user=SessionUser.model_validate(user),
                current_org=SessionOrganization.model_validate(user.default_org),
            )

    if settings.DISABLED_AUTH:
        user = user_crud.get_first_user(db)
        if user:
            user_id = user.workos_id
            organization_id = user.default_org_id
            return SessionResponse(
                user=SessionUser.model_validate(user),
                current_org=SessionOrganization.model_validate(user.default_org),
                memberships=[],
                user_id=user_id,
                organization_id=organization_id,
            )
        else:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="No user found",
            )

    # Check if authorization header is provided
    user_id = None
    organization_id = None

    if authorization and authorization.startswith("Bearer "):
        token = authorization.replace("Bearer ", "")

        # Check if it's a JWT (has dots)
        if token.count(".") == 2:
            # Handle CLI JWT token
            token_service = TokenService()
            try:
                claims = await token_service.validate_token(token)
                user_id = claims.sub
                organization_id = claims.org_id
            except ValueError as e:
                raise HTTPException(
                    status_code=status.HTTP_401_UNAUTHORIZED, detail=str(e)
                ) from e
        else:
            # Legacy: treat as WorkOS ID directly
            user_id = token
    else:
        # Fall back to cookie auth (web flow)
        user_id = wos_user_id

    if not user_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated. Please log in.",
        )

    try:
        # Get user from database by workos ID
        db_user = user_crud.get_user_by_workos_id(db, user_id)

        # If user not found, raise error
        if not db_user:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED, detail="User not found"
            )

        # Get all organizations this user belongs to
        user_orgs = user_crud.get_user_organizations(db, int(db_user.id))

        # Get current organization
        current_org = None

        # If organization_id is provided from JWT, use that
        if organization_id:
            for org in user_orgs:
                if org.id == organization_id:
                    current_org = org
                    break
        # Otherwise use default if set
        elif db_user.default_org_id:
            for org in user_orgs:
                if org.id == db_user.default_org_id:
                    current_org = org
                    break

        # If no org found yet but user has orgs, use the first one
        if not current_org and user_orgs:
            current_org = user_orgs[0]

        # Create SessionUser model
        session_user = SessionUser(
            id=db_user.id,
            email=db_user.email,
            first_name=db_user.first_name,
            last_name=db_user.last_name,
            profile_picture_url=db_user.profile_picture_url,
            default_org_id=db_user.default_org_id,
            role=db_user.role.value
            if hasattr(db_user, "role") and db_user.role
            else None,
        )

        # Create SessionOrganization model if current_org exists
        session_org = None
        if current_org:
            session_org = SessionOrganization(
                id=current_org.id,
                name=current_org.name,
                slug=current_org.slug if hasattr(current_org, "slug") else None,
                logo_url=current_org.logo_url
                if hasattr(current_org, "logo_url")
                else None,
                preferences=current_org.preferences
                if hasattr(current_org, "preferences")
                else {"raw_code": False},
                created_at=current_org.created_at
                if hasattr(current_org, "created_at")
                else None,
            )

        # Build memberships info as Pydantic models
        memberships = []
        for org in user_orgs:
            membership = org_crud.get_membership(db, int(db_user.id), int(org.id))
            if membership:
                memberships.append(
                    SessionMembership(
                        user_id=db_user.id,
                        organization_id=org.id,
                        organization_name=org.name,
                        organization_logo_url=org.logo_url,
                        role=membership.role.value,
                    )
                )

        # Return SessionResponse Pydantic model
        return SessionResponse(
            user=session_user,
            current_org=session_org,
            memberships=memberships,
            user_id=db_user.workos_id,  # Include for compatibility
            organization_id=current_org.id if current_org else None,
        )
    except Exception as e:
        import traceback

        traceback.print_exc()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=f"Invalid session: {str(e)}",
        ) from e


async def optional_user(
    wos_user_id: Optional[str] = Cookie(None),
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db),
) -> Optional[SessionResponse]:
    """Wrapper around get_current_user that returns None on unauthorized instead of raising an exception."""
    try:
        return await get_current_user(wos_user_id, authorization, None, db)
    except HTTPException:
        return None


def get_current_org(
    session: SessionResponse = Depends(get_current_user), db: Session = Depends(get_db)
) -> OrgSchema:
    """Get the current organization from user data"""
    if not session.current_org:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="No organization selected"
        )

    # Return organization as OrgSchema
    return OrgSchema.model_validate(session.current_org)


def check_org_permission(
    required_role: Optional[Role] = None, allow_admin: bool = True
) -> Callable[..., bool]:
    """
    Factory for creating dependencies that check organization permissions.

    Args:
        required_role: Minimum role required (if None, just membership is checked)
        allow_admin: Whether admin role can access owner-level actions
    """

    def dependency(
        session: SessionResponse = Depends(get_current_user),
        org: OrganizationRead = Depends(get_current_org),
        db: Session = Depends(get_db),
    ) -> bool:
        user = session.user
        membership = org_crud.get_membership(db, int(user.id), int(org.id))

        if not membership:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="User is not a member of this organization",
            )

        if required_role:
            if membership.role == Role.owner:
                # Owner can do anything
                return True

            if (
                membership.role == Role.admin
                and allow_admin
                and required_role != Role.owner
            ):
                # Admin can do admin and member actions
                return True

            if membership.role == required_role:
                # Exact role match
                return True

            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"User needs role {required_role.value} for this action",
            )

        return True

    return dependency


def parse_api_key(
    authorization: Optional[str] = Header(None),
) -> Optional[Tuple[str, str]]:
    """
    Parse the API key from the Authorization header.
    Format: "Authorization: ApiKey ks_12345_abcdef:secretpart"

    Returns a tuple of (key_id, secret) or None if not found/invalid format.
    """
    if not authorization or not authorization.startswith("ApiKey "):
        return None

    try:
        # Extract the key part after "ApiKey "
        api_key = authorization.replace("ApiKey ", "")

        # Split into key_id and secret parts
        key_id, secret = api_key.split(":", 1)
        return key_id, secret
    except ValueError:
        return None


def get_api_key(
    db: Session = Depends(get_db),
    api_key_parts: Optional[Tuple[str, str]] = Depends(parse_api_key),
) -> ApiKey:
    """
    Dependency to authenticate using an API key.
    Validates the API key and returns the API key model if valid.
    """
    if not api_key_parts:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="API key not provided or in invalid format",
            headers={"WWW-Authenticate": "ApiKey"},
        )

    key_id, secret = api_key_parts

    # Verify the API key
    api_key = apikey_crud.verify_api_key(db, key_id, secret)
    if not api_key:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid API key",
            headers={"WWW-Authenticate": "ApiKey"},
        )

    return api_key


def optional_api_key(
    db: Session = Depends(get_db),
    api_key_parts: Optional[Tuple[str, str]] = Depends(parse_api_key),
) -> Optional[ApiKey]:
    """Wrapper around get_api_key that returns None on unauthorized instead of raising an exception."""
    try:
        return get_api_key(db, api_key_parts)
    except HTTPException:
        return None


async def get_actor(
    user: Optional[SessionResponse] = Depends(optional_user),
    api_key: Optional[ApiKey] = Depends(optional_api_key),
) -> Union[SessionResponse, ApiKeyRead]:
    """
    Combined dependency that accepts either user session or API key authentication.
    Returns a tuple of ("user", SessionResponse) or ("key", api_key).
    Raises 401 if neither authentication method succeeds.
    """
    if user:
        return user
    if api_key:
        return ApiKeyRead.from_db(api_key)
    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Authentication required",
    )


def get_current_org_from_api_key(
    api_key: ApiKey = Depends(get_api_key), db: Session = Depends(get_db)
) -> OrgSchema:
    """Get the organization associated with an API key"""
    organization = org_crud.get_organization(db, int(api_key.organization_id))
    if not organization:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Organization not found",
        )
    return OrgSchema.from_orm(organization)

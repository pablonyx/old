"""
OAuth 2.0 endpoints for Linear integration.
Handles the OAuth flow for connecting Linear to organizations.
"""
from typing import Any, Optional, Union
from urllib.parse import urlencode

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import Session

from backend.app.core import settings
from backend.app.core.category_logger import get_logger
from backend.app.core.db import get_db

logger = get_logger(__name__)
from backend.app.dependencies import get_current_user
from backend.app.features.integrations import service
from backend.app.features.users.schemas import SessionResponse

router = APIRouter(prefix="/auth/linear", tags=["oauth"])

# These would come from environment variables in production
LINEAR_CLIENT_ID = settings.LINEAR_CLIENT_ID
LINEAR_CLIENT_SECRET = settings.LINEAR_CLIENT_SECRET
LINEAR_REDIRECT_URI = settings.LINEAR_REDIRECT_URI


def create_csrf_token() -> str:
    """Create a CSRF token for the OAuth state parameter."""
    import secrets

    return secrets.token_urlsafe(32)


def validate_csrf(state: str) -> bool:
    """Validate the CSRF token (simplified for demo - use proper validation in production)."""
    # In production, you'd store and validate this token properly
    return len(state) > 0


@router.get("/login")
async def linear_login(
    org_id: Optional[int] = Query(None, description="Organization ID to connect"),
    user_data: SessionResponse = Depends(get_current_user),
) -> RedirectResponse:
    """
    Initiate Linear OAuth flow.
    Redirects user to Linear authorization page.
    """
    # Validate Linear credentials are configured
    if not LINEAR_CLIENT_ID or not LINEAR_CLIENT_SECRET:
        raise HTTPException(
            status_code=500,
            detail="Linear integration is not configured. Please contact support.",
        )

    csrf_token = create_csrf_token()

    # Store org_id in the state parameter (in production, use proper session storage)
    state = f"{csrf_token}:{org_id}" if org_id else csrf_token

    params = {
        "response_type": "code",
        "client_id": LINEAR_CLIENT_ID,
        "redirect_uri": LINEAR_REDIRECT_URI,
        "scope": "read,issues:create",
        "state": state,
    }

    auth_url = f"https://linear.app/oauth/authorize?{urlencode(params)}"
    return RedirectResponse(url=auth_url)


@router.get("/callback", response_model=None)
async def linear_callback(
    code: str = Query(..., description="OAuth authorization code"),
    state: str = Query(..., description="CSRF state parameter"),
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
) -> Union[dict[str, Any], RedirectResponse]:
    """
    Handle Linear OAuth callback.
    Exchange authorization code for access token and create integration.
    """
    # Validate CSRF token
    if not validate_csrf(state.split(":")[0]):
        raise HTTPException(status_code=400, detail="Invalid state parameter")

    # Extract org_id from state if present
    state_parts = state.split(":")
    org_id = (
        int(state_parts[1])
        if len(state_parts) > 1 and state_parts[1] != "None"
        else None
    )

    if not org_id:
        raise HTTPException(status_code=400, detail="Organization ID is required")

    # Exchange code for token
    token_data = {
        "code": code,
        "client_id": LINEAR_CLIENT_ID,
        "client_secret": LINEAR_CLIENT_SECRET,
        "redirect_uri": LINEAR_REDIRECT_URI,
        "grant_type": "authorization_code",
    }

    async with httpx.AsyncClient() as client:
        try:
            response = await client.post(
                "https://api.linear.app/oauth/token",
                data=token_data,
                headers={"Content-Type": "application/x-www-form-urlencoded"},
            )
            response.raise_for_status()
        except httpx.HTTPError as e:
            raise HTTPException(
                status_code=400, detail=f"Failed to exchange code for token: {str(e)}"
            ) from e

    token = response.json()

    # Extract token information
    access_token = token.get("access_token")
    refresh_token = token.get("refresh_token")
    expires_in = token.get("expires_in")
    scope = token.get("scope", "").split(" ") if token.get("scope") else []

    # Calculate expiration time
    expires_at = None
    if expires_in:
        from datetime import datetime, timedelta

        expires_at = datetime.utcnow() + timedelta(seconds=expires_in)

    # Get workspace information from token response or make additional API call
    workspace_id = token.get("workspace_id")
    if not workspace_id:
        # If not in token response, fetch from Linear API
        async with httpx.AsyncClient() as client:
            try:
                viewer_response = await client.post(
                    "https://api.linear.app/graphql",
                    json={"query": "{ viewer { organization { id } } }"},
                    headers={"Authorization": f"Bearer {access_token}"},
                )
                viewer_response.raise_for_status()
                viewer_data = viewer_response.json()
                workspace_id = viewer_data["data"]["viewer"]["organization"]["id"]
            except Exception as e:
                raise HTTPException(
                    status_code=400, detail=f"Failed to get workspace info: {str(e)}"
                ) from e

    try:
        # Create the Linear integration
        integration = service.create_linear_integration(
            org_id=org_id,
            user_id=user_data.user.id,
            workspace_id=workspace_id,
            access_token=access_token,  # TODO: Encrypt in production
            db=db,
            refresh_token=refresh_token,  # TODO: Encrypt in production
            expires_at=expires_at,
            scopes=scope,
            enabled=True,
        )

        return {
            "message": "Linear integration created successfully",
            "integration_id": integration.id,
            "workspace_id": workspace_id,
            "scopes": scope,
        }

    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    except Exception as e:
        raise HTTPException(
            status_code=500, detail=f"Failed to create integration: {str(e)}"
        ) from e


@router.get("/disconnect/{org_id}")
async def disconnect_linear(
    org_id: int,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
) -> dict[str, Any]:
    """
    Disconnect Linear integration for an organization.
    """
    try:
        deleted = service.delete_linear_integration(org_id, db)
        if not deleted:
            raise HTTPException(status_code=404, detail="No Linear integration found")

        return {"message": "Linear integration disconnected successfully"}

    except Exception as e:
        raise HTTPException(
            status_code=500, detail=f"Failed to disconnect Linear: {str(e)}"
        ) from e


# Slack OAuth endpoints
slack_router = APIRouter(prefix="/auth/slack", tags=["oauth"])

# These would come from environment variables in production
SLACK_CLIENT_ID = settings.SLACK_CLIENT_ID
SLACK_CLIENT_SECRET = settings.SLACK_CLIENT_SECRET
SLACK_REDIRECT_URI = settings.SLACK_REDIRECT_URI


@slack_router.get("/login")
async def slack_login(
    org_id: Optional[int] = Query(None, description="Organization ID to connect"),
    user_data: SessionResponse = Depends(get_current_user),
) -> RedirectResponse:
    logger.debug("Initiating Slack OAuth flow")
    """
    Initiate Slack OAuth flow.
    Redirects user to Slack authorization page.
    """
    # Validate Slack credentials are configured
    if not SLACK_CLIENT_ID or not SLACK_CLIENT_SECRET:
        raise HTTPException(
            status_code=500,
            detail="Slack integration is not configured. Please contact support.",
        )

    csrf_token = create_csrf_token()

    # Store org_id in the state parameter (in production, use proper session storage)
    state = f"{csrf_token}:{org_id}" if org_id else csrf_token

    # Slack OAuth scopes we need
    scopes = [
        "channels:read",  # List channels
        "chat:write",  # Send messages
        "users:read",  # List users
        "users:read.email",  # Get user emails
        "team:read",  # Get workspace info
    ]

    params = {
        "client_id": SLACK_CLIENT_ID,
        "scope": " ".join(scopes),
        "redirect_uri": SLACK_REDIRECT_URI,
        "state": state,
    }

    auth_url = f"https://slack.com/oauth/v2/authorize?{urlencode(params)}"
    return RedirectResponse(url=auth_url)


@slack_router.get("/callback")
async def slack_callback(
    code: str = Query(..., description="OAuth authorization code"),
    state: str = Query(..., description="CSRF state parameter"),
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
) -> RedirectResponse:
    """
    Handle Slack OAuth callback.
    Exchange authorization code for access token and create integration.
    """
    # Validate CSRF token
    if not validate_csrf(state.split(":")[0]):
        raise HTTPException(status_code=400, detail="Invalid state parameter")

    # Extract org_id from state if present
    state_parts = state.split(":")
    org_id = (
        int(state_parts[1])
        if len(state_parts) > 1 and state_parts[1] != "None"
        else None
    )

    if not org_id:
        raise HTTPException(status_code=400, detail="Organization ID is required")

    # Exchange code for token
    token_data = {
        "code": code,
        "client_id": SLACK_CLIENT_ID,
        "client_secret": SLACK_CLIENT_SECRET,
        "redirect_uri": SLACK_REDIRECT_URI,
    }

    async with httpx.AsyncClient() as client:
        try:
            response = await client.post(
                "https://slack.com/api/oauth.v2.access",
                data=token_data,
                headers={"Content-Type": "application/x-www-form-urlencoded"},
            )
            response.raise_for_status()
        except httpx.HTTPError as e:
            raise HTTPException(
                status_code=400, detail=f"Failed to exchange code for token: {str(e)}"
            ) from e

    token = response.json()

    if not token.get("ok"):
        raise HTTPException(
            status_code=400,
            detail=f"Slack OAuth error: {token.get('error', 'Unknown error')}",
        )

    # Extract token information
    access_token = token.get("access_token")
    workspace_id = token.get("team", {}).get("id")
    workspace_name = token.get("team", {}).get("name")
    bot_user_id = token.get("bot_user_id")

    # Get additional workspace info if needed
    if not workspace_id or not bot_user_id:
        async with httpx.AsyncClient() as client:
            try:
                auth_response = await client.post(
                    "https://slack.com/api/auth.test",
                    headers={"Authorization": f"Bearer {access_token}"},
                )
                auth_response.raise_for_status()
                auth_data = auth_response.json()

                if auth_data.get("ok"):
                    workspace_id = workspace_id or auth_data.get("team_id")
                    workspace_name = workspace_name or auth_data.get("team")
                    bot_user_id = bot_user_id or auth_data.get("bot_id")
            except Exception as e:
                raise HTTPException(
                    status_code=400, detail=f"Failed to get workspace info: {str(e)}"
                ) from e

    try:
        # Create or update the Slack integration
        service.create_or_update_slack_integration(
            org_id=org_id,
            user_id=user_data.user.id,
            workspace_id=workspace_id,
            workspace_name=workspace_name,
            team_id=workspace_id,  # Slack uses team_id and workspace_id interchangeably
            bot_user_id=bot_user_id,
            access_token=access_token,  # TODO: Encrypt in production
            db=db,
            notification_type="channel",  # Default to channel notifications
            enabled=True,
        )

        # Redirect back to the frontend integrations page
        redirect_url = f"{settings.FRONTEND_URL}/integrations?slack=connected&workspace={workspace_name}"
        return RedirectResponse(url=redirect_url)

    except ValueError as e:
        # Redirect with error
        error_url = f"{settings.FRONTEND_URL}/integrations?slack=error&message={str(e)}"
        return RedirectResponse(url=error_url)
    except Exception:
        # Redirect with error
        error_url = f"{settings.FRONTEND_URL}/integrations?slack=error&message=Failed to create integration"
        return RedirectResponse(url=error_url)


@slack_router.get("/disconnect/{org_id}")
async def disconnect_slack(
    org_id: int,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
) -> dict[str, Any]:
    """
    Disconnect Slack integration for an organization.
    """
    try:
        deleted = service.delete_slack_integration(org_id, db)
        if not deleted:
            raise HTTPException(status_code=404, detail="No Slack integration found")

        return {"message": "Slack integration disconnected successfully"}

    except Exception as e:
        raise HTTPException(
            status_code=500, detail=f"Failed to disconnect Slack: {str(e)}"
        ) from e

"""CLI Authentication Endpoints"""

import base64
import hashlib
import json
from datetime import datetime
from typing import Dict, Optional

from fastapi import APIRouter, Depends, Header, HTTPException
from sqlalchemy.orm import Session

from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.core.config import settings
from backend.app.db.redis import redis_client
from backend.app.db.session import get_db
from backend.app.dependencies import SessionResponse, get_current_user
from backend.app.features.auth.cli_schemas import (
    CLIAuthCallbackRequest,
    CLIAuthCallbackResponse,
    CLIAuthStartRequest,
    CLIAuthStartResponse,
    CLISessionInfo,
    CLITokenInfo,
    DeviceCodeRequest,
    DeviceCodeResponse,
    DeviceTokenError,
    DeviceTokenRequest,
    DeviceTokenResponse,
    RefreshTokenRequest,
    RevokeTokenRequest,
    TokenRefreshResponse,
)
from backend.app.features.auth.token_service import TokenService
from backend.app.features.organizations.crud import get_organization
from backend.app.features.users.crud import get_user_by_id

logger = get_logger(__name__)
router = APIRouter(prefix="/api/v1/cli", tags=["CLI Authentication"])


@router.post("/auth/start", response_model=CLIAuthStartResponse)
async def start_cli_auth(
    request: CLIAuthStartRequest, db: Session = Depends(get_db)
) -> CLIAuthStartResponse:
    """Initialize PKCE flow for CLI authentication"""

    # redis = get_redis()

    # Validate redirect URI is localhost
    if not request.redirect_uri.startswith("http://localhost:"):
        raise HTTPException(400, "Redirect URI must be localhost")

    # Store PKCE parameters in Redis (5 min TTL)
    auth_session = {
        "state": request.state,
        "code_challenge": request.code_challenge,
        "code_challenge_method": request.code_challenge_method,
        "redirect_uri": request.redirect_uri,
        "created_at": datetime.utcnow().isoformat(),
    }

    redis_client.setex(
        f"cli_auth:{request.state}", 300, json.dumps(auth_session)  # 5 minutes
    )

    # Return browser URL
    return CLIAuthStartResponse(
        auth_url=f"{settings.FRONTEND_URL}/cli-auth?state={request.state}"
    )


@router.post("/auth/callback", response_model=CLIAuthCallbackResponse)
async def cli_auth_callback(
    request: CLIAuthCallbackRequest,
    session: SessionResponse = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CLIAuthCallbackResponse:
    """Exchange authorization code for tokens (called by web app)"""

    token_service = TokenService()

    # Retrieve and validate PKCE session
    auth_session_data = redis_client.get(f"cli_auth:{request.state}")
    if not auth_session_data:
        raise HTTPException(400, "Invalid or expired state")

    auth_session = json.loads(auth_session_data)

    # Verify code_verifier against stored challenge
    challenge = (
        base64.urlsafe_b64encode(
            hashlib.sha256(request.code_verifier.encode()).digest()
        )
        .decode()
        .rstrip("=")
    )

    if challenge != auth_session["code_challenge"]:
        logger.warning(
            "PKCE challenge mismatch", category=LogCategory.AUTH, state=request.state
        )
        raise HTTPException(400, "Invalid code_verifier")

    # Generate CLI tokens using the database user ID
    tokens = await token_service.mint_cli_tokens(
        user_id=str(session.user.id),  # Use the database ID from session.user
        organization_id=session.organization_id,
    )

    # Generate a new exchange code
    import secrets

    exchange_code = secrets.token_urlsafe(32)

    # Create callback URL with exchange code
    redirect_uri = auth_session["redirect_uri"]
    callback_url = f"{redirect_uri}?code={exchange_code}&state={request.state}"

    # Store tokens temporarily for CLI to retrieve (30 seconds)
    redis_client.setex(
        f"cli_tokens:{exchange_code}",
        30,
        json.dumps(
            {
                "access_token": tokens.access_token,
                "refresh_token": tokens.refresh_token,
                "expires_in": tokens.expires_in,
            }
        ),
    )

    # Log the authentication event
    logger.info(
        "CLI authentication successful",
        category=LogCategory.AUTH,
        user_id=session.user_id,
    )

    # Clean up Redis
    redis_client.delete(f"cli_auth:{request.state}")

    return CLIAuthCallbackResponse(
        access_token=tokens.access_token,
        refresh_token=tokens.refresh_token,
        expires_in=tokens.expires_in,
        callback_url=callback_url,
    )


@router.post("/auth/exchange")
async def exchange_code_for_tokens(
    code: str, db: Session = Depends(get_db)
) -> CLIAuthCallbackResponse:
    """Exchange temporary code for tokens (called by CLI)"""

    # Retrieve tokens using code
    tokens_data = redis_client.get(f"cli_tokens:{code}")
    if not tokens_data:
        raise HTTPException(400, "Invalid or expired code")

    tokens = json.loads(tokens_data)

    # Clean up
    redis_client.delete(f"cli_tokens:{code}")

    return CLIAuthCallbackResponse(
        access_token=tokens["access_token"],
        refresh_token=tokens["refresh_token"],
        expires_in=tokens["expires_in"],
    )


@router.post("/token/refresh", response_model=TokenRefreshResponse)
async def refresh_cli_token(
    request: RefreshTokenRequest, db: Session = Depends(get_db)
) -> TokenRefreshResponse:
    """Refresh CLI access token"""

    token_service = TokenService()

    try:
        new_tokens = await token_service.refresh_access_token(request.refresh_token)

        return TokenRefreshResponse(
            access_token=new_tokens.access_token,
            refresh_token=new_tokens.refresh_token,
            expires_in=new_tokens.expires_in,
        )
    except ValueError as e:
        logger.warning("Token refresh failed", category=LogCategory.AUTH, error=str(e))
        raise HTTPException(401, str(e)) from e


@router.post("/token/revoke")
async def revoke_cli_token(
    request: RevokeTokenRequest,
    authorization: Optional[str] = Header(None),
    db: Session = Depends(get_db),
) -> Dict[str, str]:
    """Revoke CLI tokens"""

    token_service = TokenService()

    # Extract bearer token if provided
    access_token = None
    if authorization and authorization.startswith("Bearer "):
        access_token = authorization.split(" ", 1)[1]

    # Determine token type
    if request.token_type_hint == "refresh_token":
        await token_service.revoke_tokens(refresh_token=request.token)
    elif request.token_type_hint == "access_token":
        await token_service.revoke_tokens(access_token=request.token)
    else:
        # Try to determine type by decoding
        await token_service.revoke_tokens(
            access_token=request.token if request.token == access_token else None,
            refresh_token=request.token if request.token != access_token else None,
        )

    return {"status": "success"}


@router.post("/device/code", response_model=DeviceCodeResponse)
async def request_device_code(
    request: DeviceCodeRequest, db: Session = Depends(get_db)
) -> DeviceCodeResponse:
    """Request device code for device flow authentication"""

    token_service = TokenService()

    device_code_data = await token_service.generate_device_code(request.client_id)

    return DeviceCodeResponse(**device_code_data)


@router.post("/device/token")
async def request_device_token(
    request: DeviceTokenRequest, db: Session = Depends(get_db)
) -> DeviceTokenResponse:
    """Poll for device authorization completion"""

    token_service = TokenService()

    try:
        tokens = await token_service.poll_device_code(request.device_code)

        if tokens is None:
            # Still pending
            error_response = DeviceTokenError(
                error="authorization_pending",
                error_description="Authorization request is still pending",
            )
            raise HTTPException(400, detail=error_response.dict())

        return DeviceTokenResponse(
            access_token=tokens.access_token,
            refresh_token=tokens.refresh_token,
            expires_in=tokens.expires_in,
        )

    except ValueError as e:
        if "expired" in str(e):
            error_response = DeviceTokenError(
                error="expired_token", error_description="Device code has expired"
            )
        else:
            error_response = DeviceTokenError(
                error="invalid_request", error_description=str(e)
            )
        raise HTTPException(400, detail=error_response.dict()) from e


@router.post("/device/verify")
async def verify_device_code(
    code: str,
    session: SessionResponse = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> Dict[str, str]:
    """Verify device code (called by web app)"""

    token_service = TokenService()

    success = await token_service.verify_device_code(
        user_code=code, user_id=session.user_id, organization_id=session.organization_id
    )

    if not success:
        raise HTTPException(400, "Invalid or expired code")

    return {"status": "success"}


@router.get("/session", response_model=CLISessionInfo)
async def get_cli_session_info(
    authorization: Optional[str] = Header(None), db: Session = Depends(get_db)
) -> CLISessionInfo:
    """Get current CLI session information"""

    if not authorization or not authorization.startswith("Bearer "):
        logger.warning("Missing or invalid authorization header")
        raise HTTPException(401, "Missing or invalid authorization header")

    token = authorization.split(" ", 1)[1]
    token_service = TokenService()

    try:
        # Validate the JWT token
        claims = await token_service.validate_token(token)

        # Get user details
        user = get_user_by_id(db, claims.sub)
        if not user:
            raise HTTPException(404, "User not found")

        # Get organization details
        org = get_organization(db, claims.org_id)
        if not org:
            raise HTTPException(404, "Organization not found")

        return CLISessionInfo(
            user_id=claims.sub,
            email=user.email,
            organization_id=claims.org_id,
            organization_name=org.name,
            expires_at=datetime.fromtimestamp(claims.exp).isoformat(),
            scopes=claims.scope,
        )
    except ValueError as e:
        import traceback

        traceback.print_exc()
        raise HTTPException(401, str(e)) from e


@router.get("/tokens", response_model=list[CLITokenInfo])
async def list_cli_tokens(
    session: SessionResponse = Depends(get_current_user), db: Session = Depends(get_db)
) -> list[CLITokenInfo]:
    """List active CLI tokens for current user"""

    redis = redis_client

    # Get active sessions
    session_jtis = redis.smembers(f"cli_sessions:{session.user_id}")

    tokens = []
    for jti in session_jtis:
        token_data = redis.get(f"refresh:{jti}")
        if token_data:
            data = json.loads(token_data)
            tokens.append(
                CLITokenInfo(
                    id=jti,
                    created_at=data["created_at"],
                    expires_at=datetime.utcnow().isoformat(),  # Would calculate from token
                    last_used=None,  # Would track this separately
                    device_info=None,
                    ip_address=None,
                )
            )

    return tokens


@router.delete("/tokens")
async def revoke_all_tokens(
    session: SessionResponse = Depends(get_current_user), db: Session = Depends(get_db)
) -> Dict[str, str]:
    """Revoke all CLI tokens for current user"""

    token_service = TokenService()

    await token_service.revoke_all_user_tokens(session.user_id)

    return {"status": "success", "message": "All CLI tokens revoked"}

"""CLI authentication middleware supporting both JWT tokens and API keys."""
from typing import Any, Dict, Optional

from fastapi import Depends, HTTPException, Query, status
from sqlalchemy.orm import Session

from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.core.db import get_db
from backend.app.features.apikeys.crud import verify_api_key_with_org
from backend.app.features.auth.token_service import TokenService

logger = get_logger(__name__)


async def get_cli_auth(
    api_key: Optional[str] = Query(None, alias="api_key"),
    token: Optional[str] = Query(None, alias="token"),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    """
    Authenticate CLI requests using either JWT token or API key.

    For WebSocket connections, auth must be passed as query parameters.

    Args:
        api_key: API key from query parameter
        token: JWT token from query parameter
        db: Database session

    Returns:
        Dictionary with org_id and auth_method

    Raises:
        HTTPException: If authentication fails
    """
    # Prefer JWT token if provided
    if token:
        token_service = TokenService()
        try:
            claims = await token_service.validate_token(token)
            return {
                "org_id": str(claims.org_id),
                "user_id": claims.sub,
                "auth_method": "jwt",
            }
        except ValueError as e:
            logger.warning(
                "JWT validation failed", category=LogCategory.AUTH, error=str(e)
            )
            # Fall through to try API key

    # Fall back to API key
    if api_key:
        api_key_data = verify_api_key_with_org(api_key, db)
        if api_key_data:
            return {"org_id": str(api_key_data["org_id"]), "auth_method": "api_key"}

    # No valid authentication provided
    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Authentication required. Provide either 'token' or 'api_key' query parameter.",
    )

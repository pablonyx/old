"""Runner authentication middleware for internal API endpoints."""
from typing import Any, Dict, Optional

from fastapi import Depends, HTTPException, status
from fastapi.security import APIKeyHeader

from backend.app.core import settings
from backend.app.core.category_logger import LogCategory, get_logger

logger = get_logger(__name__)

# Define the header scheme
runner_api_key_header = APIKeyHeader(name="X-Runner-API-Key", auto_error=False)


async def verify_runner_api_key(
    api_key: Optional[str] = Depends(runner_api_key_header),
) -> bool:
    """
    Verify the runner API key for internal endpoints.

    This middleware should be used to protect endpoints that are only
    accessible by test runners (not regular users).

    Args:
        api_key: The API key from the X-Runner-API-Key header

    Returns:
        True if authenticated

    Raises:
        HTTPException: 401 if no key provided, 403 if invalid key
    """
    # Check if runner auth is enabled
    if not settings.RUNNER_AUTH_ENABLED:
        logger.debug(
            "Runner authentication disabled in settings", category=LogCategory.AUTH
        )
        return True

    # Require API key
    if not api_key:
        logger.warning(
            "Runner API request missing X-Runner-API-Key header",
            category=LogCategory.AUTH,
        )
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Runner API key required",
            headers={"WWW-Authenticate": "ApiKey"},
        )

    # Get expected key from settings
    expected_key = settings.RUNNER_API_KEY
    if not expected_key:
        logger.error(
            "RUNNER_API_KEY not configured - rejecting request",
            category=LogCategory.AUTH,
        )
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Runner authentication not properly configured",
        )

    # Validate key
    if api_key != expected_key:
        logger.warning(
            "Invalid runner API key attempt",
            category=LogCategory.AUTH,
            received=api_key,
            expected=expected_key,
        )
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN, detail="Invalid runner API key"
        )

    logger.debug("Runner API key validated successfully", category=LogCategory.AUTH)
    return True


# Optional: Create a dependency that also extracts runner metadata
async def get_runner_context(
    api_key: Optional[str] = Depends(runner_api_key_header),
) -> Dict[str, Any]:
    """
    Get runner context after validating API key.

    Future enhancement: Could decode JWT tokens or fetch runner metadata.

    Returns:
        Dictionary with runner context
    """
    await verify_runner_api_key(api_key)

    # For now, just return basic context
    # In future, could decode JWT or lookup runner details
    return {"authenticated": True, "runner_type": "standard"}


def get_runner_api_key(api_key: Optional[str] = None) -> Optional[str]:
    """
    Get API key from query parameter for WebSocket endpoints.

    WebSocket endpoints can't use header-based auth, so we use query params.

    Args:
        api_key: API key from query parameter

    Returns:
        The API key if provided

    Raises:
        HTTPException: If API key is missing
    """
    if not api_key:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="API key required in query parameter",
        )
    return api_key

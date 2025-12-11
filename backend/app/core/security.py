from typing import Any, Dict, Optional

from fastapi import Cookie, Depends, Request
from sqlalchemy.orm import Session

from backend.app.core.db import get_db


async def get_current_user(
    request: Request,
    wos_user_id: Optional[str] = Cookie(None),
    db: Session = Depends(get_db),
) -> Dict[str, Any]:
    """
    Dependency to get the current authenticated user based on the WorkOS cookie.
    This will be moved from dependencies.py to this more canonical location.

    Returns a dict with:
    - "user": User SQLAlchemy model
    - "current_org": Organization SQLAlchemy model (if set)
    - "memberships": List of Membership SQLAlchemy models
    """
    # This is a placeholder - when refactoring fully we'll move the implementation
    # from dependencies.py to here
    from backend.app.dependencies import get_current_user as legacy_get_current_user

    # Call the legacy function and ensure it returns the expected type
    try:
        result = legacy_get_current_user(wos_user_id, None, db)
        # Convert to dict if needed
        if hasattr(result, "model_dump"):
            return dict(result.model_dump())
        elif hasattr(result, "__dict__"):
            return dict(result.__dict__)
        elif isinstance(result, dict):
            return dict(result)
        else:
            return {"error": "Invalid user data"}
    except Exception:
        return {"error": "Authentication failed"}


def verify_token(token: str) -> bool:
    """Verify that a token is valid."""
    # This would check API keys or JWT tokens
    # For now, just a placeholder
    return len(token) > 10


def create_access_token(
    *, data: Dict[str, Any], expires_delta: Optional[int] = None
) -> str:
    """
    Create a new JWT token.
    This would be implemented with JWT library when needed.
    """
    return "placeholder-token"


def get_password_hash(password: str) -> str:
    """
    Hash a password for storing.
    """
    # This would use bcrypt or similar
    return f"hashed-{password}"


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """
    Verify a stored password against a provided password
    """
    # This would use bcrypt or similar
    return hashed_password == f"hashed-{plain_password}"

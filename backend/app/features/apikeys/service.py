"""
Service layer for API Keys feature.
Contains business logic and orchestrates crud operations.
"""
from datetime import datetime
from typing import Any, List, Optional, Tuple

from sqlalchemy.orm import Session

from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.features.apikeys import crud
from backend.app.features.apikeys.models import ApiKey
from backend.app.features.apikeys.schemas import ApiKeyCreate, ApiKeyUpdate

logger = get_logger(__name__)


def list_organization_api_keys(org_id: int, db: Session) -> List[ApiKey]:
    """List all API keys for an organization."""
    logger.info(f"Listing API keys for organization id={org_id}", category=LogCategory.AUTH)
    api_keys: List[ApiKey] = crud.get_organization_api_keys(db, org_id)
    return api_keys


def get_api_key(api_key_id: int, org_id: int, db: Session) -> Optional[ApiKey]:
    """Get a specific API key, checking that it belongs to the organization."""
    api_key = crud.get_api_key_by_id(db, api_key_id)
    if not api_key or api_key.organization_id != org_id:
        logger.info(f"API key {api_key_id} not found in organization {org_id}", category=LogCategory.AUTH)
        return None
    return api_key


def create_api_key(
    org_id: int, user_id: int, key_data: ApiKeyCreate, db: Session
) -> Tuple[Any, str]:
    """Create a new API key for an organization.

    Returns the API key object and the secret, which will only be available once.
    """
    logger.info(f"Creating new API key '{key_data.name}' for organization id={org_id}", category=LogCategory.AUTH)
    try:
        result: Tuple[Any, str] = crud.create_api_key(db, org_id, user_id, key_data)
        return result
    except Exception as e:
        logger.warning(f"Failed to create API key: {str(e)}", category=LogCategory.AUTH)
        raise


def update_api_key(
    api_key_id: int, org_id: int, key_data: ApiKeyUpdate, db: Session
) -> Optional[ApiKey]:
    """Update an API key with new details."""
    # First verify the API key exists and belongs to the organization
    api_key = get_api_key(api_key_id, org_id, db)
    if not api_key:
        return None

    logger.info(f"Updating API key id={api_key_id}", category=LogCategory.AUTH)
    return crud.update_api_key(db, api_key_id, key_data)


def delete_api_key(api_key_id: int, org_id: int, db: Session) -> bool:
    """Delete an API key."""
    # First verify the API key exists and belongs to the organization
    api_key = get_api_key(api_key_id, org_id, db)
    if not api_key:
        return False

    logger.info(f"Deleting API key id={api_key_id}", category=LogCategory.AUTH)
    result: bool = crud.delete_api_key(db, api_key_id)
    return result


def revoke_api_key(api_key_id: int, org_id: int, db: Session) -> Optional[ApiKey]:
    """Revoke an API key (deactivate it) without deleting it."""
    # First verify the API key exists and belongs to the organization
    api_key = get_api_key(api_key_id, org_id, db)
    if not api_key:
        return None

    logger.info(f"Revoking API key id={api_key_id}", category=LogCategory.AUTH)
    return crud.revoke_api_key(db, api_key_id)


def verify_api_key(key_id: str, secret: str, db: Session) -> Optional[ApiKey]:
    """Verify an API key is valid and update its last used timestamp."""
    api_key = crud.verify_api_key(db, key_id, secret)
    if api_key:
        # Update last used time
        api_key.last_used_at = datetime.utcnow()
        db.commit()
        logger.info(f"API key {key_id} successfully verified", category=LogCategory.AUTH)
    else:
        logger.info(f"Failed verification attempt for API key {key_id}", category=LogCategory.AUTH)
    return api_key


def validate_api_key_header(db: Session, api_key_header: str) -> Optional[ApiKey]:
    """
    Validate an API key from the X-API-Key header.

    Expected format: "key_id:secret" or just the full key string.
    Returns the API key model if valid, None otherwise.
    """
    if not api_key_header:
        return None

    # Try to split key_id and secret
    if ":" in api_key_header:
        try:
            key_id, secret = api_key_header.split(":", 1)
        except ValueError:
            logger.warning("Invalid API key format", category=LogCategory.AUTH)
            return None
    else:
        # For backward compatibility, treat the whole string as key_id
        # This won't work with our current implementation that requires a secret
        logger.warning("API key missing secret part", category=LogCategory.AUTH)
        return None

    # Verify the API key
    api_key = verify_api_key(key_id, secret, db)
    return api_key

import hashlib
import os
import time
from datetime import datetime
from typing import Any, Dict, List, Optional, Tuple, cast

from sqlalchemy.orm import Session

from backend.app.features.apikeys.models import ApiKey
from backend.app.features.apikeys.schemas import ApiKeyCreate, ApiKeyUpdate

# Constants for key generation
KEY_PREFIX = "ks"  # Keystone prefix
KEY_ID_LENGTH = 16
KEY_SECRET_LENGTH = 32


def create_api_key(
    db: Session, organization_id: int, user_id: int, key_data: ApiKeyCreate
) -> Tuple[ApiKey, str]:
    """
    Create a new API key for an organization.
    Returns both the API key model and the raw secret (which will not be stored).
    """
    # Generate the API key components
    key_id, secret = generate_api_key()
    key_hash = hash_secret(secret)

    db_api_key = ApiKey(
        key_id=key_id,
        key_hash=key_hash,
        name=key_data.name,
        organization_id=organization_id,
        created_by_id=user_id,
        expires_at=key_data.expires_at,
        created_at=datetime.utcnow(),
        is_active=True,
    )

    # Add to database
    db.add(db_api_key)
    db.commit()
    db.refresh(db_api_key)

    return db_api_key, secret


def generate_api_key() -> Tuple[str, str]:
    """Generate a new API key with ID and secret parts"""
    timestamp = int(time.time())

    # Generate a public ID part (starts with prefix)
    id_random = os.urandom(KEY_ID_LENGTH // 2).hex()  # Each byte becomes 2 hex chars
    key_id = f"{KEY_PREFIX}_{timestamp}_{id_random}"

    # Generate a secret part
    secret = os.urandom(KEY_SECRET_LENGTH).hex()

    return key_id, secret


def hash_secret(secret: str) -> str:
    """Hash the secret part of the API key for storage"""
    # Use SHA-256 for simple hashing - in production, consider using bcrypt or Argon2
    return hashlib.sha256(secret.encode()).hexdigest()


def verify_api_key(db: Session, key_id: str, secret: str) -> Optional[ApiKey]:
    """Verify an API key and return the API key if valid"""
    # Find the API key by ID
    db_api_key = db.query(ApiKey).filter(ApiKey.key_id == key_id).first()

    if not db_api_key:
        return None

    # Check if key is active
    if not db_api_key.is_active:
        return None

    # Check if key has expired
    if db_api_key.expires_at and db_api_key.expires_at < datetime.utcnow():
        return None

    # Verify the secret
    secret_hash = hash_secret(secret)
    if secret_hash != db_api_key.key_hash:
        return None

    # Update last used timestamp - using setattr to handle Column types properly
    db_api_key.last_used_at = datetime.utcnow()
    db.commit()

    return db_api_key


def get_api_key(db: Session, key_id: str) -> Optional[ApiKey]:
    """Get an API key by its ID"""
    return db.query(ApiKey).filter(ApiKey.key_id == key_id).first()


def get_api_key_by_id(db: Session, api_key_id: int) -> Optional[ApiKey]:
    """Get an API key by its database ID"""
    return db.query(ApiKey).filter(ApiKey.id == api_key_id).first()


def get_organization_api_keys(db: Session, organization_id: int) -> List[ApiKey]:
    """Get all API keys for an organization"""
    keys = db.query(ApiKey).filter(ApiKey.organization_id == organization_id).all()
    return cast(List[ApiKey], keys)


def update_api_key(
    db: Session, api_key_id: int, api_key_data: ApiKeyUpdate
) -> Optional[ApiKey]:
    """Update an API key"""
    db_api_key = get_api_key_by_id(db, api_key_id)
    if not db_api_key:
        return None

    # Update fields if provided
    update_data = api_key_data.dict(exclude_unset=True)
    for key, value in update_data.items():
        setattr(db_api_key, key, value)

    db.commit()
    db.refresh(db_api_key)
    return db_api_key


def delete_api_key(db: Session, api_key_id: int) -> bool:
    """Delete an API key"""
    db_api_key = get_api_key_by_id(db, api_key_id)
    if not db_api_key:
        return False

    db.delete(db_api_key)
    db.commit()
    return True


def revoke_api_key(db: Session, api_key_id: int) -> Optional[ApiKey]:
    """Revoke an API key (set is_active to False)"""
    db_api_key = get_api_key_by_id(db, api_key_id)
    if not db_api_key:
        return None

    # Use setattr to properly handle Column types
    db_api_key.is_active = False
    db.commit()
    db.refresh(db_api_key)
    return db_api_key


def verify_api_key_with_org(api_key_str: str, db: Session) -> Optional[Dict[str, Any]]:
    """
    Verify an API key string and return organization info.

    Args:
        api_key_str: The full API key string (format: "ks_<timestamp>_<id>:<secret>")
        db: Database session

    Returns:
        Dict with organization info if valid, None otherwise
    """
    # Split the API key into ID and secret
    parts = api_key_str.split(":")
    if len(parts) != 2:
        return None

    key_id, secret = parts

    # Verify the API key
    api_key = verify_api_key(db, key_id, secret)
    if not api_key:
        return None

    return {
        "api_key": api_key,
        "org_id": str(api_key.organization_id),
        "key_id": api_key.key_id,
    }

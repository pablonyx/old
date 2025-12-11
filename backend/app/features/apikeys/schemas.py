from datetime import datetime
from typing import List, Optional, Union

from pydantic import BaseModel, Field

from backend.app.features.apikeys.models import ApiKey


class ApiKeyBase(BaseModel):
    name: str = Field(..., description="User-friendly name for the API key")
    expires_at: Optional[datetime] = Field(None, description="Optional expiration date")


class ApiKeyCreate(ApiKeyBase):
    """Schema for creating a new API key"""


class ApiKeyRead(ApiKeyBase):
    """Schema for reading an API key (without secret)"""

    id: int
    key_id: str
    organization_id: int
    created_by_id: Optional[int]
    created_at: Union[datetime, None]
    last_used_at: Optional[datetime]
    is_active: bool

    class Config:
        from_attributes = True
        from_attributes = True

    @classmethod
    def from_db(cls, db_api_key: ApiKey) -> "ApiKeyRead":
        return cls(
            id=db_api_key.id,
            key_id=db_api_key.key_id,
            name=db_api_key.name,
            organization_id=db_api_key.organization_id,
            created_by_id=db_api_key.created_by_id,
            created_at=db_api_key.created_at,
            last_used_at=db_api_key.last_used_at,
            is_active=db_api_key.is_active,
            expires_at=db_api_key.expires_at,
        )


class ApiKeyWithSecret(ApiKeyRead):
    """Schema that includes the secret key (only returned once at creation)"""

    secret: str = Field(..., description="Secret API key value (only shown once)")

    @classmethod
    def from_db(cls, db_api_key: ApiKey, secret: str = "") -> "ApiKeyWithSecret":
        return cls(
            id=int(db_api_key.id)
            if hasattr(db_api_key, "id")
            and not isinstance(db_api_key.id, type(ApiKey.id))
            else 0,
            key_id=str(db_api_key.key_id)
            if hasattr(db_api_key, "key_id")
            and not isinstance(db_api_key.key_id, type(ApiKey.key_id))
            else "",
            name=str(db_api_key.name)
            if hasattr(db_api_key, "name")
            and not isinstance(db_api_key.name, type(ApiKey.name))
            else "",
            organization_id=int(db_api_key.organization_id)
            if hasattr(db_api_key, "organization_id")
            and not isinstance(db_api_key.organization_id, type(ApiKey.organization_id))
            else 0,
            created_by_id=int(db_api_key.created_by_id)
            if db_api_key.created_by_id is not None
            and not isinstance(db_api_key.created_by_id, type(ApiKey.created_by_id))
            else None,
            created_at=db_api_key.created_at
            if isinstance(db_api_key.created_at, datetime)
            else None,
            last_used_at=db_api_key.last_used_at
            if isinstance(db_api_key.last_used_at, datetime)
            else None,
            is_active=bool(db_api_key.is_active)
            if hasattr(db_api_key, "is_active")
            and not isinstance(db_api_key.is_active, type(ApiKey.is_active))
            else False,
            expires_at=db_api_key.expires_at
            if hasattr(db_api_key, "expires_at")
            and isinstance(db_api_key.expires_at, datetime)
            else None,
            secret=secret,
        )


class ApiKeyUpdate(BaseModel):
    """Schema for updating an API key"""

    name: Optional[str] = None
    expires_at: Optional[datetime] = None
    is_active: Optional[bool] = None


class ApiKeyList(BaseModel):
    """Schema for listing API keys"""

    items: List[ApiKeyRead]
    total: int

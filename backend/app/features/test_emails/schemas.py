from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, List, Optional

from pydantic import BaseModel, Field


class TestEmailInboxBase(BaseModel):
    inbox_name: str = Field(..., description="Name/identifier for the inbox")
    ttl_hours: int = Field(default=24, description="Time to live in hours")


class TestEmailInboxCreate(TestEmailInboxBase):
    organization_id: int
    custom_email: Optional[str] = Field(
        None, description="Custom email address to use instead of generated one"
    )


class TestEmailInboxRead(TestEmailInboxBase):
    id: int
    organization_id: int
    full_address: str
    is_active: bool
    created_at: datetime
    expires_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class TestEmailAttachmentRead(BaseModel):
    id: int
    filename: Optional[str] = None
    content_type: Optional[str] = None
    size_bytes: Optional[int] = None
    storage_key: str
    created_at: datetime

    class Config:
        from_attributes = True


class TestEmailBase(BaseModel):
    subject: Optional[str] = None
    from_address: Optional[str] = None
    from_name: Optional[str] = None
    to_address: Optional[str] = None
    body_text: Optional[str] = None
    body_html: Optional[str] = None


class TestEmailCreate(TestEmailBase):
    inbox_id: int
    message_id: Optional[str] = None
    headers: Optional[Dict[str, Any]] = None
    attachments: Optional[List[Dict[str, Any]]] = None


class TestEmailRead(TestEmailBase):
    id: int
    inbox_id: int
    message_id: Optional[str] = None
    headers: Optional[Dict[str, Any]] = None
    attachments: Optional[List[Dict[str, Any]]] = None
    received_at: datetime

    class Config:
        from_attributes = True


class TestEmailListResponse(BaseModel):
    emails: List[TestEmailRead]
    total: int
    inbox_name: str
    inbox_address: str


class WebhookEmailData(BaseModel):
    """Schema for incoming webhook email data"""

    to: str
    from_email: str = Field(alias="from")
    subject: Optional[str] = None
    text: Optional[str] = None
    html: Optional[str] = None
    headers: Optional[Dict[str, str]] = None
    attachments: Optional[List[Dict[str, Any]]] = None

    class Config:
        allow_population_by_field_name = True


class EmailFetchRequest(BaseModel):
    """Request schema for fetching emails from runner"""

    inbox: str
    timeout: Optional[int] = Field(default=10000, description="Timeout in milliseconds")
    after_date: Optional[datetime] = None
    limit: Optional[int] = Field(
        default=10, description="Maximum number of emails to return"
    )


class EmailFetchResponse(BaseModel):
    """Response schema for email fetch requests"""

    subject: Optional[str] = None
    text: Optional[str] = None
    html: Optional[str] = None
    from_address: Optional[str] = None
    from_name: Optional[str] = None
    to_address: Optional[str] = None
    received_at: datetime
    headers: Optional[Dict[str, Any]] = None
    message_id: Optional[str] = None

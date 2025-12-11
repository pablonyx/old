from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import TYPE_CHECKING

from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from backend.app.core.db import Base

if TYPE_CHECKING:
    pass


def default_expiry() -> datetime:
    """Default expiry time for test email inboxes (24 hours from now)"""
    return datetime.now(timezone.utc) + timedelta(hours=24)


class TestEmailInbox(Base):
    __tablename__ = "test_email_inboxes"

    id = Column(Integer, primary_key=True, index=True)
    organization_id = Column(
        Integer, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    inbox_name = Column(String(255), nullable=False)
    full_address = Column(String(255), nullable=False, unique=True)
    is_active = Column(Boolean, default=True, nullable=False)
    ttl_hours = Column(Integer, default=24, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    expires_at = Column(DateTime(timezone=True), default=default_expiry)

    # Relationships
    emails = relationship(
        "TestEmail", back_populates="inbox", cascade="all, delete-orphan"
    )
    organization = relationship("Organization")

    __table_args__ = (
        Index("idx_test_email_inboxes_org", "organization_id"),
        Index(
            "idx_test_email_inboxes_org_name",
            "organization_id",
            "inbox_name",
            unique=True,
        ),
    )


class TestEmail(Base):
    __tablename__ = "test_emails"

    id = Column(Integer, primary_key=True, index=True)
    inbox_id = Column(
        Integer, ForeignKey("test_email_inboxes.id", ondelete="CASCADE"), nullable=False
    )
    message_id = Column(String(255), unique=True)
    subject = Column(Text)
    from_address = Column(String(255))
    from_name = Column(String(255))
    to_address = Column(String(255))
    body_text = Column(Text)
    body_html = Column(Text)
    headers = Column(JSONB)
    attachments = Column(JSONB)  # [{filename, content_type, size, storage_key}]
    received_at = Column(DateTime(timezone=True), server_default=func.now())

    # Relationships
    inbox = relationship("TestEmailInbox", back_populates="emails")

    __table_args__ = (
        Index("idx_test_emails_inbox_received", "inbox_id", "received_at"),
    )


class TestEmailAttachment(Base):
    __tablename__ = "test_email_attachments"

    id = Column(Integer, primary_key=True, index=True)
    email_id = Column(
        Integer, ForeignKey("test_emails.id", ondelete="CASCADE"), nullable=False
    )
    filename = Column(String(255))
    content_type = Column(String(100))
    size_bytes = Column(Integer)
    storage_key = Column(String(255), unique=True)  # S3 key or local storage path
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    # Relationships
    email = relationship("TestEmail")

    __table_args__ = (Index("idx_test_email_attachments_email", "email_id"),)

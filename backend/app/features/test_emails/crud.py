from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import List, Optional

from sqlalchemy import desc
from sqlalchemy.orm import Session

from backend.app.core.config import get_settings
from backend.app.features.test_emails.models import (
    TestEmail,
    TestEmailAttachment,
    TestEmailInbox,
)
from backend.app.features.test_emails.schemas import (
    TestEmailCreate,
    TestEmailInboxCreate,
)

settings = get_settings()


def create_test_inbox(
    db: Session,
    inbox_data: TestEmailInboxCreate,
    org_prefix: Optional[str],
) -> TestEmailInbox:
    """Create a new test email inbox"""
    # Determine full email address
    if inbox_data.custom_email:
        full_address = inbox_data.custom_email
    else:
        # Create full email address with organization prefix
        email_domain = settings.EMAIL_TEST_DOMAIN or "keystone-test.com"
        full_address = f"{org_prefix}+{inbox_data.inbox_name}@{email_domain}"

    # Calculate expiry time
    expires_at = datetime.now(timezone.utc) + timedelta(hours=inbox_data.ttl_hours)

    db_inbox = TestEmailInbox(
        organization_id=inbox_data.organization_id,
        inbox_name=inbox_data.inbox_name,
        full_address=full_address,
        ttl_hours=inbox_data.ttl_hours,
        expires_at=expires_at,
        is_active=True,
    )
    db.add(db_inbox)
    db.commit()
    db.refresh(db_inbox)
    return db_inbox


def get_inbox_by_id(db: Session, inbox_id: int) -> Optional[TestEmailInbox]:
    """Get inbox by ID"""
    return db.query(TestEmailInbox).filter(TestEmailInbox.id == inbox_id).first()


def get_inbox_by_name(
    db: Session, org_id: int, inbox_name: str
) -> Optional[TestEmailInbox]:
    """Get inbox by organization and name"""
    return (
        db.query(TestEmailInbox)
        .filter(
            TestEmailInbox.organization_id == org_id,
            TestEmailInbox.inbox_name == inbox_name,
            TestEmailInbox.is_active == True,  # noqa: E712
        )
        .first()
    )


def get_inbox_by_address(db: Session, full_address: str) -> Optional[TestEmailInbox]:
    """Get inbox by full email address"""
    from sqlalchemy import func

    return (
        db.query(TestEmailInbox)
        .filter(
            func.lower(TestEmailInbox.full_address) == full_address.lower(),
            # TestEmailInbox.is_active == True,  # noqa: E712
        )
        .first()
    )


def get_organization_inboxes(db: Session, org_id: int) -> List[TestEmailInbox]:
    """Get all active inboxes for an organization"""
    result = (
        db.query(TestEmailInbox)
        .filter(
            TestEmailInbox.organization_id == org_id,
            TestEmailInbox.is_active == True,  # noqa: E712
            TestEmailInbox.expires_at > datetime.now(timezone.utc),
        )
        .order_by(desc(TestEmailInbox.created_at))
        .all()
    )
    return list(result)


def delete_inbox(db: Session, inbox_id: int, org_id: int) -> bool:
    """Delete an inbox (soft delete by setting is_active = False)"""
    inbox = (
        db.query(TestEmailInbox)
        .filter(
            TestEmailInbox.id == inbox_id,
            TestEmailInbox.organization_id == org_id,
        )
        .first()
    )

    if not inbox:
        return False

    inbox.is_active = False
    db.commit()
    return True


def create_test_email(db: Session, email: TestEmailCreate) -> TestEmail:
    """Create a new test email"""
    db_email = TestEmail(
        inbox_id=email.inbox_id,
        message_id=email.message_id,
        subject=email.subject,
        from_address=email.from_address,
        from_name=email.from_name,
        to_address=email.to_address,
        body_text=email.body_text,
        body_html=email.body_html,
        headers=email.headers,
        attachments=email.attachments,
    )
    db.add(db_email)
    db.commit()
    db.refresh(db_email)
    return db_email


def get_inbox_emails(
    db: Session,
    inbox_id: int,
    limit: int = 10,
    after_date: Optional[datetime] = None,
) -> List[TestEmail]:
    """Get emails for an inbox"""
    query = db.query(TestEmail).filter(TestEmail.inbox_id == inbox_id)

    if after_date:
        query = query.filter(TestEmail.received_at > after_date)

    result = query.order_by(desc(TestEmail.received_at)).limit(limit).all()
    return list(result)


def get_latest_email(db: Session, inbox_id: int) -> Optional[TestEmail]:
    """Get the most recent email for an inbox"""
    return (
        db.query(TestEmail)
        .filter(TestEmail.inbox_id == inbox_id)
        .order_by(desc(TestEmail.received_at))
        .first()
    )


def clear_inbox_emails(db: Session, inbox_id: int, org_id: int) -> int:
    """Delete all emails from an inbox"""
    # Verify inbox belongs to organization
    inbox = (
        db.query(TestEmailInbox)
        .filter(
            TestEmailInbox.id == inbox_id,
            TestEmailInbox.organization_id == org_id,
        )
        .first()
    )

    if not inbox:
        return 0

    # Delete emails
    deleted_count = db.query(TestEmail).filter(TestEmail.inbox_id == inbox_id).delete()

    db.commit()
    return int(deleted_count)


def cleanup_expired_inboxes(db: Session) -> int:
    """Clean up expired inboxes and their emails"""
    now = datetime.now(timezone.utc)

    # Find expired inboxes
    expired_inboxes = (
        db.query(TestEmailInbox)
        .filter(
            TestEmailInbox.expires_at <= now,
            TestEmailInbox.is_active is True,
        )
        .all()
    )

    count = 0
    for inbox in expired_inboxes:
        # Delete associated emails first
        db.query(TestEmail).filter(TestEmail.inbox_id == inbox.id).delete()

        # Delete the inbox
        db.delete(inbox)
        count += 1

    db.commit()
    return count


def get_email_by_id(db: Session, email_id: int) -> Optional[TestEmail]:
    """Get email by ID"""
    return db.query(TestEmail).filter(TestEmail.id == email_id).first()


def create_email_attachment(
    db: Session,
    email_id: int,
    filename: str,
    content_type: str,
    size_bytes: int,
    storage_key: str,
) -> TestEmailAttachment:
    """Create an email attachment record"""
    attachment = TestEmailAttachment(
        email_id=email_id,
        filename=filename,
        content_type=content_type,
        size_bytes=size_bytes,
        storage_key=storage_key,
    )
    db.add(attachment)
    db.commit()
    db.refresh(attachment)
    return attachment

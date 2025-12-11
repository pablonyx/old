from __future__ import annotations

import hashlib
import hmac
import re
import secrets
from datetime import datetime, timedelta, timezone
from typing import List, Optional

import structlog
from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from backend.app.core.config import get_settings
from backend.app.features.organizations import crud as org_crud
from backend.app.features.test_emails import crud as email_crud
from backend.app.features.test_emails.models import TestEmailInbox
from backend.app.features.test_emails.schemas import (
    EmailFetchResponse,
    TestEmailCreate,
    TestEmailInboxCreate,
    TestEmailRead,
    WebhookEmailData,
)

settings = get_settings()
logger = structlog.get_logger(__name__)


def generate_org_prefix(org_name: str) -> str:
    """Generate a unique prefix for an organization"""
    # Create a safe prefix from organization name
    safe_name = re.sub(r"[^a-zA-Z0-9]", "", org_name.lower())[:10]
    if not safe_name:
        safe_name = "org"

    # Add a short hash for uniqueness
    hash_obj = hashlib.md5(org_name.encode())
    hash_short = hash_obj.hexdigest()[:6]

    return f"{safe_name}{hash_short}"


def create_inbox_for_org(
    db: Session, org_id: int, inbox_name: str, ttl_hours: int = 24
) -> TestEmailInbox:
    """Create a test email inbox for an organization"""

    # Get organization details
    organization = org_crud.get_organization(db, org_id)
    if not organization:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Organization not found"
        )

    # Check if inbox name already exists for this org
    existing_inbox = email_crud.get_inbox_by_name(db, org_id, inbox_name)
    if existing_inbox:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Inbox '{inbox_name}' already exists for this organization",
        )

    # Generate organization prefix
    org_prefix = generate_org_prefix(organization.name)

    # Create inbox
    inbox_data = TestEmailInboxCreate(
        organization_id=org_id, inbox_name=inbox_name, ttl_hours=ttl_hours
    )

    return email_crud.create_test_inbox(db, inbox_data, org_prefix)


def create_or_get_inbox_for_org(
    db: Session,
    org_id: int,
    inbox_name: str,
    ttl_hours: int = 24,
    custom_email: Optional[str] = None,
) -> tuple[TestEmailInbox, bool]:
    """Create a test email inbox for an organization or return existing one.

    This is idempotent - if an inbox with the same name already exists,
    it returns the existing inbox. Perfect for test automation that needs
    to be re-runnable.

    Returns:
        Tuple of (inbox, created) where created is True if newly created, False if existing
    """

    # Get organization details
    organization = org_crud.get_organization(db, org_id)
    if not organization:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Organization not found"
        )

    # Determine the full address
    if custom_email:
        # Use the provided custom email - check for existing inbox
        full_address = custom_email
        org_prefix = None

        # Check if any inbox exists with this custom email
        existing_inbox = (
            db.query(TestEmailInbox)
            .filter(TestEmailInbox.full_address == full_address)
            .first()
        )

        if existing_inbox:
            # Found existing inbox - update it for this request
            existing_inbox.is_active = True
            existing_inbox.organization_id = (
                org_id  # Ensure it belongs to the right org
            )
            existing_inbox.inbox_name = inbox_name  # Ensure name is correct
            existing_inbox.expires_at = datetime.now(timezone.utc) + timedelta(
                hours=ttl_hours
            )
            db.commit()
            db.refresh(existing_inbox)

            # Clear any existing emails from the inbox for clean test runs
            email_crud.clear_inbox_emails(db, existing_inbox.id, org_id)
            return existing_inbox, False  # Return existing inbox with created=False
    else:
        # Generate new address with random suffix (always create new for non-custom emails)
        org_prefix = generate_org_prefix(organization.name)
        email_domain = settings.EMAIL_TEST_DOMAIN or "keystone-test.com"
        # Add random 6-character suffix for uniqueness
        random_suffix = secrets.token_hex(3)  # 3 bytes = 6 hex characters
        full_address = f"{org_prefix}+{inbox_name}-{random_suffix}@{email_domain}"

    # No existing inbox found, create new one
    inbox_data = TestEmailInboxCreate(
        organization_id=org_id,
        inbox_name=inbox_name,
        ttl_hours=ttl_hours,
        custom_email=custom_email,
    )

    logger.debug("Creating inbox", inbox_name=inbox_name, org_id=org_id)
    new_inbox = email_crud.create_test_inbox(
        db,
        inbox_data,
        org_prefix,
    )
    return new_inbox, True  # Return new inbox with created=True


def get_inbox_by_name_for_org(
    db: Session, org_id: int, inbox_name: str
) -> Optional[TestEmailInbox]:
    """Get an inbox by name for a specific organization"""
    return email_crud.get_inbox_by_name(db, org_id, inbox_name)


def get_emails_for_inbox(
    db: Session,
    inbox: TestEmailInbox,
    limit: int = 10,
    after_date: Optional[datetime] = None,
) -> List[TestEmailRead]:
    """Get emails for an inbox"""
    emails = email_crud.get_inbox_emails(db, inbox.id, limit, after_date)
    return [TestEmailRead.from_orm(email) for email in emails]


def get_latest_email_for_inbox(
    db: Session, inbox: TestEmailInbox
) -> Optional[EmailFetchResponse]:
    """Get the latest email for an inbox"""
    email = email_crud.get_latest_email(db, inbox.id)
    if not email:
        return None

    return EmailFetchResponse(
        subject=email.subject,
        text=email.body_text,
        html=email.body_html,
        from_address=email.from_address,
        from_name=email.from_name,
        to_address=email.to_address,
        received_at=email.received_at,
        headers=email.headers,
        message_id=email.message_id,
    )


def clear_inbox_for_org(db: Session, org_id: int, inbox_name: str) -> int:
    """Clear all emails from an inbox"""
    inbox = email_crud.get_inbox_by_name(db, org_id, inbox_name)
    if not inbox:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Inbox not found"
        )

    result = email_crud.clear_inbox_emails(db, inbox.id, org_id)
    return int(result)


def delete_inbox_for_org(db: Session, org_id: int, inbox_name: str) -> bool:
    """Delete an inbox for an organization"""
    inbox = email_crud.get_inbox_by_name(db, org_id, inbox_name)
    if not inbox:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Inbox not found"
        )

    result = email_crud.delete_inbox(db, inbox.id, org_id)
    return bool(result)


def process_webhook_email(db: Session, webhook_data: WebhookEmailData) -> bool:
    """Process an incoming email from webhook"""

    logger.info(
        "Starting to process webhook email",
        to=webhook_data.to,
        from_email=webhook_data.from_email,
        subject=webhook_data.subject,
        has_text=bool(webhook_data.text),
        has_html=bool(webhook_data.html),
    )

    # Extract inbox information from the to address
    email_domain = settings.EMAIL_TEST_DOMAIN or "keystone-test.com"
    logger.debug(
        "Checking email domain",
        email_domain=email_domain,
        webhook_to=webhook_data.to,
    )

    if not webhook_data.to or f"@{email_domain}" not in webhook_data.to:
        # Not a test email, ignore
        logger.info(
            "Ignoring email - not for test domain",
            to=webhook_data.to,
            expected_domain=email_domain,
        )
        return False

    # Find the inbox by email address
    logger.debug("Looking up inbox by address", address=webhook_data.to)
    inbox = email_crud.get_inbox_by_address(db, webhook_data.to)
    logger.debug("Inbox lookup result", inbox=inbox)

    if not inbox:
        # Inbox not found or expired, ignore
        logger.warning(
            "Inbox not found for email address",
            to_address=webhook_data.to,
        )
        return False

    logger.info(
        "Found inbox for email",
        inbox_id=inbox.id,
        inbox_name=inbox.inbox_name,
        organization_id=inbox.organization_id,
        is_active=inbox.is_active,
        expires_at=inbox.expires_at,
    )

    # Check if inbox is still active and not expired
    current_time = datetime.now(timezone.utc)
    if not inbox.is_active:
        logger.warning(
            "Inbox is not active, ignoring email",
            inbox_id=inbox.id,
            inbox_name=inbox.inbox_name,
        )
        return False

    if inbox.expires_at and inbox.expires_at <= current_time:
        logger.warning(
            "Inbox has expired, ignoring email",
            inbox_id=inbox.id,
            inbox_name=inbox.inbox_name,
            expires_at=inbox.expires_at,
            current_time=current_time,
        )
        return False

    # Create email record
    logger.info(
        "Creating email record",
        inbox_id=inbox.id,
        subject=webhook_data.subject,
        from_address=webhook_data.from_email,
        to_address=webhook_data.to,
        text_length=len(webhook_data.text or ""),
        html_length=len(webhook_data.html or ""),
    )

    email_data = TestEmailCreate(
        inbox_id=inbox.id,
        subject=webhook_data.subject,
        from_address=webhook_data.from_email,
        to_address=webhook_data.to,
        body_text=webhook_data.text,
        body_html=webhook_data.html,
        headers=webhook_data.headers,
        attachments=webhook_data.attachments,
    )

    try:
        created_email = email_crud.create_test_email(db, email_data)
        logger.info(
            "Successfully created email record",
            email_id=created_email.id,
            inbox_id=inbox.id,
            inbox_name=inbox.inbox_name,
        )
        return True
    except Exception as e:
        logger.error(
            "Failed to create email record",
            inbox_id=inbox.id,
            error=str(e),
            exc_info=True,
        )
        raise


def verify_webhook_signature(body: bytes, signature: str, secret: str) -> bool:
    """Verify webhook signature for security"""
    if not secret:
        # If no secret is configured, skip verification (for development)
        return True

    try:
        # Compute expected signature
        expected_signature = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()

        # Compare signatures
        return hmac.compare_digest(signature, expected_signature)
    except Exception:
        return False


def parse_email_address(full_address: str) -> tuple[str, str]:
    """Parse organization prefix and inbox name from email address"""
    # Format: {org_prefix}+{inbox_name}@{email_domain}
    email_domain = settings.EMAIL_TEST_DOMAIN or "keystone-test.com"
    if f"@{email_domain}" not in full_address:
        raise ValueError("Invalid email domain")

    local_part = full_address.split("@")[0]
    if "+" not in local_part:
        raise ValueError("Invalid email format - missing inbox identifier")

    org_prefix, inbox_name = local_part.split("+", 1)
    return org_prefix, inbox_name


def get_organization_inboxes_service(db: Session, org_id: int) -> List[TestEmailInbox]:
    """Get all active inboxes for an organization"""
    result = email_crud.get_organization_inboxes(db, org_id)
    return list(result)


def cleanup_expired_emails(db: Session) -> int:
    """Clean up expired email inboxes and their emails"""
    result = email_crud.cleanup_expired_inboxes(db)
    return int(result)

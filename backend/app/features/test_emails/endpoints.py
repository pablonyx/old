from __future__ import annotations

import email as email_lib
import json
from email import policy
from typing import Any, Dict, List, Optional

import structlog
from fastapi import APIRouter, Depends, Form, HTTPException, Request, status
from sqlalchemy.orm import Session

from backend.app.core.config import get_settings
from backend.app.db.session import get_db
from backend.app.dependencies import check_org_permission
from backend.app.features.test_emails import crud as email_crud
from backend.app.features.test_emails import service as email_service
from backend.app.features.test_emails.schemas import (
    EmailFetchResponse,
    TestEmailInboxCreate,
    TestEmailInboxRead,
    TestEmailListResponse,
    WebhookEmailData,
)
from backend.app.features.users.models import Role
from backend.app.middleware.runner_auth import verify_runner_api_key

settings = get_settings()
router = APIRouter(tags=["test-emails"])
logger = structlog.get_logger(__name__)


@router.post(
    "/orgs/{org_id}/test-emails/inboxes",
    response_model=TestEmailInboxRead,
    status_code=status.HTTP_201_CREATED,
)
async def create_test_inbox(
    org_id: int,
    inbox_data: TestEmailInboxCreate,
    db: Session = Depends(get_db),
    _: bool = Depends(check_org_permission(Role.member)),  # Members+ can create inboxes
) -> TestEmailInboxRead:
    """Create a new test email inbox"""

    # Override organization_id from path parameter
    inbox_data.organization_id = org_id

    inbox = email_service.create_inbox_for_org(
        db, org_id, inbox_data.inbox_name, inbox_data.ttl_hours
    )

    return TestEmailInboxRead.from_orm(inbox)


@router.get(
    "/orgs/{org_id}/test-emails/inboxes", response_model=List[TestEmailInboxRead]
)
async def list_organization_inboxes(
    org_id: int,
    db: Session = Depends(get_db),
    _: bool = Depends(check_org_permission(Role.member)),  # Members+ can list inboxes
) -> List[TestEmailInboxRead]:
    """List all active test email inboxes for an organization"""

    inboxes = email_service.get_organization_inboxes_service(db, org_id)
    return [TestEmailInboxRead.from_orm(inbox) for inbox in inboxes]


@router.delete(
    "/orgs/{org_id}/test-emails/inboxes/{inbox_name}",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def delete_test_inbox(  # type: ignore[no-untyped-def]
    org_id: int,
    inbox_name: str,
    db: Session = Depends(get_db),
    _: bool = Depends(check_org_permission(Role.member)),  # Members+ can delete inboxes
):
    """Delete a test email inbox"""

    success = email_service.delete_inbox_for_org(db, org_id, inbox_name)
    if not success:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Inbox not found"
        )


@router.get(
    "/orgs/{org_id}/test-emails/{inbox_name}/messages",
    response_model=TestEmailListResponse,
)
async def list_inbox_emails(
    org_id: int,
    inbox_name: str,
    limit: int = 10,
    db: Session = Depends(get_db),
    _: bool = Depends(check_org_permission(Role.member)),  # Members+ can view emails
) -> TestEmailListResponse:
    """List emails in a test inbox"""

    inbox = email_service.get_inbox_by_name_for_org(db, org_id, inbox_name)
    if not inbox:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Inbox not found"
        )

    emails = email_service.get_emails_for_inbox(db, inbox, limit)

    return TestEmailListResponse(
        emails=emails,
        total=len(emails),
        inbox_name=inbox.inbox_name,
        inbox_address=inbox.full_address,
    )


@router.get(
    "/orgs/{org_id}/test-emails/{inbox_name}/latest",
    response_model=EmailFetchResponse,
)
async def get_latest_inbox_email(
    org_id: int,
    inbox_name: str,
    db: Session = Depends(get_db),
    _: bool = Depends(check_org_permission(Role.member)),  # Members+ can view emails
) -> EmailFetchResponse:
    """Get the latest email from a test inbox"""

    inbox = email_service.get_inbox_by_name_for_org(db, org_id, inbox_name)
    if not inbox:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Inbox not found"
        )

    email = email_service.get_latest_email_for_inbox(db, inbox)
    if not email:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="No emails found in inbox"
        )

    return email


@router.delete(
    "/orgs/{org_id}/test-emails/{inbox_name}/messages",
    status_code=status.HTTP_204_NO_CONTENT,
)
async def clear_inbox_emails(  # type: ignore[no-untyped-def]
    org_id: int,
    inbox_name: str,
    db: Session = Depends(get_db),
    _: bool = Depends(check_org_permission(Role.member)),  # Members+ can clear emails
):
    """Clear all emails from a test inbox"""

    email_service.clear_inbox_for_org(db, org_id, inbox_name)
    # Note: We don't return the count to keep the API simple


# Runner API endpoints (authenticated with X-Runner-API-Key)
@router.get(
    "/test-emails/{inbox_name}/latest",
    response_model=EmailFetchResponse,
    dependencies=[Depends(verify_runner_api_key)],
)
async def get_latest_email_for_runner(
    inbox_name: str,
    request: Request,
    db: Session = Depends(get_db),
    org_id: Optional[int] = None,  # Allow optional org_id for better scoping
) -> EmailFetchResponse:
    """Get the latest email from an inbox (for runner use)"""

    # Build query for inbox
    query = db.query(email_crud.TestEmailInbox).filter(
        email_crud.TestEmailInbox.inbox_name == inbox_name,
        email_crud.TestEmailInbox.is_active == True,  # noqa: E712
    )

    # If org_id provided, scope to that organization
    if org_id:
        query = query.filter(email_crud.TestEmailInbox.organization_id == org_id)

    # Get all matching inboxe
    inboxes = query.all()

    if not inboxes:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Inbox '{inbox_name}' not found",
        )

    if len(inboxes) > 1:
        logger.warning(
            "Multiple inboxes found with same name across organizations",
            inbox_name=inbox_name,
            count=len(inboxes),
            org_ids=[inbox.organization_id for inbox in inboxes],
        )

    # For now, use the first inbox found
    # TODO: In production, should enforce org_id parameter
    inbox = inboxes[0]

    email = email_service.get_latest_email_for_inbox(db, inbox)
    if not email:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"No emails found in inbox '{inbox_name}'",
        )

    return email


@router.get(
    "/test-emails/{inbox_name}/messages",
    response_model=List[EmailFetchResponse],
    dependencies=[Depends(verify_runner_api_key)],
)
async def get_inbox_emails_for_runner(
    inbox_name: str,
    limit: int = 10,
    db: Session = Depends(get_db),
    org_id: Optional[int] = None,  # Allow optional org_id for better scoping
) -> List[EmailFetchResponse]:
    """Get emails from an inbox (for runner use)"""

    # Build query for inbox
    query = db.query(email_crud.TestEmailInbox).filter(
        email_crud.TestEmailInbox.inbox_name == inbox_name,
        email_crud.TestEmailInbox.is_active == True,  # noqa: E712
    )

    # If org_id provided, scope to that organization
    if org_id:
        query = query.filter(email_crud.TestEmailInbox.organization_id == org_id)

    # Get all matching inboxes
    inboxes = query.all()

    if not inboxes:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Inbox '{inbox_name}' not found",
        )

    if len(inboxes) > 1:
        logger.warning(
            "Multiple inboxes found with same name across organizations",
            inbox_name=inbox_name,
            count=len(inboxes),
            org_ids=[inbox.organization_id for inbox in inboxes],
        )

    # For now, use the first inbox found
    # TODO: In production, should enforce org_id parameter
    inbox = inboxes[0]

    emails = email_service.get_emails_for_inbox(db, inbox, limit)

    return [
        EmailFetchResponse(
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
        for email in emails
    ]


# Webhook endpoint for receiving emails
@router.post("/webhooks/email/inbound", status_code=status.HTTP_200_OK)
async def receive_email_webhook(
    request: Request,
    db: Session = Depends(get_db),
    # SendGrid sends these as form fields, not JSON
    to: Optional[str] = Form(None),
    from_: Optional[str] = Form(None, alias="from"),
    subject: Optional[str] = Form(None),
    email: Optional[str] = Form(None),  # Full raw email
    envelope: Optional[str] = Form(None),  # JSON string with to/from
    charsets: Optional[str] = Form(None),  # JSON string with charsets
    text: Optional[str] = Form(None),  # Plain text body (sometimes included)
    html: Optional[str] = Form(None),  # HTML body (sometimes included)
) -> Dict[str, str]:
    """Receive incoming email via webhook (e.g., from SendGrid)"""

    # Log the incoming webhook data
    logger.info(
        "Email webhook received",
        to=to,
        from_=from_,
        subject=subject,
        has_email=bool(email),
        envelope=envelope,
    )

    # Parse envelope if provided (contains to/from in JSON)
    envelope_data = {}
    if envelope:
        try:
            envelope_data = json.loads(envelope)
        except json.JSONDecodeError:
            logger.warning("Failed to parse envelope JSON", envelope=envelope)

    # Extract text and HTML from the raw email if not provided as form fields
    extracted_text = text
    extracted_html = html

    if email and not (text or html):
        # Parse the raw email to extract body
        # For now, we'll use a simple approach

        try:
            msg = email_lib.message_from_string(email, policy=policy.default)  # type: ignore[arg-type]

            # Extract plain text and HTML parts
            for part in msg.walk():
                if part.get_content_type() == "text/plain" and not extracted_text:
                    extracted_text = part.get_content()  # type: ignore[attr-defined]
                elif part.get_content_type() == "text/html" and not extracted_html:
                    extracted_html = part.get_content()  # type: ignore[attr-defined]
        except Exception as e:
            logger.warning("Failed to parse raw email", error=str(e))

    # Prepare webhook data in the format expected by the service
    try:
        # Use dict with 'from' key since that's the alias expected by Pydantic
        webhook_dict: Dict[str, Any] = {
            "to": to or envelope_data.get("to", [""])[0]
            if isinstance(envelope_data.get("to"), list)
            else envelope_data.get("to", ""),
            "from": from_
            or envelope_data.get("from", ""),  # Use 'from' as key since it's the alias
            "subject": subject,
            "text": extracted_text,
            "html": extracted_html,
            "headers": {},
            "attachments": None,
        }
        webhook_data = WebhookEmailData(**webhook_dict)
    except Exception as e:
        logger.error("Failed to create webhook data", error=str(e))
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid webhook data: {str(e)}",
        ) from e

    # Verify webhook signature if configured
    # Note: For multipart/form-data, signature verification is more complex
    # and may need to be done differently than for JSON payloads
    # webhook_secret = getattr(settings, "EMAIL_WEBHOOK_SECRET", None)
    # if webhook_secret:
    #     # For now, skip signature verification for multipart/form-data
    #     # In production, you'd need to implement proper verification
    #     logger.info("Skipping signature verification for multipart/form-data")

    # Process the email
    success = email_service.process_webhook_email(db, webhook_data)

    if success:
        return {"status": "processed", "message": "Email received and stored"}
    else:
        return {"status": "ignored", "message": "Email not for test inbox"}


# Runner-specific endpoint for creating test inboxes
@router.post(
    "/runner/test-emails/inboxes",
    response_model=TestEmailInboxRead,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_runner_api_key)],
)
async def create_test_inbox_for_runner(
    inbox_data: TestEmailInboxCreate,
    db: Session = Depends(get_db),
) -> TestEmailInboxRead:
    """Create a new test email inbox (for runner use).

    This endpoint is idempotent - if an inbox with the same name already exists,
    it returns the existing inbox (after clearing any old emails).
    """
    inbox, created = email_service.create_or_get_inbox_for_org(
        db,
        inbox_data.organization_id,
        inbox_data.inbox_name,
        inbox_data.ttl_hours,
        inbox_data.custom_email,
    )

    logger.info(
        "Runner created new test inbox"
        if created
        else "Runner reused existing test inbox",
        org_id=inbox_data.organization_id,
        inbox_name=inbox.inbox_name,
        inbox_address=inbox.full_address,
        created=created,
    )

    return TestEmailInboxRead.from_orm(inbox)

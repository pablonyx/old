from typing import Any, List, Optional

from sqlalchemy.orm import Session

from backend.app.features.integrations.models import (
    EmailRecipient,
    GmailIntegration,
    LinearIntegration,
    SlackIntegration,
)
from backend.app.features.integrations.schemas import (
    EmailRecipientCreate,
    EmailRecipientUpdate,
    GmailIntegrationUpdate,
    LinearIntegrationUpdate,
    SlackIntegrationUpdate,
)
from backend.app.features.organizations.models import Membership
from backend.app.features.users.models import User


def get_integration(db: Session, organization_id: int) -> Optional[GmailIntegration]:
    """Get the Gmail integration for an organization if it exists"""
    return (
        db.query(GmailIntegration)
        .filter(GmailIntegration.organization_id == organization_id)
        .first()
    )


def create_integration(
    db: Session,
    organization_id: int,
    user_id: int,
    primary_email: str,
    enabled: bool = False,
) -> GmailIntegration:
    """Create a new Gmail integration for an organization"""
    integration = GmailIntegration(
        organization_id=organization_id,
        user_id=user_id,
        primary_email=primary_email,
        enabled=enabled,
    )
    db.add(integration)
    db.commit()
    db.refresh(integration)
    return integration


def update_integration(
    db: Session, organization_id: int, update_data: GmailIntegrationUpdate
) -> Optional[GmailIntegration]:
    """Update an existing Gmail integration"""
    integration = get_integration(db, organization_id)
    if not integration:
        return None

    # If user_id is provided, get the email for that user
    if update_data.user_id is not None:
        user = db.query(User).filter(User.id == update_data.user_id).first()
        if user:
            integration.user_id = user.id
            integration.primary_email = user.email

    # Update enabled status if provided
    if update_data.enabled is not None:
        integration.enabled = update_data.enabled

    db.commit()
    db.refresh(integration)
    return integration


def get_or_create(db: Session, organization_id: int) -> Optional[GmailIntegration]:
    """Get the existing integration or create a default disabled one"""
    integration = get_integration(db, organization_id)
    if integration:
        return integration

    # Try to find an admin/owner user in the organization to set as default
    admin_member = (
        db.query(Membership)
        .filter(
            Membership.organization_id == organization_id,
            Membership.role.in_(["admin", "owner"]),
        )
        .first()
    )

    if admin_member:
        user = db.query(User).filter(User.id == admin_member.user_id).first()
        if user:
            return create_integration(db, organization_id, user.id, user.email, False)

    # If no admin/owner found, get any member
    any_member = (
        db.query(Membership)
        .filter(Membership.organization_id == organization_id)
        .first()
    )

    if any_member:
        user = db.query(User).filter(User.id == any_member.user_id).first()
        if user:
            return create_integration(db, organization_id, user.id, user.email, False)

    # If no users at all, we should never reach here in practice
    # But we need to handle it
    return None


def verify_user_in_org(db: Session, user_id: int, organization_id: int) -> bool:
    """Verify that the user is a member of the organization"""
    membership = (
        db.query(Membership)
        .filter(
            Membership.user_id == user_id, Membership.organization_id == organization_id
        )
        .first()
    )
    return membership is not None


def get_primary_email(db: Session, organization_id: int) -> Optional[str]:
    """Get the primary email for an organization's Gmail integration if enabled"""
    integration = get_integration(db, organization_id)
    if integration and integration.enabled:
        email: str = integration.primary_email
        return email
    return None


# Email Recipient CRUD Operations


def get_email_recipient(db: Session, recipient_id: int) -> Optional[EmailRecipient]:
    """Get a specific email recipient by ID"""
    return db.query(EmailRecipient).filter(EmailRecipient.id == recipient_id).first()


def get_email_recipients(
    db: Session, gmail_integration_id: int
) -> List[EmailRecipient]:
    """Get all email recipients for a Gmail integration"""
    result: List[EmailRecipient] = (
        db.query(EmailRecipient)
        .filter(EmailRecipient.gmail_integration_id == gmail_integration_id)
        .all()
    )
    return result


def create_email_recipient(
    db: Session, gmail_integration_id: int, recipient_data: EmailRecipientCreate
) -> EmailRecipient:
    """Create a new email recipient for a Gmail integration"""
    recipient = EmailRecipient(
        gmail_integration_id=gmail_integration_id,
        email=recipient_data.email,
        name=recipient_data.name,
    )
    db.add(recipient)
    db.commit()
    db.refresh(recipient)
    return recipient


def update_email_recipient(
    db: Session, recipient_id: int, update_data: EmailRecipientUpdate
) -> Optional[EmailRecipient]:
    """Update an existing email recipient"""
    recipient = get_email_recipient(db, recipient_id)
    if not recipient:
        return None

    if update_data.email is not None:
        recipient.email = update_data.email

    if update_data.name is not None:
        recipient.name = update_data.name

    db.commit()
    db.refresh(recipient)
    return recipient


def delete_email_recipient(db: Session, recipient_id: int) -> bool:
    """Delete an email recipient"""
    recipient = get_email_recipient(db, recipient_id)
    if not recipient:
        return False

    db.delete(recipient)
    db.commit()
    return True


def get_all_recipient_emails(
    db: Session, organization_id: int
) -> List[tuple[str, str]]:
    """Get all recipient emails and names for an organization's Gmail integration if enabled

    Returns a list of (email, name) tuples
    """
    integration = get_integration(db, organization_id)
    if not integration or not integration.enabled:
        return []

    # Get all recipients for this integration
    recipients = get_email_recipients(db, integration.id)

    # If no recipients configured, fall back to primary email
    if not recipients:
        # Get the user's name for the primary email
        user = db.query(User).filter(User.id == integration.user_id).first()
        if user:
            # Combine first_name and last_name, or use email if names not available
            name = f"{user.first_name or ''} {user.last_name or ''}".strip()
            if not name:
                name = user.email.split("@")[0]  # Use email prefix as name
            return [(integration.primary_email, name)]
        return [(integration.primary_email, "User")]

    return [(r.email, r.name) for r in recipients]


def get_linear_integration(
    db: Session, organization_id: int
) -> Optional[LinearIntegration]:
    """Get the Linear integration for an organization if it exists"""
    return (
        db.query(LinearIntegration)
        .filter(LinearIntegration.organization_id == organization_id)
        .first()
    )


def create_linear_integration(
    db: Session,
    organization_id: int,
    user_id: int,
    workspace_id: str,
    access_token: str,
    refresh_token: Optional[str] = None,
    expires_at: Any = None,
    scopes: Optional[List[str]] = None,
    default_team_id: Optional[str] = None,
    enabled: bool = True,
) -> LinearIntegration:
    """Create a new Linear integration for an organization"""
    integration = LinearIntegration(
        organization_id=organization_id,
        user_id=user_id,
        workspace_id=workspace_id,
        access_token=access_token,
        refresh_token=refresh_token,
        expires_at=expires_at,
        scopes=scopes,
        default_team_id=default_team_id,
        enabled=enabled,
    )
    db.add(integration)
    db.commit()
    db.refresh(integration)
    return integration


def update_linear_integration(
    db: Session, organization_id: int, update_data: LinearIntegrationUpdate
) -> Optional[LinearIntegration]:
    """Update an existing Linear integration"""
    integration = get_linear_integration(db, organization_id)
    if not integration:
        return None

    # Update user_id if provided
    if update_data.user_id is not None:
        integration.user_id = update_data.user_id

    # Update tokens if provided
    if update_data.access_token is not None:
        integration.access_token = update_data.access_token

    if update_data.refresh_token is not None:
        integration.refresh_token = update_data.refresh_token

    if update_data.expires_at is not None:
        integration.expires_at = update_data.expires_at

    if update_data.scopes is not None:
        integration.scopes = update_data.scopes

    # Update default team ID if provided
    if update_data.default_team_id is not None:
        integration.default_team_id = update_data.default_team_id

    # Update enabled status if provided
    if update_data.enabled is not None:
        integration.enabled = update_data.enabled

    db.commit()
    db.refresh(integration)
    return integration


def get_or_create_linear_integration(
    db: Session, organization_id: int
) -> Optional[LinearIntegration]:
    """Get the existing Linear integration (returns None if not configured)"""
    return get_linear_integration(db, organization_id)


def delete_linear_integration(db: Session, organization_id: int) -> bool:
    """Delete the Linear integration for an organization"""
    integration = get_linear_integration(db, organization_id)
    if not integration:
        return False

    db.delete(integration)
    db.commit()
    return True


# Slack Integration CRUD


def get_slack_integration(
    db: Session, organization_id: int
) -> Optional[SlackIntegration]:
    """Get the Slack integration for an organization if it exists"""
    return (
        db.query(SlackIntegration)
        .filter(SlackIntegration.organization_id == organization_id)
        .first()
    )


def create_slack_integration(
    db: Session,
    organization_id: int,
    user_id: int,
    workspace_id: str,
    workspace_name: str,
    team_id: str,
    bot_user_id: str,
    access_token: str,
    notification_type: str = "channel",
    channel_id: Optional[str] = None,
    channel_name: Optional[str] = None,
    user_ids: Optional[List[str]] = None,
    user_names: Optional[List[str]] = None,
    enabled: bool = True,
) -> SlackIntegration:
    """Create a new Slack integration for an organization"""
    integration = SlackIntegration(
        organization_id=organization_id,
        user_id=user_id,
        workspace_id=workspace_id,
        workspace_name=workspace_name,
        team_id=team_id,
        bot_user_id=bot_user_id,
        access_token=access_token,
        notification_type=notification_type,
        channel_id=channel_id,
        channel_name=channel_name,
        user_ids=user_ids,
        user_names=user_names,
        enabled=enabled,
    )
    db.add(integration)
    db.commit()
    db.refresh(integration)
    return integration


def update_slack_integration(
    db: Session, organization_id: int, update_data: SlackIntegrationUpdate
) -> Optional[SlackIntegration]:
    """Update an existing Slack integration"""
    integration = get_slack_integration(db, organization_id)
    if not integration:
        return None

    # Update enabled status if provided
    if update_data.enabled is not None:
        integration.enabled = update_data.enabled

    # Update notification configuration if provided
    if update_data.notification_type is not None:
        integration.notification_type = update_data.notification_type

    if update_data.channel_id is not None:
        integration.channel_id = update_data.channel_id

    if update_data.channel_name is not None:
        integration.channel_name = update_data.channel_name

    if update_data.user_ids is not None:
        integration.user_ids = update_data.user_ids

    if update_data.user_names is not None:
        integration.user_names = update_data.user_names

    db.commit()
    db.refresh(integration)
    return integration


def delete_slack_integration(db: Session, organization_id: int) -> bool:
    """Delete the Slack integration for an organization"""
    integration = get_slack_integration(db, organization_id)
    if not integration:
        return False

    db.delete(integration)
    db.commit()
    return True

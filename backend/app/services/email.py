"""Email service for Keystone."""
import logging
from typing import Optional

import aiohttp

from backend.app.core import settings
from backend.app.features.invites.models import Invite
from backend.app.features.organizations.models import Organization

logger = logging.getLogger(__name__)


class EmailConfig:
    """Email configuration loaded from settings."""

    SENDGRID_API_KEY: Optional[str] = settings.SENDGRID_API_KEY
    FROM_EMAIL: str = settings.EMAIL_FROM_ADDRESS
    WEBAPP_URL: str = settings.APP_URL


async def send_invite_email(invite: Invite, organization: Organization) -> bool:
    """Send an invitation email to join an organization.

    Args:
        invite: The invitation record
        organization: The organization the user is being invited to

    Returns:
        bool: True if email was sent successfully, False otherwise
    """
    if not EmailConfig.SENDGRID_API_KEY:
        logger.warning("No SendGrid API key configured, skipping invite email")
        return False

    accept_url = f"{EmailConfig.WEBAPP_URL}/login?token={invite.token}"

    # Build email content
    email_data = {
        "personalizations": [
            {
                "to": [{"email": invite.email}],
                "subject": f"Invitation to join {organization.name} on Keystone",
            }
        ],
        "from": {"email": EmailConfig.FROM_EMAIL},
        "content": [
            {
                "type": "text/html",
                "value": f"""
                <h2>You've been invited to join {organization.name} on Keystone</h2>
                <p>You've been invited to join the {organization.name} organization on Keystone as a {invite.role.value}.</p>
                <p>Click the button below to accept the invitation:</p>
                <a href="{accept_url}" style="display: inline-block; background-color: #4F46E5; color: white; padding: 10px 20px; text-decoration: none; border-radius: 4px;">
                    Accept Invitation
                </a>
                <p>This invitation will expire in 7 days.</p>
                <p>If you did not expect this invitation, you can safely ignore this email.</p>
                """,
            }
        ],
    }

    # Send email via SendGrid
    try:
        async with aiohttp.ClientSession() as session:
            async with session.post(
                "https://api.sendgrid.com/v3/mail/send",
                json=email_data,
                headers={
                    "Authorization": f"Bearer {EmailConfig.SENDGRID_API_KEY}",
                    "Content-Type": "application/json",
                },
            ) as response:
                if response.status == 202:
                    logger.info(f"Invitation email sent to {invite.email}")
                    return True
                else:
                    response_text = await response.text()
                    logger.error(f"Failed to send invitation email: {response_text}")
                    return False
    except Exception as e:
        logger.exception(f"Error sending invitation email: {str(e)}")
        return False

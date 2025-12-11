from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException, Path
from sqlalchemy.orm import Session

from backend.app.core.db import get_db
from backend.app.dependencies import check_org_permission, get_current_user
from backend.app.features.integrations import crud as gmail_integration
from backend.app.features.integrations import service
from backend.app.features.integrations.oauth import router as oauth_router
from backend.app.features.integrations.oauth import slack_router
from backend.app.features.integrations.schemas import (
    CreateIssueRequest,
    EmailRecipientCreate,
    EmailRecipientRead,
    EmailRecipientUpdate,
    GmailIntegrationCreate,
    GmailIntegrationRead,
    GmailIntegrationUpdate,
    LinearIntegrationCreate,
    LinearIntegrationRead,
    LinearIntegrationUpdate,
    LinearIssueResponse,
    LinearTeamInfo,
    SlackChannelInfo,
    SlackIntegrationCreate,
    SlackIntegrationRead,
    SlackIntegrationUpdate,
    SlackTestNotificationRequest,
    SlackUserInfo,
)
from backend.app.features.users.models import Role, User
from backend.app.features.users.schemas import SessionResponse

router = APIRouter(prefix="/orgs/{org_id}/integrations", tags=["integrations"])

# Include OAuth routes
main_router = APIRouter()
main_router.include_router(router)
main_router.include_router(oauth_router)
main_router.include_router(slack_router)

# Export the main router as 'router' for auto-discovery
router = main_router

# Gmail Integration Endpoints


@main_router.get(
    "/orgs/{org_id}/integrations/gmail",
    response_model=GmailIntegrationRead,
    summary="Get Gmail integration configuration",
    description="Get the Gmail integration configuration for an organization",
    tags=["integrations"],
)
async def get_gmail_integration(
    org_id: int = Path(..., description="Organization ID"),
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    # Just check if user is a member of the org
    _: bool = Depends(check_org_permission()),
) -> GmailIntegrationRead:
    # Get existing integration or create a default one
    integration = gmail_integration.get_or_create(db, org_id)

    if not integration:
        raise HTTPException(
            status_code=404,
            detail=f"No Gmail integration found for organization {org_id}",
        )

    # Convert SQLAlchemy model to Pydantic model
    return GmailIntegrationRead.from_orm(integration)


@main_router.post(
    "/orgs/{org_id}/integrations/gmail",
    response_model=GmailIntegrationRead,
    summary="Create or replace Gmail integration",
    description="Create or replace the Gmail integration configuration for an organization",
    tags=["integrations"],
)
async def create_gmail_integration(
    integration_data: GmailIntegrationCreate = Body(...),
    org_id: int = Path(..., description="Organization ID"),
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    # Ensure user is admin or owner
    _: bool = Depends(check_org_permission(Role.admin)),
) -> GmailIntegrationRead:
    # Override organization_id with the path parameter
    integration_data.organization_id = org_id

    # Verify that the user is a member of the organization
    if not gmail_integration.verify_user_in_org(db, integration_data.user_id, org_id):
        raise HTTPException(
            status_code=422,
            detail="User is not a member of this organization",
        )

    # Get the user's email
    user = db.query(User).filter(User.id == integration_data.user_id).first()
    if not user:
        raise HTTPException(
            status_code=404,
            detail=f"User with ID {integration_data.user_id} not found",
        )

    # Check if integration already exists
    existing = gmail_integration.get_integration(db, org_id)

    if existing:
        # Update existing integration
        update_data = GmailIntegrationUpdate(
            user_id=integration_data.user_id,
            enabled=integration_data.enabled,
        )
        integration = gmail_integration.update_integration(db, org_id, update_data)
    else:
        # Create new integration
        integration = gmail_integration.create_integration(
            db,
            org_id,
            integration_data.user_id,
            user.email,
            integration_data.enabled,
        )

    # Convert SQLAlchemy model to Pydantic model
    return GmailIntegrationRead.from_orm(integration)


@main_router.patch(
    "/orgs/{org_id}/integrations/gmail",
    response_model=GmailIntegrationRead,
    summary="Update Gmail integration",
    description="Update the Gmail integration configuration for an organization",
    tags=["integrations"],
)
async def update_gmail_integration(
    update_data: GmailIntegrationUpdate = Body(...),
    org_id: int = Path(..., description="Organization ID"),
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    # Ensure user is admin or owner
    _: bool = Depends(check_org_permission(Role.admin)),
) -> GmailIntegrationRead:
    # If user_id is provided, verify that the user is a member of the organization
    if update_data.user_id is not None and not gmail_integration.verify_user_in_org(
        db, update_data.user_id, org_id
    ):
        raise HTTPException(
            status_code=422,
            detail="User is not a member of this organization",
        )

    # Update the integration
    integration = gmail_integration.update_integration(db, org_id, update_data)

    if not integration:
        raise HTTPException(
            status_code=404,
            detail=f"No Gmail integration found for organization {org_id}",
        )

    # Convert SQLAlchemy model to Pydantic model
    return GmailIntegrationRead.from_orm(integration)


@main_router.delete(
    "/orgs/{org_id}/integrations/gmail",
    status_code=204,
    summary="Disable Gmail integration",
    description="Disable the Gmail integration for an organization",
    tags=["integrations"],
)
async def disable_gmail_integration(
    org_id: int = Path(..., description="Organization ID"),
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    # Ensure user is admin or owner
    _: bool = Depends(check_org_permission(Role.admin)),
) -> None:
    # Update the integration to disabled
    update_data = GmailIntegrationUpdate(enabled=False)
    integration = gmail_integration.update_integration(db, org_id, update_data)

    if not integration:
        raise HTTPException(
            status_code=404,
            detail=f"No Gmail integration found for organization {org_id}",
        )

    # Return None for 204 response (no content)
    return None


# Email Recipient Endpoints


@main_router.get(
    "/orgs/{org_id}/integrations/gmail/recipients",
    response_model=list[EmailRecipientRead],
    summary="List email recipients",
    description="Get all email recipients for the organization's Gmail integration",
    tags=["integrations"],
)
async def list_email_recipients(
    org_id: int = Path(..., description="Organization ID"),
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    # Just check if user is a member of the org
    _: bool = Depends(check_org_permission()),
) -> list[EmailRecipientRead]:
    # Get the Gmail integration
    integration = gmail_integration.get_integration(db, org_id)
    if not integration:
        raise HTTPException(
            status_code=404,
            detail=f"No Gmail integration found for organization {org_id}",
        )

    # Get all recipients for this integration
    recipients = gmail_integration.get_email_recipients(db, integration.id)

    # Convert to Pydantic models
    return [EmailRecipientRead.from_orm(recipient) for recipient in recipients]


@main_router.post(
    "/orgs/{org_id}/integrations/gmail/recipients",
    response_model=EmailRecipientRead,
    summary="Add email recipient",
    description="Add a new email recipient to the organization's Gmail integration",
    tags=["integrations"],
)
async def add_email_recipient(
    recipient_data: EmailRecipientCreate = Body(...),
    org_id: int = Path(..., description="Organization ID"),
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    # Ensure user is admin or owner
    _: bool = Depends(check_org_permission(Role.admin)),
) -> EmailRecipientRead:
    # Get the Gmail integration
    integration = gmail_integration.get_integration(db, org_id)
    if not integration:
        raise HTTPException(
            status_code=404,
            detail=f"No Gmail integration found for organization {org_id}",
        )

    # Create the recipient
    try:
        recipient = gmail_integration.create_email_recipient(
            db, integration.id, recipient_data
        )
        return EmailRecipientRead.from_orm(recipient)
    except Exception as e:
        # Check if it's a unique constraint violation
        if "uq_integration_email" in str(e):
            raise HTTPException(
                status_code=409,
                detail=f"Recipient with email {recipient_data.email} already exists",
            ) from e
        raise


@main_router.patch(
    "/orgs/{org_id}/integrations/gmail/recipients/{recipient_id}",
    response_model=EmailRecipientRead,
    summary="Update email recipient",
    description="Update an existing email recipient",
    tags=["integrations"],
)
async def update_email_recipient(
    update_data: EmailRecipientUpdate = Body(...),
    org_id: int = Path(..., description="Organization ID"),
    recipient_id: int = Path(..., description="Recipient ID"),
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    # Ensure user is admin or owner
    _: bool = Depends(check_org_permission(Role.admin)),
) -> EmailRecipientRead:
    # Get the recipient
    recipient = gmail_integration.get_email_recipient(db, recipient_id)
    if not recipient:
        raise HTTPException(
            status_code=404,
            detail=f"Email recipient with ID {recipient_id} not found",
        )

    # Verify the recipient belongs to this organization's integration
    integration = gmail_integration.get_integration(db, org_id)
    if not integration or recipient.gmail_integration_id != integration.id:
        raise HTTPException(
            status_code=404,
            detail=f"Email recipient with ID {recipient_id} not found for organization {org_id}",
        )

    # Update the recipient
    updated_recipient = gmail_integration.update_email_recipient(
        db, recipient_id, update_data
    )
    return EmailRecipientRead.from_orm(updated_recipient)


@main_router.delete(
    "/orgs/{org_id}/integrations/gmail/recipients/{recipient_id}",
    status_code=204,
    summary="Delete email recipient",
    description="Delete an email recipient from the organization's Gmail integration",
    tags=["integrations"],
)
async def delete_email_recipient(
    org_id: int = Path(..., description="Organization ID"),
    recipient_id: int = Path(..., description="Recipient ID"),
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    # Ensure user is admin or owner
    _: bool = Depends(check_org_permission(Role.admin)),
) -> None:
    # Get the recipient
    recipient = gmail_integration.get_email_recipient(db, recipient_id)
    if not recipient:
        raise HTTPException(
            status_code=404,
            detail=f"Email recipient with ID {recipient_id} not found",
        )

    # Verify the recipient belongs to this organization's integration
    integration = gmail_integration.get_integration(db, org_id)
    if not integration or recipient.gmail_integration_id != integration.id:
        raise HTTPException(
            status_code=404,
            detail=f"Email recipient with ID {recipient_id} not found for organization {org_id}",
        )

    # Delete the recipient
    deleted = gmail_integration.delete_email_recipient(db, recipient_id)
    if not deleted:
        raise HTTPException(
            status_code=404,
            detail=f"Email recipient with ID {recipient_id} not found",
        )

    return None


# Linear Integration Endpoints


@main_router.get(
    "/orgs/{org_id}/integrations/linear",
    response_model=LinearIntegrationRead,
    summary="Get Linear integration configuration",
    description="Get the Linear integration configuration for an organization",
    tags=["integrations"],
)
async def get_linear_integration(
    org_id: int = Path(..., description="Organization ID"),
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    # Just check if user is a member of the org
    _: bool = Depends(check_org_permission()),
) -> LinearIntegrationRead:
    # Get existing integration
    integration = service.get_linear_integration(org_id, db)

    if not integration:
        raise HTTPException(
            status_code=404,
            detail=f"No Linear integration found for organization {org_id}",
        )

    # Convert SQLAlchemy model to Pydantic model
    return LinearIntegrationRead.from_orm(integration)


@main_router.post(
    "/orgs/{org_id}/integrations/linear",
    response_model=LinearIntegrationRead,
    summary="Create Linear integration",
    description="Create the Linear integration configuration for an organization",
    tags=["integrations"],
)
async def create_linear_integration(
    integration_data: LinearIntegrationCreate = Body(...),
    org_id: int = Path(..., description="Organization ID"),
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    # Ensure user is admin or owner
    _: bool = Depends(check_org_permission(Role.admin)),
) -> LinearIntegrationRead:
    # Override organization_id with the path parameter
    integration_data.organization_id = org_id

    # Check if integration already exists
    existing = service.get_linear_integration(org_id, db)
    if existing:
        raise HTTPException(
            status_code=409,
            detail=f"Linear integration already exists for organization {org_id}",
        )

    try:
        # Create new integration
        integration = service.create_linear_integration(
            org_id=org_id,
            user_id=integration_data.user_id,
            workspace_id=integration_data.workspace_id,
            access_token=integration_data.access_token,
            refresh_token=integration_data.refresh_token,
            expires_at=integration_data.expires_at,
            scopes=integration_data.scopes,
            default_team_id=integration_data.default_team_id,
            enabled=integration_data.enabled,
            db=db,
        )
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e

    # Convert SQLAlchemy model to Pydantic model
    return LinearIntegrationRead.from_orm(integration)


@main_router.patch(
    "/orgs/{org_id}/integrations/linear",
    response_model=LinearIntegrationRead,
    summary="Update Linear integration",
    description="Update the Linear integration configuration for an organization",
    tags=["integrations"],
)
async def update_linear_integration(
    update_data: LinearIntegrationUpdate = Body(...),
    org_id: int = Path(..., description="Organization ID"),
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    # Ensure user is admin or owner
    _: bool = Depends(check_org_permission(Role.admin)),
) -> LinearIntegrationRead:
    try:
        # Update the integration
        integration = service.update_linear_integration(org_id, update_data, db)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e

    if not integration:
        raise HTTPException(
            status_code=404,
            detail=f"No Linear integration found for organization {org_id}",
        )

    # Convert SQLAlchemy model to Pydantic model
    return LinearIntegrationRead.from_orm(integration)


@main_router.delete(
    "/orgs/{org_id}/integrations/linear",
    status_code=204,
    summary="Delete Linear integration",
    description="Delete the Linear integration for an organization",
    tags=["integrations"],
)
async def delete_linear_integration(
    org_id: int = Path(..., description="Organization ID"),
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    # Ensure user is admin or owner
    _: bool = Depends(check_org_permission(Role.admin)),
) -> None:
    # Delete the integration
    deleted = service.delete_linear_integration(org_id, db)

    if not deleted:
        raise HTTPException(
            status_code=404,
            detail=f"No Linear integration found for organization {org_id}",
        )

    # Return None for 204 response (no content)
    return None


# Linear API Endpoints


@main_router.post(
    "/orgs/{org_id}/integrations/linear/issues",
    response_model=LinearIssueResponse,
    summary="Create Linear issue",
    description="Create an issue in Linear using the organization's integration",
    tags=["integrations"],
)
async def create_linear_issue(
    issue_request: CreateIssueRequest = Body(...),
    org_id: int = Path(..., description="Organization ID"),
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    # Just check if user is a member of the org
    _: bool = Depends(check_org_permission()),
) -> LinearIssueResponse:
    try:
        # Create the issue using the service
        issue = await service.create_linear_issue(org_id, issue_request, db)
        return issue
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    except Exception as e:
        raise HTTPException(
            status_code=500, detail=f"Failed to create Linear issue: {str(e)}"
        ) from e


@main_router.get(
    "/orgs/{org_id}/integrations/linear/teams",
    response_model=list[LinearTeamInfo],
    summary="List Linear teams",
    description="Get list of teams available in the connected Linear workspace",
    tags=["integrations"],
)
async def list_linear_teams(
    org_id: int = Path(..., description="Organization ID"),
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    # Just check if user is a member of the org
    _: bool = Depends(check_org_permission()),
) -> list[LinearTeamInfo]:
    try:
        teams = await service.get_linear_teams(org_id, db)
        return [LinearTeamInfo(**team) for team in teams]
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    except Exception as e:
        raise HTTPException(
            status_code=500, detail=f"Failed to list Linear teams: {str(e)}"
        ) from e


# Slack Integration Endpoints


@main_router.get(
    "/orgs/{org_id}/integrations/slack",
    response_model=SlackIntegrationRead,
    summary="Get Slack integration configuration",
    description="Get the Slack integration configuration for an organization",
    tags=["integrations"],
)
async def get_slack_integration(
    org_id: int = Path(..., description="Organization ID"),
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    # Just check if user is a member of the org
    _: bool = Depends(check_org_permission()),
) -> SlackIntegrationRead:
    # Get existing integration
    integration = service.get_slack_integration(org_id, db)

    if not integration:
        raise HTTPException(
            status_code=404,
            detail=f"No Slack integration found for organization {org_id}",
        )

    # Convert SQLAlchemy model to Pydantic model
    return SlackIntegrationRead.from_orm(integration)


@main_router.post(
    "/orgs/{org_id}/integrations/slack",
    response_model=SlackIntegrationRead,
    summary="Create Slack integration",
    description="Create the Slack integration configuration for an organization",
    tags=["integrations"],
)
async def create_slack_integration(
    integration_data: SlackIntegrationCreate = Body(...),
    org_id: int = Path(..., description="Organization ID"),
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    # Ensure user is admin or owner
    _: bool = Depends(check_org_permission(Role.admin)),
) -> SlackIntegrationRead:
    # Override organization_id with the path parameter
    integration_data.organization_id = org_id

    # Check if integration already exists
    existing = service.get_slack_integration(org_id, db)
    if existing:
        raise HTTPException(
            status_code=409,
            detail=f"Slack integration already exists for organization {org_id}",
        )

    try:
        # Create new integration
        integration = service.create_slack_integration(
            org_id=org_id,
            user_id=integration_data.user_id,
            workspace_id=integration_data.workspace_id,
            workspace_name=integration_data.workspace_name,
            team_id=integration_data.team_id,
            bot_user_id=integration_data.bot_user_id,
            access_token=integration_data.access_token,
            notification_type=integration_data.notification_type,
            channel_id=integration_data.channel_id,
            channel_name=integration_data.channel_name,
            user_ids=integration_data.user_ids,
            user_names=integration_data.user_names,
            enabled=integration_data.enabled,
            db=db,
        )
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e

    # Convert SQLAlchemy model to Pydantic model
    return SlackIntegrationRead.from_orm(integration)


@main_router.patch(
    "/orgs/{org_id}/integrations/slack",
    response_model=SlackIntegrationRead,
    summary="Update Slack integration",
    description="Update the Slack integration configuration for an organization",
    tags=["integrations"],
)
async def update_slack_integration(
    update_data: SlackIntegrationUpdate = Body(...),
    org_id: int = Path(..., description="Organization ID"),
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    # Ensure user is admin or owner
    _: bool = Depends(check_org_permission(Role.admin)),
) -> SlackIntegrationRead:
    try:
        # Update the integration
        integration = service.update_slack_integration(org_id, update_data, db)
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e

    if not integration:
        raise HTTPException(
            status_code=404,
            detail=f"No Slack integration found for organization {org_id}",
        )

    # Convert SQLAlchemy model to Pydantic model
    return SlackIntegrationRead.from_orm(integration)


@main_router.delete(
    "/orgs/{org_id}/integrations/slack",
    status_code=204,
    summary="Delete Slack integration",
    description="Delete the Slack integration for an organization",
    tags=["integrations"],
)
async def delete_slack_integration(
    org_id: int = Path(..., description="Organization ID"),
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    # Ensure user is admin or owner
    _: bool = Depends(check_org_permission(Role.admin)),
) -> None:
    # Delete the integration
    deleted = service.delete_slack_integration(org_id, db)

    if not deleted:
        raise HTTPException(
            status_code=404,
            detail=f"No Slack integration found for organization {org_id}",
        )

    # Return None for 204 response (no content)
    return None


# Slack API Endpoints


@main_router.get(
    "/orgs/{org_id}/integrations/slack/channels",
    response_model=list[SlackChannelInfo],
    summary="List Slack channels",
    description="Get list of channels available in the connected Slack workspace",
    tags=["integrations"],
)
async def list_slack_channels(
    org_id: int = Path(..., description="Organization ID"),
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    # Just check if user is a member of the org
    _: bool = Depends(check_org_permission()),
) -> list[SlackChannelInfo]:
    try:
        channels = await service.get_slack_channels(org_id, db)
        return [SlackChannelInfo(**channel) for channel in channels]
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    except Exception as e:
        raise HTTPException(
            status_code=500, detail=f"Failed to list Slack channels: {str(e)}"
        ) from e


@main_router.get(
    "/orgs/{org_id}/integrations/slack/users",
    response_model=list[SlackUserInfo],
    summary="List Slack users",
    description="Get list of users in the connected Slack workspace",
    tags=["integrations"],
)
async def list_slack_users(
    org_id: int = Path(..., description="Organization ID"),
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    # Just check if user is a member of the org
    _: bool = Depends(check_org_permission()),
) -> list[SlackUserInfo]:
    try:
        users = await service.get_slack_users(org_id, db)
        return [SlackUserInfo(**user) for user in users]
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    except Exception as e:
        raise HTTPException(
            status_code=500, detail=f"Failed to list Slack users: {str(e)}"
        ) from e


@main_router.post(
    "/orgs/{org_id}/integrations/slack/test",
    status_code=200,
    summary="Send test Slack notification",
    description="Send a test notification to verify Slack integration is working",
    tags=["integrations"],
)
async def send_test_slack_notification(
    test_request: SlackTestNotificationRequest = Body(...),
    org_id: int = Path(..., description="Organization ID"),
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    # Just check if user is a member of the org
    _: bool = Depends(check_org_permission()),
) -> dict[str, Any]:
    try:
        # Send test notification
        success = await service.send_slack_notification(
            org_id, test_request.message, db=db
        )

        if success:
            return {"message": "Test notification sent successfully"}
        else:
            raise HTTPException(
                status_code=500,
                detail="Failed to send test notification. Please check your configuration.",
            )
    except ValueError as e:
        raise HTTPException(status_code=422, detail=str(e)) from e
    except Exception as e:
        raise HTTPException(
            status_code=500, detail=f"Failed to send test notification: {str(e)}"
        ) from e

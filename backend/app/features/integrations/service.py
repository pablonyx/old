"""
Service layer for integrations feature.
Contains business logic and orchestrates crud operations.
"""
from datetime import datetime
from typing import Any, List, Optional

import httpx
from sqlalchemy.orm import Session

from backend.app.core import settings
from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.features.integrations import crud
from backend.app.features.integrations.models import (
    GmailIntegration,
    LinearIntegration,
    SlackIntegration,
)
from backend.app.features.integrations.schemas import (
    CreateIssueRequest,
    GmailIntegrationUpdate,
    LinearIntegrationUpdate,
    LinearIssueResponse,
    SlackIntegrationUpdate,
)

logger = get_logger(__name__)

# Gmail Integration Services


def get_gmail_integration(org_id: int, db: Session) -> Optional[GmailIntegration]:
    """Get the Gmail integration for an organization."""
    logger.info(
        "Getting Gmail integration", category=LogCategory.INTEGRATION, org_id=org_id
    )
    return crud.get_integration(db, org_id)


def get_or_create_gmail_integration(
    org_id: int, db: Session
) -> Optional[GmailIntegration]:
    """Get Gmail integration or create a default one if it doesn't exist."""
    logger.info(
        "Getting or creating Gmail integration",
        category=LogCategory.INTEGRATION,
        org_id=org_id,
    )
    return crud.get_or_create(db, org_id)


def create_gmail_integration(
    org_id: int,
    user_id: int,
    primary_email: str,
    enabled: bool,
    db: Session,
) -> GmailIntegration:
    """Create a new Gmail integration for an organization."""
    logger.info(
        "Creating Gmail integration",
        category=LogCategory.INTEGRATION,
        org_id=org_id,
        user_id=user_id,
    )
    try:
        # Verify user is in the organization
        if not crud.verify_user_in_org(db, user_id, org_id):
            logger.warning(
                "User is not a member of organization",
                category=LogCategory.INTEGRATION,
                user_id=user_id,
                org_id=org_id,
            )
            raise ValueError("User is not a member of this organization")

        return crud.create_integration(db, org_id, user_id, primary_email, enabled)
    except Exception as e:
        logger.warning(
            "Failed to create Gmail integration",
            category=LogCategory.INTEGRATION,
            error=str(e),
        )
        raise


def update_gmail_integration(
    org_id: int, update_data: GmailIntegrationUpdate, db: Session
) -> Optional[GmailIntegration]:
    """Update an existing Gmail integration."""
    logger.info(
        "Updating Gmail integration", category=LogCategory.INTEGRATION, org_id=org_id
    )

    # If user_id is provided, verify that user is in the organization
    if update_data.user_id is not None:
        if not crud.verify_user_in_org(db, update_data.user_id, org_id):
            logger.warning(
                "User is not a member of organization",
                category=LogCategory.INTEGRATION,
                user_id=update_data.user_id,
                org_id=org_id,
            )
            raise ValueError("User is not a member of this organization")

    try:
        return crud.update_integration(db, org_id, update_data)
    except Exception as e:
        logger.warning(
            "Failed to update Gmail integration",
            category=LogCategory.INTEGRATION,
            error=str(e),
        )
        raise


def disable_gmail_integration(org_id: int, db: Session) -> Optional[GmailIntegration]:
    """Disable a Gmail integration without deleting it."""
    logger.info(
        "Disabling Gmail integration", category=LogCategory.INTEGRATION, org_id=org_id
    )
    update_data = GmailIntegrationUpdate(enabled=False)
    return crud.update_integration(db, org_id, update_data)


# Linear Integration Services


def get_linear_integration(org_id: int, db: Session) -> Optional[LinearIntegration]:
    """Get the Linear integration for an organization."""
    logger.info(
        "Getting Linear integration", category=LogCategory.INTEGRATION, org_id=org_id
    )
    return crud.get_linear_integration(db, org_id)


def get_or_create_linear_integration(
    org_id: int, db: Session
) -> Optional[LinearIntegration]:
    """Get Linear integration (returns None if not configured)."""
    logger.info(
        "Getting Linear integration", category=LogCategory.INTEGRATION, org_id=org_id
    )
    return crud.get_or_create_linear_integration(db, org_id)


def create_linear_integration(
    org_id: int,
    user_id: int,
    workspace_id: str,
    access_token: str,
    db: Session,
    refresh_token: Optional[str] = None,
    expires_at: Optional[datetime] = None,
    scopes: Optional[List[str]] = None,
    default_team_id: Optional[str] = None,
    enabled: bool = True,
) -> LinearIntegration:
    """Create a new Linear integration for an organization."""
    logger.info(
        "Creating Linear integration",
        category=LogCategory.INTEGRATION,
        org_id=org_id,
        user_id=user_id,
    )
    try:
        # Verify user is in the organization
        if not crud.verify_user_in_org(db, user_id, org_id):
            logger.warning(
                "User is not a member of organization",
                category=LogCategory.INTEGRATION,
                user_id=user_id,
                org_id=org_id,
            )
            raise ValueError("User is not a member of this organization")

        return crud.create_linear_integration(
            db,
            org_id,
            user_id,
            workspace_id,
            access_token,
            refresh_token,
            expires_at,
            scopes,
            default_team_id,
            enabled,
        )
    except Exception as e:
        logger.warning(
            "Failed to create Linear integration",
            category=LogCategory.INTEGRATION,
            error=str(e),
        )
        raise


def update_linear_integration(
    org_id: int, update_data: LinearIntegrationUpdate, db: Session
) -> Optional[LinearIntegration]:
    """Update an existing Linear integration."""
    logger.info(
        "Updating Linear integration", category=LogCategory.INTEGRATION, org_id=org_id
    )

    # If user_id is provided, verify that user is in the organization
    if update_data.user_id is not None:
        if not crud.verify_user_in_org(db, update_data.user_id, org_id):
            logger.warning(
                "User is not a member of organization",
                category=LogCategory.INTEGRATION,
                user_id=update_data.user_id,
                org_id=org_id,
            )
            raise ValueError("User is not a member of this organization")

    try:
        return crud.update_linear_integration(db, org_id, update_data)
    except Exception as e:
        logger.warning(
            "Failed to update Linear integration",
            category=LogCategory.INTEGRATION,
            error=str(e),
        )
        raise


def disable_linear_integration(org_id: int, db: Session) -> Optional[LinearIntegration]:
    """Disable a Linear integration without deleting it."""
    logger.info(
        "Disabling Linear integration", category=LogCategory.INTEGRATION, org_id=org_id
    )
    update_data = LinearIntegrationUpdate(enabled=False)
    return crud.update_linear_integration(db, org_id, update_data)


def delete_linear_integration(org_id: int, db: Session) -> bool:
    """Delete a Linear integration completely."""
    logger.info(
        "Deleting Linear integration", category=LogCategory.INTEGRATION, org_id=org_id
    )
    result: bool = crud.delete_linear_integration(db, org_id)
    return result


# Linear API Services

CREATE_ISSUE_MUTATION = """
mutation IssueCreate($title: String!, $description: String, $teamId: String!) {
  issueCreate(input: {
    title: $title,
    description: $description,
    teamId: $teamId
  }) {
    success
    issue { id title url }
  }
}
"""


async def create_linear_issue(
    org_id: int, issue_request: CreateIssueRequest, db: Session
) -> LinearIssueResponse:
    """Create an issue in Linear using the organization's integration."""
    logger.info(
        "Creating Linear issue", category=LogCategory.INTEGRATION, org_id=org_id
    )

    # Get the Linear integration
    integration = get_linear_integration(org_id, db)
    if not integration:
        raise ValueError("No Linear integration found for this organization")

    if not integration.enabled:
        raise ValueError("Linear integration is disabled for this organization")

    # TODO: Decrypt access_token in production
    access_token = integration.access_token

    async with httpx.AsyncClient(timeout=10) as client:
        response = await client.post(
            "https://api.linear.app/graphql",
            json={
                "query": CREATE_ISSUE_MUTATION,
                "variables": {
                    "title": issue_request.title,
                    "description": issue_request.description,
                    "teamId": issue_request.team_id,
                },
            },
            headers={"Authorization": f"Bearer {access_token}"},
        )

        if response.status_code == 429:
            raise ValueError("Rate limit exceeded for Linear API")

        response.raise_for_status()
        data = response.json()

        if "errors" in data:
            raise ValueError(f"Linear API error: {data['errors']}")

        if not data["data"]["issueCreate"]["success"]:
            raise ValueError(f"Failed to create issue: {data}")

        issue_data = data["data"]["issueCreate"]["issue"]
        return LinearIssueResponse(
            id=issue_data["id"], title=issue_data["title"], url=issue_data["url"]
        )


# Linear Teams API

GET_TEAMS_QUERY = """
query Teams {
  teams {
    nodes {
      id
      name
      key
    }
  }
}
"""


async def get_linear_teams(org_id: int, db: Session) -> List[Any]:
    """Get list of teams from Linear workspace."""
    logger.info("Getting Linear teams", category=LogCategory.INTEGRATION, org_id=org_id)

    # Get the Linear integration
    integration = get_linear_integration(org_id, db)
    if not integration:
        raise ValueError("No Linear integration found for this organization")

    if not integration.enabled:
        raise ValueError("Linear integration is disabled for this organization")

    # TODO: Decrypt access_token in production
    access_token = integration.access_token

    async with httpx.AsyncClient(timeout=10) as client:
        response = await client.post(
            "https://api.linear.app/graphql",
            json={"query": GET_TEAMS_QUERY},
            headers={"Authorization": f"Bearer {access_token}"},
        )

        if response.status_code == 429:
            raise ValueError("Rate limit exceeded for Linear API")

        response.raise_for_status()
        data = response.json()

        if "errors" in data:
            raise ValueError(f"Linear API error: {data['errors']}")

        teams = []
        for team in data["data"]["teams"]["nodes"]:
            teams.append({"id": team["id"], "name": team["name"], "key": team["key"]})

        return teams


async def create_linear_issue_from_run(
    org_id: int, run_id: str, issue_request: Any, db: Session
) -> LinearIssueResponse:
    """Create a Linear issue from a failed test run."""
    from backend.app.core import settings
    from backend.app.features.runs.models import Run, StepResult

    logger.info(
        "Creating Linear issue from run",
        category=LogCategory.INTEGRATION,
        run_id=run_id,
        org_id=org_id,
    )

    # Get the run details
    run = db.query(Run).filter(Run.id == run_id, Run.organization_id == org_id).first()
    if not run:
        raise ValueError(f"Run {run_id} not found")

    # Get test details
    test_case = None
    if run.test_version and run.test_version.test_case:
        test_case = run.test_version.test_case

    # Get failed step details
    failed_step = (
        db.query(StepResult)
        .filter(StepResult.run_id == run_id)
        .filter(StepResult.status.in_(["failed", "error"]))
        .order_by(StepResult.order)
        .first()
    )

    # Get the Linear integration
    integration = get_linear_integration(org_id, db)
    if not integration:
        raise ValueError("No Linear integration found for this organization")

    # Determine team ID
    team_id = issue_request.team_id or integration.default_team_id
    if not team_id:
        raise ValueError("No team ID provided and no default team configured")

    # Generate title if not provided
    title = issue_request.title
    if not title:
        test_name = test_case.name if test_case else f"Run {run_id}"
        environment = run.environment.name if run.environment else "Default"
        title = f"[Failed Test] {test_name} - {environment}"

    # Generate description if not provided
    description = issue_request.description
    if not description:
        test_name = test_case.name if test_case else f"Run {run_id}"
        environment = run.environment.name if run.environment else "Default"

        # Build description using the template from the issue
        description_parts = [
            "## Test Failure Details\n",
            f"**Test:** {test_name}",
            f"**Environment:** {environment}",
            f"**Run ID:** {run_id}",
            f"**Failed at:** {run.ended_at or run.started_at or run.created_at}",
        ]

        if failed_step:
            description_parts.extend(
                [
                    "\n### Error Information",
                    f"**Failed Step:** Step {failed_step.order}: {failed_step.description or 'Unknown step'}",
                ]
            )
            if failed_step.error_message:
                description_parts.append(
                    f"**Error Message:**\n{failed_step.error_message}"
                )

        description_parts.extend(
            [
                "\n### Reproduction Steps",
                f"1. View full test run: {settings.FRONTEND_URL}/results/test-runs/{run_id}",
                f"2. Failed at step {failed_step.order if failed_step else 'unknown'}",
            ]
        )

        # Add additional context
        if run.duration_ms:
            duration_sec = run.duration_ms / 1000
            description_parts.append(
                f"\n### Additional Context\n- Duration: {duration_sec:.1f}s"
            )

        description_parts.append(
            f"\n[View Full Test Run]({settings.FRONTEND_URL}/results/test-runs/{run_id})"
        )

        description = "\n".join(description_parts)

    # Create the issue using the existing function
    create_request = CreateIssueRequest(
        title=title, description=description, team_id=team_id
    )

    return await create_linear_issue(org_id, create_request, db)


# Slack Integration Services


def get_slack_integration(org_id: int, db: Session) -> Optional[SlackIntegration]:
    """Get the Slack integration for an organization."""
    logger.info(
        "Getting Slack integration", category=LogCategory.INTEGRATION, org_id=org_id
    )
    return crud.get_slack_integration(db, org_id)


def create_slack_integration(
    org_id: int,
    user_id: int,
    workspace_id: str,
    workspace_name: str,
    team_id: str,
    bot_user_id: str,
    access_token: str,
    db: Session,
    notification_type: str = "channel",
    channel_id: Optional[str] = None,
    channel_name: Optional[str] = None,
    user_ids: Optional[List[str]] = None,
    user_names: Optional[List[str]] = None,
    enabled: bool = True,
) -> SlackIntegration:
    """Create a new Slack integration for an organization."""
    logger.info(
        "Creating Slack integration",
        category=LogCategory.INTEGRATION,
        org_id=org_id,
        user_id=user_id,
    )
    try:
        # Verify user is in the organization
        if not crud.verify_user_in_org(db, user_id, org_id):
            logger.warning(
                "User is not a member of organization",
                category=LogCategory.INTEGRATION,
                user_id=user_id,
                org_id=org_id,
            )
            raise ValueError("User is not a member of this organization")

        return crud.create_slack_integration(
            db,
            org_id,
            user_id,
            workspace_id,
            workspace_name,
            team_id,
            bot_user_id,
            access_token,
            notification_type,
            channel_id,
            channel_name,
            user_ids,
            user_names,
            enabled,
        )
    except Exception as e:
        logger.warning(
            "Failed to create Slack integration",
            category=LogCategory.INTEGRATION,
            error=str(e),
        )
        raise


def update_slack_integration(
    org_id: int, update_data: SlackIntegrationUpdate, db: Session
) -> Optional[SlackIntegration]:
    """Update an existing Slack integration."""
    logger.info(
        "Updating Slack integration", category=LogCategory.INTEGRATION, org_id=org_id
    )

    try:
        return crud.update_slack_integration(db, org_id, update_data)
    except Exception as e:
        logger.warning(
            "Failed to update Slack integration",
            category=LogCategory.INTEGRATION,
            error=str(e),
        )
        raise


def delete_slack_integration(org_id: int, db: Session) -> bool:
    """Delete a Slack integration completely."""
    logger.info(
        "Deleting Slack integration", category=LogCategory.INTEGRATION, org_id=org_id
    )
    result: bool = crud.delete_slack_integration(db, org_id)
    return result


def create_or_update_slack_integration(
    org_id: int,
    user_id: int,
    workspace_id: str,
    workspace_name: str,
    team_id: str,
    bot_user_id: str,
    access_token: str,
    db: Session,
    notification_type: str = "channel",
    channel_id: Optional[str] = None,
    channel_name: Optional[str] = None,
    user_ids: Optional[List[str]] = None,
    user_names: Optional[List[str]] = None,
    enabled: bool = True,
) -> SlackIntegration:
    """Create or update a Slack integration for an organization."""
    logger.info(
        "Creating or updating Slack integration",
        category=LogCategory.INTEGRATION,
        org_id=org_id,
        user_id=user_id,
    )

    # Check if integration already exists
    existing_integration = get_slack_integration(org_id, db)

    if existing_integration:
        logger.info(
            "Updating existing Slack integration",
            category=LogCategory.INTEGRATION,
            org_id=org_id,
        )
        # Delete the existing integration to replace it with new auth
        crud.delete_slack_integration(db, org_id)
        db.commit()

    # Create new integration
    return create_slack_integration(
        org_id=org_id,
        user_id=user_id,
        workspace_id=workspace_id,
        workspace_name=workspace_name,
        team_id=team_id,
        bot_user_id=bot_user_id,
        access_token=access_token,
        db=db,
        notification_type=notification_type,
        channel_id=channel_id,
        channel_name=channel_name,
        user_ids=user_ids,
        user_names=user_names,
        enabled=enabled,
    )


# Slack API Services


async def get_slack_channels(org_id: int, db: Session) -> List[Any]:
    """Get list of channels from Slack workspace."""
    logger.info(
        "Getting Slack channels", category=LogCategory.INTEGRATION, org_id=org_id
    )

    integration = get_slack_integration(org_id, db)
    if not integration:
        raise ValueError("No Slack integration found for this organization")

    if not integration.enabled:
        raise ValueError("Slack integration is disabled for this organization")

    # TODO: Decrypt access_token in production
    access_token = integration.access_token

    async with httpx.AsyncClient(timeout=10) as client:
        response = await client.get(
            "https://slack.com/api/conversations.list",
            headers={"Authorization": f"Bearer {access_token}"},
            params={
                "exclude_archived": True,
                "types": "public_channel,private_channel",
                "limit": 200,
            },
        )

        response.raise_for_status()
        data = response.json()

        if not data.get("ok"):
            raise ValueError(f"Slack API error: {data.get('error', 'Unknown error')}")

        channels = []
        for channel in data.get("channels", []):
            channels.append(
                {
                    "id": channel["id"],
                    "name": channel["name"],
                    "is_private": channel.get("is_private", False),
                    "is_member": channel.get("is_member", False),
                    "num_members": channel.get("num_members", 0),
                }
            )

        return channels


async def get_slack_users(org_id: int, db: Session) -> List[Any]:
    """Get list of users from Slack workspace."""
    logger.info("Getting Slack users", category=LogCategory.INTEGRATION, org_id=org_id)

    integration = get_slack_integration(org_id, db)
    if not integration:
        raise ValueError("No Slack integration found for this organization")

    if not integration.enabled:
        raise ValueError("Slack integration is disabled for this organization")

    # TODO: Decrypt access_token in production
    access_token = integration.access_token

    async with httpx.AsyncClient(timeout=10) as client:
        response = await client.get(
            "https://slack.com/api/users.list",
            headers={"Authorization": f"Bearer {access_token}"},
            params={"limit": 200},
        )

        response.raise_for_status()
        data = response.json()

        if not data.get("ok"):
            raise ValueError(f"Slack API error: {data.get('error', 'Unknown error')}")

        users = []
        for user in data.get("members", []):
            # Skip bots and deleted users
            if user.get("is_bot") or user.get("deleted"):
                continue

            users.append(
                {
                    "id": user["id"],
                    "name": user.get("profile", {}).get("display_name")
                    or user.get("name", ""),
                    "real_name": user.get("profile", {}).get("real_name", ""),
                    "email": user.get("profile", {}).get("email", ""),
                    "is_bot": user.get("is_bot", False),
                }
            )

        return users


async def send_slack_notification(
    org_id: int,
    message: str,
    blocks: Optional[List[Any]] = None,
    db: Optional[Session] = None,
) -> bool:
    """Send a notification to Slack based on organization's configuration."""
    logger.info(
        "Sending Slack notification", category=LogCategory.INTEGRATION, org_id=org_id
    )

    if db is None:
        raise ValueError("Database session is required")

    integration = get_slack_integration(org_id, db)
    if not integration:
        logger.warning(
            "No Slack integration found for organization",
            category=LogCategory.INTEGRATION,
            org_id=org_id,
        )
        return False

    if not integration.enabled:
        logger.info(
            "Slack integration is disabled for organization",
            category=LogCategory.INTEGRATION,
            org_id=org_id,
        )
        return False

    # TODO: Decrypt access_token in production
    access_token = integration.access_token

    async with httpx.AsyncClient(timeout=10) as client:
        # Prepare the base message payload
        payload: dict[str, Any] = {
            "text": message,
        }

        if blocks is not None:
            payload["blocks"] = blocks

        # Send to channel or users based on configuration
        if integration.notification_type == "channel" and integration.channel_id:
            payload["channel"] = integration.channel_id

            response = await client.post(
                "https://slack.com/api/chat.postMessage",
                headers={"Authorization": f"Bearer {access_token}"},
                json=payload,
            )
        elif integration.notification_type == "users" and integration.user_ids:
            # Send DM to each user
            success_count = 0
            for user_id in integration.user_ids:
                payload["channel"] = user_id

                response = await client.post(
                    "https://slack.com/api/chat.postMessage",
                    headers={"Authorization": f"Bearer {access_token}"},
                    json=payload,
                )

                if response.status_code == 200:
                    data = response.json()
                    if data.get("ok"):
                        success_count += 1
                    else:
                        logger.warning(
                            "Failed to send DM to user",
                            category=LogCategory.INTEGRATION,
                            user_id=user_id,
                            error=data.get("error"),
                        )

            return success_count > 0
        else:
            logger.warning(
                "Slack integration has no valid notification target",
                category=LogCategory.INTEGRATION,
                org_id=org_id,
            )
            return False

        response.raise_for_status()
        data = response.json()

        if not data.get("ok"):
            raise ValueError(f"Slack API error: {data.get('error', 'Unknown error')}")

        return True


async def send_test_failure_notification(
    org_id: int,
    test_name: str,
    test_id: str,
    run_id: str,
    error_message: Optional[str] = None,
    failed_step: Optional[str] = None,
    environment: Optional[str] = None,
    db: Optional[Session] = None,
) -> bool:
    """Send a formatted test failure notification to Slack."""
    logger.info(
        "Sending test failure notification",
        category=LogCategory.INTEGRATION,
        run_id=run_id,
    )

    # Build the message blocks
    blocks = [
        {
            "type": "header",
            "text": {
                "type": "plain_text",
                "text": "🚨 Test Failed",
                "emoji": True,
            },
        },
        {
            "type": "section",
            "fields": [
                {"type": "mrkdwn", "text": f"*Test:*\n{test_name}"},
                {
                    "type": "mrkdwn",
                    "text": f"*Environment:*\n{environment or 'Default'}",
                },
            ],
        },
    ]

    if failed_step:
        blocks.append(
            {
                "type": "section",
                "text": {"type": "mrkdwn", "text": f"*Failed Step:*\n{failed_step}"},
            }
        )

    if error_message:
        blocks.append(
            {
                "type": "section",
                "text": {"type": "mrkdwn", "text": f"*Error:*\n```{error_message}```"},
            }
        )

    # Add action buttons
    blocks.append(
        {
            "type": "actions",
            "elements": [
                {
                    "type": "button",
                    "text": {"type": "plain_text", "text": "View Test Run"},
                    "url": f"{settings.FRONTEND_URL}/results/{run_id}",
                    "style": "primary",
                },
                {
                    "type": "button",
                    "text": {"type": "plain_text", "text": "View Test"},
                    "url": f"{settings.FRONTEND_URL}/tests/{test_id}",
                },
            ],
        }
    )

    # Add footer
    blocks.append(
        {
            "type": "context",
            "elements": [
                {"type": "mrkdwn", "text": f"Run ID: `{run_id}` | Powered by Keystone"},
            ],
        }
    )

    # Fallback text for notifications
    fallback_text = (
        f"Test '{test_name}' failed in {environment or 'Default'} environment"
    )
    if error_message:
        fallback_text += f": {error_message}"

    return await send_slack_notification(org_id, fallback_text, blocks, db)

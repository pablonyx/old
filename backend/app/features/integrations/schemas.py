from datetime import datetime
from typing import List, Optional

from pydantic import BaseModel, EmailStr, Field


class GmailIntegrationBase(BaseModel):
    """Base schema for Gmail integration"""

    organization_id: int = Field(..., description="Organization ID")
    enabled: bool = Field(False, description="Whether Gmail notifications are enabled")


class GmailIntegrationCreate(GmailIntegrationBase):
    """Schema for creating a new Gmail integration"""

    user_id: int = Field(
        ..., description="User ID whose email will be used for notifications"
    )
    enabled: bool = Field(True, description="Whether Gmail notifications are enabled")


class GmailIntegrationUpdate(BaseModel):
    """Schema for updating an existing Gmail integration"""

    user_id: Optional[int] = Field(
        None, description="User ID whose email will be used for notifications"
    )
    enabled: Optional[bool] = Field(
        None, description="Whether Gmail notifications are enabled"
    )


class GmailIntegrationRead(GmailIntegrationBase):
    """Schema for reading Gmail integration details"""

    id: int
    user_id: int = Field(
        ..., description="User ID whose email will be used for notifications"
    )
    primary_email: str = Field(..., description="Email address used for notifications")
    recipients: List["EmailRecipientRead"] = Field(
        default_factory=list, description="List of email recipients"
    )
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True
        from_attributes = True


# Email Recipient Schemas


class EmailRecipientBase(BaseModel):
    """Base schema for email recipients"""

    email: EmailStr = Field(..., description="Recipient email address")
    name: str = Field(
        ..., description="Recipient name for personalization", min_length=1
    )


class EmailRecipientCreate(EmailRecipientBase):
    """Schema for creating a new email recipient"""

    pass


class EmailRecipientUpdate(BaseModel):
    """Schema for updating an email recipient"""

    email: Optional[EmailStr] = Field(None, description="Recipient email address")
    name: Optional[str] = Field(
        None, description="Recipient name for personalization", min_length=1
    )


class EmailRecipientRead(EmailRecipientBase):
    """Schema for reading email recipient details"""

    id: int
    gmail_integration_id: int
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


# Linear Integration Schemas


class LinearIntegrationBase(BaseModel):
    """Base schema for Linear integration"""

    organization_id: int = Field(..., description="Organization ID")
    enabled: bool = Field(True, description="Whether Linear integration is enabled")


class LinearIntegrationCreate(LinearIntegrationBase):
    """Schema for creating a new Linear integration"""

    user_id: int = Field(..., description="User ID who authenticated with Linear")
    workspace_id: str = Field(..., description="Linear workspace ID")
    access_token: str = Field(..., description="OAuth access token")
    refresh_token: Optional[str] = Field(None, description="OAuth refresh token")
    expires_at: Optional[datetime] = Field(None, description="Token expiration time")
    scopes: Optional[List[str]] = Field(None, description="OAuth scopes granted")
    default_team_id: Optional[str] = Field(
        None, description="Default Linear team ID for issue creation"
    )


class LinearIntegrationUpdate(BaseModel):
    """Schema for updating an existing Linear integration"""

    user_id: Optional[int] = Field(
        None, description="User ID who authenticated with Linear"
    )
    access_token: Optional[str] = Field(None, description="OAuth access token")
    refresh_token: Optional[str] = Field(None, description="OAuth refresh token")
    expires_at: Optional[datetime] = Field(None, description="Token expiration time")
    scopes: Optional[List[str]] = Field(None, description="OAuth scopes granted")
    default_team_id: Optional[str] = Field(
        None, description="Default Linear team ID for issue creation"
    )
    enabled: Optional[bool] = Field(
        None, description="Whether Linear integration is enabled"
    )


class LinearIntegrationRead(LinearIntegrationBase):
    """Schema for reading Linear integration details"""

    id: int
    user_id: int = Field(..., description="User ID who authenticated with Linear")
    workspace_id: str = Field(..., description="Linear workspace ID")
    expires_at: Optional[datetime] = Field(None, description="Token expiration time")
    scopes: Optional[List[str]] = Field(None, description="OAuth scopes granted")
    default_team_id: Optional[str] = Field(
        None, description="Default Linear team ID for issue creation"
    )
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True
        from_attributes = True


class CreateIssueRequest(BaseModel):
    """Schema for creating a Linear issue"""

    title: str = Field(..., description="Issue title")
    description: Optional[str] = Field(None, description="Issue description")
    team_id: str = Field(..., description="Linear team ID")


class LinearIssueResponse(BaseModel):
    """Schema for Linear issue creation response"""

    id: str = Field(..., description="Linear issue ID")
    title: str = Field(..., description="Issue title")
    url: str = Field(..., description="Issue URL")


class LinearTeamInfo(BaseModel):
    """Schema for Linear team information"""

    id: str = Field(..., description="Team ID")
    name: str = Field(..., description="Team name")
    key: str = Field(..., description="Team key/abbreviation")


class CreateIssueFromRunRequest(BaseModel):
    """Schema for creating a Linear issue from a test run"""

    title: Optional[str] = Field(
        None, description="Issue title (auto-generated if not provided)"
    )
    description: Optional[str] = Field(
        None, description="Issue description (auto-generated if not provided)"
    )
    team_id: Optional[str] = Field(
        None, description="Linear team ID (uses default if not provided)"
    )


# Slack Integration Schemas


class SlackIntegrationBase(BaseModel):
    """Base schema for Slack integration"""

    organization_id: int = Field(..., description="Organization ID")
    enabled: bool = Field(True, description="Whether Slack integration is enabled")


class SlackIntegrationCreate(SlackIntegrationBase):
    """Schema for creating a new Slack integration"""

    user_id: int = Field(..., description="User ID who authenticated with Slack")
    workspace_id: str = Field(..., description="Slack workspace ID")
    workspace_name: str = Field(..., description="Slack workspace name")
    team_id: str = Field(..., description="Slack team ID")
    bot_user_id: str = Field(..., description="Slack bot user ID")
    access_token: str = Field(..., description="OAuth access token")
    notification_type: str = Field(
        "channel", description="Notification type: 'channel' or 'users'"
    )
    channel_id: Optional[str] = Field(None, description="Slack channel ID")
    channel_name: Optional[str] = Field(None, description="Slack channel name")
    user_ids: Optional[List[str]] = Field(
        None, description="Slack user IDs for DM notifications"
    )
    user_names: Optional[List[str]] = Field(
        None, description="Slack user names for display"
    )


class SlackIntegrationUpdate(BaseModel):
    """Schema for updating an existing Slack integration"""

    enabled: Optional[bool] = Field(
        None, description="Whether Slack integration is enabled"
    )
    notification_type: Optional[str] = Field(
        None, description="Notification type: 'channel' or 'users'"
    )
    channel_id: Optional[str] = Field(None, description="Slack channel ID")
    channel_name: Optional[str] = Field(None, description="Slack channel name")
    user_ids: Optional[List[str]] = Field(
        None, description="Slack user IDs for DM notifications"
    )
    user_names: Optional[List[str]] = Field(
        None, description="Slack user names for display"
    )


class SlackIntegrationRead(SlackIntegrationBase):
    """Schema for reading Slack integration details"""

    id: int
    user_id: int = Field(..., description="User ID who authenticated with Slack")
    workspace_id: str = Field(..., description="Slack workspace ID")
    workspace_name: str = Field(..., description="Slack workspace name")
    team_id: str = Field(..., description="Slack team ID")
    bot_user_id: str = Field(..., description="Slack bot user ID")
    notification_type: str = Field(
        ..., description="Notification type: 'channel' or 'users'"
    )
    channel_id: Optional[str] = Field(None, description="Slack channel ID")
    channel_name: Optional[str] = Field(None, description="Slack channel name")
    user_ids: Optional[List[str]] = Field(None, description="Slack user IDs")
    user_names: Optional[List[str]] = Field(None, description="Slack user names")
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True
        from_attributes = True


class SlackChannelInfo(BaseModel):
    """Schema for Slack channel information"""

    id: str = Field(..., description="Channel ID")
    name: str = Field(..., description="Channel name")
    is_private: bool = Field(..., description="Whether channel is private")
    is_member: bool = Field(..., description="Whether bot is a member")
    num_members: Optional[int] = Field(None, description="Number of members")


class SlackUserInfo(BaseModel):
    """Schema for Slack user information"""

    id: str = Field(..., description="User ID")
    name: str = Field(..., description="User display name")
    real_name: Optional[str] = Field(None, description="User real name")
    email: Optional[str] = Field(None, description="User email")
    is_bot: bool = Field(False, description="Whether user is a bot")


class SlackTestNotificationRequest(BaseModel):
    """Schema for sending a test notification"""

    message: Optional[str] = Field(
        "This is a test notification from your Keystone testing platform!",
        description="Test message to send",
    )

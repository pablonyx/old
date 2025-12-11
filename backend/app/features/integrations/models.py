from __future__ import annotations

from sqlalchemy import (
    ARRAY,
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from backend.app.core.db import Base


class GmailIntegration(Base):
    """Gmail notification integration configuration for an organization"""

    __tablename__ = "gmail_integrations"

    id = Column(Integer, primary_key=True)
    organization_id = Column(
        Integer,
        ForeignKey("organizations.id", ondelete="CASCADE"),
        unique=True,
        index=True,
        nullable=False,
    )
    user_id = Column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    primary_email = Column(String, nullable=False)
    enabled = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    # Relationships
    organization = relationship("Organization", back_populates="gmail_integration")
    user = relationship("User")
    recipients = relationship(
        "EmailRecipient",
        back_populates="gmail_integration",
        cascade="all, delete-orphan",
        lazy="selectin",
    )

    def __repr__(self) -> str:
        return f"<GmailIntegration id={self.id} org_id={self.organization_id} email={self.primary_email}>"


class EmailRecipient(Base):
    """Email recipient for Gmail integration notifications"""

    __tablename__ = "email_recipients"
    __table_args__ = (
        UniqueConstraint("gmail_integration_id", "email", name="uq_integration_email"),
    )

    id = Column(Integer, primary_key=True)
    gmail_integration_id = Column(
        Integer,
        ForeignKey("gmail_integrations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    email = Column(String, nullable=False)
    name = Column(String, nullable=False)  # Recipient name for personalization
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    # Relationships
    gmail_integration = relationship("GmailIntegration", back_populates="recipients")

    def __repr__(self) -> str:
        return f"<EmailRecipient id={self.id} email={self.email} name={self.name}>"


class LinearIntegration(Base):
    """Linear integration configuration for an organization"""

    __tablename__ = "linear_integrations"

    id = Column(Integer, primary_key=True)
    organization_id = Column(
        Integer,
        ForeignKey("organizations.id", ondelete="CASCADE"),
        unique=True,
        index=True,
        nullable=False,
    )
    user_id = Column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    workspace_id = Column(String, nullable=False, index=True)
    access_token = Column(Text, nullable=False)  # encrypted at rest
    refresh_token = Column(Text, nullable=True)  # encrypted at rest
    expires_at = Column(DateTime(timezone=True), nullable=True)
    scopes = Column(ARRAY(String), nullable=True)  # type: ignore[var-annotated]
    default_team_id = Column(
        String, nullable=True
    )  # Default Linear team for issue creation
    enabled = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    # Relationships
    organization = relationship("Organization", back_populates="linear_integration")
    user = relationship("User")

    def __repr__(self) -> str:
        return f"<LinearIntegration id={self.id} org_id={self.organization_id} workspace_id={self.workspace_id}>"


class SlackIntegration(Base):
    """Slack integration configuration for an organization"""

    __tablename__ = "slack_integrations"

    id = Column(Integer, primary_key=True)
    organization_id = Column(
        Integer,
        ForeignKey("organizations.id", ondelete="CASCADE"),
        unique=True,
        index=True,
        nullable=False,
    )
    user_id = Column(
        Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    # Slack workspace details
    workspace_id = Column(String, nullable=False, index=True)
    workspace_name = Column(String, nullable=False)
    team_id = Column(String, nullable=False)
    bot_user_id = Column(String, nullable=False)  # Bot's user ID in Slack

    # OAuth tokens
    access_token = Column(Text, nullable=False)  # encrypted at rest

    # Notification configuration
    notification_type = Column(
        String, default="channel", nullable=False
    )  # 'channel' or 'users'
    channel_id = Column(String, nullable=True)  # If notification_type is 'channel'
    channel_name = Column(String, nullable=True)  # For display purposes
    user_ids = Column(ARRAY(String), nullable=True)  # type: ignore[var-annotated]  # If notification_type is 'users'
    user_names = Column(ARRAY(String), nullable=True)  # type: ignore[var-annotated]  # For display purposes

    enabled = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

    # Relationships
    organization = relationship("Organization", back_populates="slack_integration")
    user = relationship("User")

    def __repr__(self) -> str:
        return f"<SlackIntegration id={self.id} org_id={self.organization_id} workspace={self.workspace_name}>"

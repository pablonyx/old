"""Models for AI chat feature."""

import enum
from datetime import datetime
from typing import Optional

from sqlalchemy import JSON, Column, DateTime, Enum, ForeignKey, Integer, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from backend.app.core.db import Base


class ChatSessionStatus(str, enum.Enum):
    """Status of a chat session."""

    ACTIVE = "active"
    COMPLETED = "completed"
    FAILED = "failed"
    CANCELLED = "cancelled"


class ChatSession(Base):
    """AI chat session model."""

    __tablename__ = "chat_sessions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    job_id: Mapped[str] = mapped_column(
        String(100), unique=True, index=True, nullable=False
    )
    studio_session_id: Mapped[str] = mapped_column(String(255), nullable=False)
    test_id: Mapped[Optional[int]] = mapped_column(
        Integer, ForeignKey("test_cases.id"), nullable=True
    )
    user_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("users.id"), nullable=False
    )
    organization_id: Mapped[int] = mapped_column(
        Integer, ForeignKey("organizations.id"), nullable=False
    )

    status: Mapped[ChatSessionStatus] = mapped_column(
        Enum(ChatSessionStatus), default=ChatSessionStatus.ACTIVE
    )

    # Conversation state
    conversation_history = Column(JSON, default=list)
    agent_state = Column(JSON, default=dict)
    steps_created = Column(JSON, default=list)

    # Metadata
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)
    completed_at = Column(DateTime, nullable=True)

    # Token usage tracking
    total_tokens_used = Column(Integer, default=0)
    total_cost_usd = Column(Integer, default=0)  # in cents

    # Relationships
    test = relationship("TestCase", backref="chat_sessions")
    user = relationship("User", backref="chat_sessions")
    organization = relationship("Organization", backref="chat_sessions")

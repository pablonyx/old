from __future__ import annotations

import uuid
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import Column, DateTime, Enum, ForeignKey, Integer, String
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from backend.app.core.db import Base
from backend.app.features.users.models import Role


def _gen_token() -> str:
    return str(uuid.uuid4())


def _default_expiry() -> datetime:
    return datetime.utcnow() + timedelta(days=7)


class Invite(Base):
    __tablename__ = "invites"

    id = Column(Integer, primary_key=True, index=True)
    organization_id = Column(
        Integer, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    email = Column(String, nullable=False)
    role: Any = Column(Enum(Role), default=Role.member, nullable=False)
    token = Column(String, default=_gen_token, unique=True, nullable=False)
    expires_at = Column(
        DateTime(timezone=True), default=_default_expiry, nullable=False
    )
    accepted_at = Column(DateTime(timezone=True))
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    organization = relationship("Organization", back_populates="invites")

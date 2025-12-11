from __future__ import annotations

import enum
from typing import Any

from sqlalchemy import (
    Column,
    DateTime,
    Enum,
    ForeignKey,
    Integer,
    String,
)
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from backend.app.core.db import Base


class Role(enum.Enum):
    owner = "owner"
    admin = "admin"
    member = "member"


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String, unique=True, index=True, nullable=False)
    first_name = Column(String)
    last_name = Column(String)
    profile_picture_url = Column(String)
    workos_id = Column(String, unique=True, index=True)
    default_org_id = Column(Integer, ForeignKey("organizations.id"))
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    default_org = relationship("Organization", foreign_keys=[default_org_id])
    organizations = relationship(
        "Membership", back_populates="user", cascade="all, delete"
    )
    runs = relationship("Run", back_populates="user")
    draft_tests = relationship("DraftTest", back_populates="created_by")
    role: Any = Column(Enum(Role), default=Role.member, nullable=False)

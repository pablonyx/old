from __future__ import annotations

from sqlalchemy import (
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


class Environment(Base):
    """
    One per deploy target: staging, prod‑EU, preview‑from‑CI etc.
    All secrets/vars encrypted in `variables_ciphertext`.
    """

    __tablename__ = "environments"
    __table_args__ = (
        UniqueConstraint("organization_id", "name", name="uix_env_org_name"),
    )

    id = Column(Integer, primary_key=True)
    organization_id = Column(
        Integer, ForeignKey("organizations.id", ondelete="CASCADE"), index=True
    )
    name = Column(String, nullable=False)
    base_url = Column(String, nullable=False)
    variables_ciphertext = Column(Text, nullable=True)  # decrypts with KMS
    created_by = Column(Integer, ForeignKey("users.id"))
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    organization = relationship("Organization", back_populates="environments")
    creator = relationship("User")

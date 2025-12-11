from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String
from sqlalchemy.orm import relationship

from backend.app.core.db import Base


class ApiKey(Base):
    """API Keys for programmatic access"""

    __tablename__ = "api_keys"

    id = Column(Integer, primary_key=True, index=True)
    key_id = Column(
        String, index=True, unique=True, nullable=False
    )  # Public identifier (e.g., "ks_1234")
    key_hash = Column(String, nullable=False)  # Hashed secret key
    name = Column(String, nullable=False)  # User-provided name
    organization_id = Column(
        Integer, ForeignKey("organizations.id", ondelete="CASCADE"), nullable=False
    )
    created_by_id = Column(
        Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    last_used_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow, nullable=False)
    expires_at = Column(DateTime, nullable=True)  # Optional expirations
    is_active = Column(Boolean, default=True, nullable=False)

    # Relationships
    organization = relationship("Organization", back_populates="api_keys")
    created_by = relationship("User")

    def __repr__(self) -> str:
        return (
            f"<ApiKey id={self.id} key_id={self.key_id} org_id={self.organization_id}>"
        )

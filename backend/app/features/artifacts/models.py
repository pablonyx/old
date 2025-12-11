from __future__ import annotations

from typing import Any

from sqlalchemy import Column, DateTime, Enum, ForeignKey, Integer, String
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func

from backend.app.core.db import Base


class Artifact(Base):
    __tablename__ = "artifacts"

    id = Column(Integer, primary_key=True)
    run_id = Column(String, ForeignKey("runs.id", ondelete="CASCADE"), index=True)
    type: Any = Column(
        Enum("video", "trace", "log", "screenshot", name="artifact_type")
    )
    s3_key = Column(String, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    run = relationship("Run", back_populates="artifacts")

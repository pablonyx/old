import uuid
from datetime import datetime

from sqlalchemy import BigInteger, Column, DateTime, ForeignKey, Index, Integer, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship

from backend.app.core.db import Base


class FileLibrary(Base):
    __tablename__ = "file_library"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    organization_id = Column(Integer, ForeignKey("organizations.id"), nullable=False)
    file_name = Column(String(255), nullable=False)
    display_name = Column(String(255), nullable=False)
    s3_key = Column(String(500), nullable=False, unique=True)
    content_type = Column(String(100))
    size_bytes = Column(BigInteger, nullable=False)
    checksum = Column(String(64))
    uploaded_by = Column(Integer, ForeignKey("users.id"))
    created_at = Column(DateTime, default=datetime.utcnow)
    updated_at = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

    # Relationships
    references = relationship(
        "FileReference", back_populates="file", cascade="all, delete-orphan"
    )

    __table_args__ = (Index("idx_file_library_org", "organization_id"),)


class FileReference(Base):
    __tablename__ = "file_references"

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    file_id = Column(
        UUID(as_uuid=True),
        ForeignKey("file_library.id", ondelete="RESTRICT"),
        nullable=False,
    )
    test_id = Column(
        Integer, ForeignKey("test_cases.id", ondelete="CASCADE"), nullable=False
    )
    step_id = Column(UUID(as_uuid=True), nullable=False)
    created_at = Column(DateTime, default=datetime.utcnow)

    # Relationships
    file = relationship("FileLibrary", back_populates="references")
    test_case = relationship("TestCase", back_populates="file_references")

    __table_args__ = (
        Index("idx_file_references_file", "file_id"),
        Index("idx_file_references_test", "test_id"),
    )

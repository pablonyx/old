"""
Organizational-level scenario tables that can be reused across tests.
"""
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import relationship

from backend.app.core.db import Base


class ScenarioTable(Base):
    """Organization-level scenario table for data-driven testing."""

    __tablename__ = "scenario_tables"

    id = Column(Integer, primary_key=True, index=True)
    organization_id = Column(Integer, ForeignKey("organizations.id"), nullable=False)
    name = Column(String(255), nullable=False)
    description = Column(Text, nullable=True)

    # Column definitions
    columns = Column(
        JSONB,
        nullable=False,
        default=list,
        comment='[{"name": "URL", "type": "string", "description": "Page URL", "required": true}]',
    )

    # Scenario data rows
    scenarios = Column(
        JSONB,
        nullable=False,
        default=list,
        comment='[{"id": "1", "enabled": true, "name": "Scenario 1", "data": {"URL": "https://example.com"}}]',
    )

    # AI generation metadata
    generation_metadata = Column(
        JSONB,
        nullable=True,
        comment='{"last_generated_at": "2024-01-01T00:00:00Z", "generated_rows": [0, 1, 2], "column_prompts": {"col1": "dog breed"}}',
    )

    # Metadata
    created_at = Column(DateTime(timezone=True), server_default=func.now())
    updated_at = Column(DateTime(timezone=True), onupdate=func.now())
    created_by = Column(Integer, ForeignKey("users.id"), nullable=True)

    # Relationships
    organization = relationship("Organization", back_populates="scenario_tables")
    test_scenario_links = relationship(
        "TestScenarioTableLink",
        back_populates="scenario_table",
        cascade="all, delete-orphan",
    )
    created_by_user = relationship("User", foreign_keys=[created_by])


class TestScenarioTableLink(Base):
    """Links tests to scenario tables."""

    __tablename__ = "test_scenario_table_links"

    id = Column(Integer, primary_key=True, index=True)
    test_id = Column(
        Integer, ForeignKey("test_cases.id", ondelete="CASCADE"), nullable=False
    )
    scenario_table_id = Column(
        Integer, ForeignKey("scenario_tables.id", ondelete="CASCADE"), nullable=False
    )

    # Whether this scenario table is active for the test
    enabled = Column(Boolean, default=True, nullable=False)

    # Timestamps
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    # Relationships
    test = relationship("TestCase", back_populates="scenario_table_links")
    scenario_table = relationship("ScenarioTable", back_populates="test_scenario_links")

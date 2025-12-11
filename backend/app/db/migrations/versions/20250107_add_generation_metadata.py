"""Add generation_metadata to scenario_tables

Revision ID: add_generation_metadata
Revises: 20250614_add_scenario_table_fields
Create Date: 2025-01-07

"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision = "add_generation_metadata"
down_revision = "a5cc1eb79fd4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Add generation_metadata column to scenario_tables
    op.add_column(
        "scenario_tables",
        sa.Column(
            "generation_metadata",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=True,
            comment='{"last_generated_at": "2024-01-01T00:00:00Z", "generated_rows": [0, 1, 2], "column_prompts": {"col1": "dog breed"}}',
        ),
    )


def downgrade() -> None:
    # Remove generation_metadata column
    op.drop_column("scenario_tables", "generation_metadata")

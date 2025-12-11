"""Add scenario table fields to test_cases

Revision ID: add_scenario_tables
Revises: suite_centric_001
Create Date: 2025-06-14

"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision = "add_scenario_tables"
down_revision = "suite_centric_001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Add scenario table fields to test_cases
    op.add_column(
        "test_cases",
        sa.Column(
            "scenario_table_enabled",
            sa.Boolean(),
            nullable=False,
            server_default="false",
        ),
    )
    op.add_column(
        "test_cases",
        sa.Column(
            "scenario_table_columns",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=True,
        ),
    )
    op.add_column(
        "test_cases",
        sa.Column(
            "scenario_table_data",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=True,
        ),
    )

    # Add scenario tracking fields to runs
    op.add_column("runs", sa.Column("scenario_index", sa.Integer(), nullable=True))
    op.add_column("runs", sa.Column("scenario_name", sa.String(), nullable=True))
    op.add_column(
        "runs",
        sa.Column(
            "scenario_data", postgresql.JSONB(astext_type=sa.Text()), nullable=True
        ),
    )


def downgrade() -> None:
    # Remove scenario tracking fields from runs
    op.drop_column("runs", "scenario_data")
    op.drop_column("runs", "scenario_name")
    op.drop_column("runs", "scenario_index")

    # Remove scenario table fields from test_cases
    op.drop_column("test_cases", "scenario_table_data")
    op.drop_column("test_cases", "scenario_table_columns")
    op.drop_column("test_cases", "scenario_table_enabled")

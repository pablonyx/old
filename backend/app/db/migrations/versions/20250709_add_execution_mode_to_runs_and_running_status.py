"""add execution mode to runs and running step status

Revision ID: b1c2d3e4f5g6
Revises: a5cc1eb79fd4
Create Date: 2025-07-09 05:00:00.000000+00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "b1c2d3e4f5g6"
down_revision: Union[str, None] = "a5cc1eb79fd4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Add execution_mode to runs table."""

    # Add execution_mode column to runs table
    op.add_column(
        "runs",
        sa.Column(
            "execution_mode",
            sa.String(length=20),
            nullable=True,
        ),
    )

    # Note: RUNNING status already exists in StepStatus enum in code,
    # so we don't need to add it to the database enum


def downgrade() -> None:
    """Remove execution_mode from runs."""

    # Drop execution_mode column from runs
    op.drop_column("runs", "execution_mode")

"""add agent reasoning fields to step results

Revision ID: f80a37c1eda8
Revises: 12ac60ef7d74
Create Date: 2025-07-15 22:25:24.882580+00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "f80a37c1eda8"
down_revision: Union[str, None] = "12ac60ef7d74"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # Add agent reasoning fields to step_results table
    op.add_column(
        "step_results", sa.Column("agent_reasoning", sa.Text(), nullable=True)
    )
    op.add_column(
        "step_results",
        sa.Column(
            "is_nl_generated", sa.Boolean(), nullable=False, server_default="false"
        ),
    )
    op.add_column(
        "step_results", sa.Column("iteration_number", sa.Integer(), nullable=True)
    )


def downgrade() -> None:
    """Downgrade schema."""
    # Remove agent reasoning fields from step_results table
    op.drop_column("step_results", "iteration_number")
    op.drop_column("step_results", "is_nl_generated")
    op.drop_column("step_results", "agent_reasoning")

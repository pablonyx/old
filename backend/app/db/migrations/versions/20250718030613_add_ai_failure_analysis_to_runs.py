"""add ai failure analysis to runs

Revision ID: 5e250640e8a3
Revises: f80a37c1eda8
Create Date: 2025-07-18 03:06:13.506279+00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "5e250640e8a3"
down_revision: Union[str, None] = "f80a37c1eda8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # Add ai_failure_analysis column to runs table
    op.add_column("runs", sa.Column("ai_failure_analysis", sa.JSON(), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    # Remove ai_failure_analysis column from runs table
    op.drop_column("runs", "ai_failure_analysis")

"""add metadata to scout runs

Revision ID: 27988a4c4c0f
Revises: 92b6f7102810
Create Date: 2025-07-11 18:40:58.956269+00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "27988a4c4c0f"
down_revision: Union[str, None] = "92b6f7102810"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # Add metadata column to scout_runs table for storing auth module info
    op.add_column("scout_runs", sa.Column("metadata", sa.JSON(), nullable=True))

    # Add metadata column to swarm_jobs table for storing auth module info
    op.add_column("swarm_jobs", sa.Column("metadata", sa.JSON(), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    # Remove metadata columns
    op.drop_column("swarm_jobs", "metadata")
    op.drop_column("scout_runs", "metadata")

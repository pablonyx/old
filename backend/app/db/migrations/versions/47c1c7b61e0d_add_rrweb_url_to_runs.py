"""add_rrweb_url_to_runs

Revision ID: 47c1c7b61e0d
Revises: 20250617014637
Create Date: 2025-06-17 23:07:00.000000+00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "47c1c7b61e0d"
down_revision: Union[str, None] = "d9e018cca332"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Add rrweb_url column to runs table for storing rrweb recording data URL."""
    op.add_column("runs", sa.Column("rrweb_url", sa.String(), nullable=True))


def downgrade() -> None:
    """Remove rrweb_url column from runs table."""
    op.drop_column("runs", "rrweb_url")

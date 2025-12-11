"""Add url_path to UserFlow

Revision ID: add_url_path_001
Revises:
Create Date: 2024-01-01 00:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "add_url_path_001"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Add url_path column to user_flows table
    op.add_column("user_flows", sa.Column("url_path", sa.Text(), nullable=True))

    # Update existing rows with a default value
    op.execute("UPDATE user_flows SET url_path = '/' WHERE url_path IS NULL")

    # Make column non-nullable
    op.alter_column("user_flows", "url_path", nullable=False)


def downgrade() -> None:
    # Remove url_path column
    op.drop_column("user_flows", "url_path")

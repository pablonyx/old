"""add file associations to user flows

Revision ID: a7255ff9e0f8
Revises: 27988a4c4c0f
Create Date: 2025-07-11 18:47:45.545314+00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a7255ff9e0f8"
down_revision: Union[str, None] = "27988a4c4c0f"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # Add file_ids to user_flows for storing associated files
    op.add_column("user_flows", sa.Column("file_ids", sa.JSON(), nullable=True))

    # Add related_file_context to user_flows for storing file content/analysis
    op.add_column(
        "user_flows", sa.Column("related_file_context", sa.Text(), nullable=True)
    )


def downgrade() -> None:
    """Downgrade schema."""
    # Remove columns
    op.drop_column("user_flows", "related_file_context")
    op.drop_column("user_flows", "file_ids")

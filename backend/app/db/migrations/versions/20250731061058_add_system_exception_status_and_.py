"""Add system_exception status and platform error fields

Revision ID: 37b51b79276c
Revises: ba47479da7ca
Create Date: 2025-07-31 06:10:58.706243+00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "37b51b79276c"
down_revision: Union[str, None] = "ba47479da7ca"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # Add new value to runstatus enum
    op.execute("ALTER TYPE runstatus ADD VALUE IF NOT EXISTS 'system_exception'")

    # Add platform_error columns to runs table
    op.add_column("runs", sa.Column("platform_error", sa.String(), nullable=True))
    op.add_column(
        "runs", sa.Column("platform_error_details", postgresql.JSONB(), nullable=True)
    )


def downgrade() -> None:
    """Downgrade schema."""
    # Remove columns from runs table
    op.drop_column("runs", "platform_error_details")
    op.drop_column("runs", "platform_error")

    # Note: PostgreSQL doesn't support removing values from enums easily
    # The 'system_exception' value will remain in the enum

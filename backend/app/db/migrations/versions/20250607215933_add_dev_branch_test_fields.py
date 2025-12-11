"""add_dev_branch_test_fields

Revision ID: 0db36212fb03
Revises: f51ef05d257d
Create Date: 2025-06-07 21:59:33.492886+00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0db36212fb03"
down_revision: Union[str, None] = "f51ef05d257d"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # Add development branch test fields
    op.add_column(
        "test_cases",
        sa.Column(
            "is_dev_branch_test", sa.Boolean(), nullable=False, server_default="false"
        ),
    )
    op.add_column(
        "test_cases", sa.Column("dev_branch_name", sa.String(255), nullable=True)
    )
    op.add_column(
        "test_cases", sa.Column("dev_override_base_url", sa.String(255), nullable=True)
    )
    op.add_column(
        "test_cases", sa.Column("dev_expires_at", sa.DateTime(), nullable=True)
    )


def downgrade() -> None:
    """Downgrade schema."""
    # Remove development branch test fields
    op.drop_column("test_cases", "dev_expires_at")
    op.drop_column("test_cases", "dev_override_base_url")
    op.drop_column("test_cases", "dev_branch_name")
    op.drop_column("test_cases", "is_dev_branch_test")

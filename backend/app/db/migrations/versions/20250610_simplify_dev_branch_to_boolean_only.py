"""simplify dev branch to boolean only

Revision ID: 20250610130000
Revises: 20250610002045
Create Date: 2025-01-10 13:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "20250610130000"
down_revision: Union[str, None] = "20250610002045"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Drop the columns we no longer need
    op.drop_column("test_cases", "dev_override_base_url")
    op.drop_column("test_cases", "dev_branch_name")
    op.drop_column("test_cases", "dev_expires_at")


def downgrade() -> None:
    # Re-add the columns if we need to rollback
    op.add_column(
        "test_cases",
        sa.Column("dev_override_base_url", sa.String(length=2048), nullable=True),
    )
    op.add_column(
        "test_cases", sa.Column("dev_branch_name", sa.String(length=255), nullable=True)
    )
    op.add_column(
        "test_cases", sa.Column("dev_expires_at", sa.DateTime(), nullable=True)
    )

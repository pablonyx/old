"""add_business_logic_description_and_first_saved_at

Revision ID: 74958708d8d0
Revises: 378f43ad0e6b
Create Date: 2025-06-01 19:17:42.827790+00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "74958708d8d0"
down_revision: Union[str, None] = "378f43ad0e6b"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # Add business_logic_description column
    op.add_column(
        "test_cases", sa.Column("business_logic_description", sa.Text(), nullable=True)
    )

    # Add first_saved_at column to track when test was first saved
    op.add_column(
        "test_cases",
        sa.Column("first_saved_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("test_cases", "first_saved_at")
    op.drop_column("test_cases", "business_logic_description")

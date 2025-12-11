"""Add login_start_url to auth modules

Revision ID: 623bc36e5eac
Revises: add_setup_teardown_modules
Create Date: 2025-06-20 19:07:41.997916+00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "623bc36e5eac"
down_revision: Union[str, None] = "add_setup_teardown_modules"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # Add login_start_url column to test_cases table (for auth modules)
    op.add_column(
        "test_cases", sa.Column("login_start_url", sa.String(500), nullable=True)
    )


def downgrade() -> None:
    """Downgrade schema."""
    # Remove login_start_url column from test_cases table
    op.drop_column("test_cases", "login_start_url")

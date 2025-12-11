"""add_browser_settings_to_suites

Revision ID: 403fdae9f119
Revises: auth_module_config
Create Date: 2025-06-22 22:28:04.626000+00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "403fdae9f119"
down_revision: Union[str, None] = "auth_module_config"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # Add browser_settings column to suites table
    op.add_column(
        "suites",
        sa.Column("browser_settings", sa.JSON(), nullable=True, server_default="{}"),
    )


def downgrade() -> None:
    """Downgrade schema."""
    # Remove column
    op.drop_column("suites", "browser_settings")

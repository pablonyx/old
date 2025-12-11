"""add_notifications_enabled_to_suites

Revision ID: 901094a7ede6
Revises: ccfca0924ec6
Create Date: 2025-06-01 18:37:22.462150+00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "901094a7ede6"
down_revision: Union[str, None] = "ccfca0924ec6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column(
        "suites",
        sa.Column(
            "notifications_enabled",
            sa.Boolean(),
            nullable=False,
            server_default="false",
        ),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("suites", "notifications_enabled")

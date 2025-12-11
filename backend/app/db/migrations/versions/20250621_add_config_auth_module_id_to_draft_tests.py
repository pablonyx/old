"""Add config_auth_module_id to draft_tests

Revision ID: auth_module_config
Revises: add_email_recipients
Create Date: 2025-06-21 12:00:00.000000+00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "auth_module_config"
down_revision: Union[str, None] = "add_email_recipients"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # Add config_auth_module_id column to draft_tests table
    op.add_column(
        "draft_tests",
        sa.Column(
            "config_auth_module_id",
            sa.Integer(),
            sa.ForeignKey("test_cases.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )


def downgrade() -> None:
    """Downgrade schema."""
    # Remove config_auth_module_id column from draft_tests table
    op.drop_column("draft_tests", "config_auth_module_id")

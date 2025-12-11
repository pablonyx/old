"""add default auth module to suites

Revision ID: 92b6f7102810
Revises: 2d60c78b659d
Create Date: 2025-07-11 18:37:50.373072+00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "92b6f7102810"
down_revision: Union[str, None] = "2d60c78b659d"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # Add default_auth_module_id to suites table
    op.add_column(
        "suites", sa.Column("default_auth_module_id", sa.Integer(), nullable=True)
    )
    op.create_foreign_key(
        "fk_suites_default_auth_module",
        "suites",
        "test_cases",
        ["default_auth_module_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index(
        "ix_suites_default_auth_module_id", "suites", ["default_auth_module_id"]
    )

    # Add enable_auth_module_reuse to suites table
    op.add_column(
        "suites",
        sa.Column(
            "enable_auth_module_reuse",
            sa.Boolean(),
            nullable=True,
            server_default="true",
        ),
    )

    # Add auth_module_variables to suites table (for storing auth credentials)
    op.add_column(
        "suites", sa.Column("auth_module_variables", sa.JSON(), nullable=True)
    )


def downgrade() -> None:
    """Downgrade schema."""
    # Remove columns and constraints
    op.drop_column("suites", "auth_module_variables")
    op.drop_column("suites", "enable_auth_module_reuse")
    op.drop_index("ix_suites_default_auth_module_id", "suites")
    op.drop_constraint("fk_suites_default_auth_module", "suites", type_="foreignkey")
    op.drop_column("suites", "default_auth_module_id")

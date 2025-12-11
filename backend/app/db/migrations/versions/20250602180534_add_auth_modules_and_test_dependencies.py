"""Add auth modules and test dependencies

Revision ID: fa2a325cfb40
Revises: 74958708d8d0
Create Date: 2025-06-02 18:05:34.709201+00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "fa2a325cfb40"
down_revision: Union[str, None] = "74958708d8d0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # Add is_auth_module column to test_cases
    op.add_column(
        "test_cases",
        sa.Column(
            "is_auth_module", sa.Boolean(), nullable=False, server_default="false"
        ),
    )

    # Create test_dependencies table
    op.create_table(
        "test_dependencies",
        sa.Column("test_id", sa.Integer(), nullable=False),
        sa.Column("dependency_id", sa.Integer(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=True,
        ),
        sa.CheckConstraint("test_id != dependency_id", name="chk_no_self_dependency"),
        sa.ForeignKeyConstraint(
            ["dependency_id"], ["test_cases.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["test_id"], ["test_cases.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("test_id", "dependency_id"),
        sa.UniqueConstraint("test_id", "dependency_id", name="uix_test_dependency"),
    )
    op.create_index(
        "ix_test_dependencies_dependency_id",
        "test_dependencies",
        ["dependency_id"],
        unique=False,
    )
    op.create_index(
        "ix_test_dependencies_test_id", "test_dependencies", ["test_id"], unique=False
    )

    # Add browser context columns to runs
    op.add_column("runs", sa.Column("browser_context", sa.Text(), nullable=True))
    op.add_column(
        "runs", sa.Column("context_saved_at", sa.DateTime(timezone=True), nullable=True)
    )


def downgrade() -> None:
    """Downgrade schema."""
    # Remove browser context columns from runs
    op.drop_column("runs", "context_saved_at")
    op.drop_column("runs", "browser_context")

    # Drop test_dependencies table
    op.drop_index("ix_test_dependencies_test_id", table_name="test_dependencies")
    op.drop_index("ix_test_dependencies_dependency_id", table_name="test_dependencies")
    op.drop_table("test_dependencies")

    # Remove is_auth_module column from test_cases
    op.drop_column("test_cases", "is_auth_module")

"""add ai failover fields to draft_tests and runs

Revision ID: add_ai_failover_fields
Revises: 403fdae9f119
Create Date: 2025-06-26 01:40:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "add_ai_failover_fields"
down_revision: Union[str, None] = "403fdae9f119"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Add failover fields to draft_tests table
    op.add_column(
        "draft_tests",
        sa.Column("is_failover", sa.Boolean(), nullable=False, server_default="false"),
    )
    op.add_column(
        "draft_tests", sa.Column("parent_test_id", sa.Integer(), nullable=True)
    )
    op.add_column(
        "draft_tests", sa.Column("parent_run_id", sa.String(length=255), nullable=True)
    )

    # Add foreign key constraints for draft_tests
    op.create_foreign_key(
        "draft_tests_parent_test_id_fkey",
        "draft_tests",
        "test_cases",
        ["parent_test_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_foreign_key(
        "draft_tests_parent_run_id_fkey",
        "draft_tests",
        "runs",
        ["parent_run_id"],
        ["id"],
        ondelete="SET NULL",
    )

    # Add failover fields to runs table
    op.add_column(
        "runs",
        sa.Column(
            "is_regeneration", sa.Boolean(), nullable=False, server_default="false"
        ),
    )
    op.add_column("runs", sa.Column("parent_run_id", sa.String(), nullable=True))

    # Add foreign key constraint for runs
    op.create_foreign_key(
        "runs_parent_run_id_fkey",
        "runs",
        "runs",
        ["parent_run_id"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    # Remove foreign key constraints from runs
    op.drop_constraint("runs_parent_run_id_fkey", "runs", type_="foreignkey")

    # Remove columns from runs table
    op.drop_column("runs", "parent_run_id")
    op.drop_column("runs", "is_regeneration")

    # Remove foreign key constraints from draft_tests
    op.drop_constraint(
        "draft_tests_parent_run_id_fkey", "draft_tests", type_="foreignkey"
    )
    op.drop_constraint(
        "draft_tests_parent_test_id_fkey", "draft_tests", type_="foreignkey"
    )

    # Remove columns from draft_tests table
    op.drop_column("draft_tests", "parent_run_id")
    op.drop_column("draft_tests", "parent_test_id")
    op.drop_column("draft_tests", "is_failover")

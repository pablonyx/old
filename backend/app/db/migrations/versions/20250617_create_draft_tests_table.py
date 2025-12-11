"""Create draft_tests table

Revision ID: create_draft_tests
Revises: 2f48509c3166
Create Date: 2025-06-17 05:00:00.000000+00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "create_draft_tests"
down_revision: Union[str, None] = "2f48509c3166"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Create draft_tests table."""
    op.create_table(
        "draft_tests",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("job_id", sa.String(length=255), nullable=False),
        sa.Column("organization_id", sa.Integer(), nullable=False),
        sa.Column("goal", sa.Text(), nullable=False),
        sa.Column("base_url", sa.String(length=1024), nullable=False),
        sa.Column(
            "status",
            sa.Enum(
                "pending",
                "in_progress",
                "completed",
                "failed",
                "cancelled",
                name="drafttestsstatus",
            ),
            nullable=False,
        ),
        sa.Column("test_yaml", sa.Text(), nullable=True),
        sa.Column("test_json", sa.JSON(), nullable=True),
        sa.Column("exploration_history", sa.JSON(), nullable=True),
        sa.Column("clarifications", sa.JSON(), nullable=True),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column("started_at", sa.DateTime(), nullable=True),
        sa.Column("completed_at", sa.DateTime(), nullable=True),
        sa.Column(
            "created_at", sa.DateTime(), server_default=sa.text("now()"), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(), server_default=sa.text("now()"), nullable=False
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"], ["organizations.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_draft_tests_job_id"), "draft_tests", ["job_id"], unique=True
    )
    op.create_index(
        op.f("ix_draft_tests_organization_id"),
        "draft_tests",
        ["organization_id"],
        unique=False,
    )


def downgrade() -> None:
    """Drop draft_tests table."""
    op.drop_index(op.f("ix_draft_tests_organization_id"), table_name="draft_tests")
    op.drop_index(op.f("ix_draft_tests_job_id"), table_name="draft_tests")
    op.drop_table("draft_tests")
    sa.Enum("pending", "in_progress", "completed", "failed", "cancelled", name="drafttestsstatus").drop(op.get_bind())  # type: ignore[no-untyped-call]

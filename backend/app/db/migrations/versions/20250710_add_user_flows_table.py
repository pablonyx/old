"""add user flows table

Revision ID: user_flows_001
Revises: scout_runs_001
Create Date: 2025-07-10 03:30:00.000000

"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision = "user_flows_001"
down_revision = "scout_runs_001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Create user_flows table
    op.create_table(
        "user_flows",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("scout_run_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column(
            "steps_json", postgresql.JSONB(astext_type=sa.Text()), nullable=False
        ),
        sa.Column("confidence_score", sa.Float(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["scout_run_id"], ["scout_runs.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id"),
    )

    # Create indexes
    op.create_index(
        op.f("ix_user_flows_scout_run_id"), "user_flows", ["scout_run_id"], unique=False
    )
    op.create_index(
        op.f("ix_user_flows_confidence_score"),
        "user_flows",
        ["confidence_score"],
        unique=False,
    )


def downgrade() -> None:
    # Drop indexes
    op.drop_index(op.f("ix_user_flows_confidence_score"), table_name="user_flows")
    op.drop_index(op.f("ix_user_flows_scout_run_id"), table_name="user_flows")

    # Drop table
    op.drop_table("user_flows")

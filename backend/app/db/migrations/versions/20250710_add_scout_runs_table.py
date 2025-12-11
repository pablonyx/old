"""add scout runs table

Revision ID: scout_runs_001
Revises: 20250709_add_execution_mode_to_runs_and_running_status
Create Date: 2025-07-10 03:05:00.000000

"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision = "scout_runs_001"
down_revision = "b1c2d3e4f5g6"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Create scout run status enum if it doesn't exist
    # try:
    #     op.execute(
    #         "CREATE TYPE scoutrunstatus AS ENUM ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED')"
    #     )
    # except:
    #     # Enum already exists
    #     pass

    # Create scout_runs table if it doesn't exist
    conn = op.get_bind()
    table_exists = conn.execute(
        sa.text(
            "SELECT EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'scout_runs')"
        )
    ).scalar()

    if not table_exists:
        op.create_table(
            "scout_runs",
            sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
            sa.Column("organization_id", sa.Integer(), nullable=False),
            sa.Column("entry_url", sa.Text(), nullable=False),
            sa.Column(
                "status",
                sa.Enum(
                    "PENDING",
                    "RUNNING",
                    "COMPLETED",
                    "FAILED",
                    name="scoutrunstatus",
                    create_type=False,
                ),
                nullable=False,
            ),
            sa.Column(
                "pages_discovered", sa.Integer(), nullable=False, server_default="0"
            ),
            sa.Column(
                "events_captured", sa.Integer(), nullable=False, server_default="0"
            ),
            sa.Column("max_pages", sa.Integer(), nullable=False, server_default="200"),
            sa.Column("log_url", sa.Text(), nullable=True),
            sa.Column("error_message", sa.Text(), nullable=True),
            sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
            sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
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
                ["organization_id"], ["organizations.id"], ondelete="CASCADE"
            ),
            sa.PrimaryKeyConstraint("id"),
        )

        # Create index on organization_id for faster queries
        op.create_index(
            op.f("ix_scout_runs_organization_id"),
            "scout_runs",
            ["organization_id"],
            unique=False,
        )
        op.create_index(
            op.f("ix_scout_runs_status"), "scout_runs", ["status"], unique=False
        )


def downgrade() -> None:
    # Drop indexes
    op.drop_index(op.f("ix_scout_runs_status"), table_name="scout_runs")
    op.drop_index(op.f("ix_scout_runs_organization_id"), table_name="scout_runs")

    # Drop table
    op.drop_table("scout_runs")

    # Drop enum
    op.execute("DROP TYPE scoutrunstatus")

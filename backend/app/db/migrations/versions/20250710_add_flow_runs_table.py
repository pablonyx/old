"""add flow runs table

Revision ID: flow_runs_001
Revises: user_flows_001
Create Date: 2025-07-10 04:00:00.000000

"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision = "flow_runs_001"
down_revision = "user_flows_001"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Ensure UUID extension is available
    op.execute('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"')

    # Create persona type enum
    op.execute(
        "CREATE TYPE personatype AS ENUM ('speed_demon', 'mobile_thumb', 'careful_reader', 'chaos_user')"
    )

    # Create flow run status enum
    op.execute(
        "CREATE TYPE flowrunstatus AS ENUM ('pending', 'running', 'completed', 'failed')"
    )

    # Create flow_runs table
    op.create_table(
        "flow_runs",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("uuid_generate_v4()"),
            nullable=False,
        ),
        sa.Column("user_flow_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("swarm_job_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column(
            "persona",
            sa.Enum(
                "speed_demon",
                "mobile_thumb",
                "careful_reader",
                "chaos_user",
                name="personatype",
                native_enum=False,
            ),
            nullable=False,
        ),
        sa.Column(
            "status",
            sa.Enum(
                "pending",
                "running",
                "completed",
                "failed",
                name="flowrunstatus",
                native_enum=False,
            ),
            nullable=False,
        ),
        sa.Column("duration_ms", sa.Integer(), nullable=True),
        sa.Column("steps_completed", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("rage_click_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("error_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("first_error_step", sa.Integer(), nullable=True),
        sa.Column("first_error_message", sa.Text(), nullable=True),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["user_flow_id"], ["user_flows.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["swarm_job_id"], ["swarm_jobs.id"], ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id"),
    )

    # Create indexes
    op.create_index(
        op.f("ix_flow_runs_user_flow_id"), "flow_runs", ["user_flow_id"], unique=False
    )
    op.create_index(
        op.f("ix_flow_runs_swarm_job_id"), "flow_runs", ["swarm_job_id"], unique=False
    )
    op.create_index(
        op.f("ix_flow_runs_persona"), "flow_runs", ["persona"], unique=False
    )
    op.create_index(op.f("ix_flow_runs_status"), "flow_runs", ["status"], unique=False)


def downgrade() -> None:
    # Drop indexes
    op.drop_index(op.f("ix_flow_runs_status"), table_name="flow_runs")
    op.drop_index(op.f("ix_flow_runs_persona"), table_name="flow_runs")
    op.drop_index(op.f("ix_flow_runs_swarm_job_id"), table_name="flow_runs")
    op.drop_index(op.f("ix_flow_runs_user_flow_id"), table_name="flow_runs")

    # Drop table
    op.drop_table("flow_runs")

    # Drop enums
    op.execute("DROP TYPE flowrunstatus")
    op.execute("DROP TYPE personatype")

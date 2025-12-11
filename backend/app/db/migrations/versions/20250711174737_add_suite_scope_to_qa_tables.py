"""add suite scope to qa tables

Revision ID: 2d60c78b659d
Revises: f1fc844e92aa
Create Date: 2025-07-11 17:47:37.080287+00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

# revision identifiers, used by Alembic.
revision: str = "2d60c78b659d"
down_revision: Union[str, None] = "f1fc844e92aa"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # Add suite_id to scout_runs table
    op.add_column("scout_runs", sa.Column("suite_id", sa.Integer(), nullable=True))
    op.create_foreign_key(
        "fk_scout_runs_suite_id",
        "scout_runs",
        "suites",
        ["suite_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_index("ix_scout_runs_suite_id", "scout_runs", ["suite_id"])

    # Add suite_id to user_flows table
    op.add_column("user_flows", sa.Column("suite_id", sa.Integer(), nullable=True))
    op.create_foreign_key(
        "fk_user_flows_suite_id",
        "user_flows",
        "suites",
        ["suite_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_index("ix_user_flows_suite_id", "user_flows", ["suite_id"])

    # Add source_test_ids and step_count to user_flows
    op.add_column("user_flows", sa.Column("source_test_ids", sa.JSON(), nullable=True))
    op.add_column("user_flows", sa.Column("step_count", sa.Integer(), nullable=True))

    # Add suite_id to swarm_jobs table
    op.add_column("swarm_jobs", sa.Column("suite_id", sa.Integer(), nullable=True))
    op.create_foreign_key(
        "fk_swarm_jobs_suite_id",
        "swarm_jobs",
        "suites",
        ["suite_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_index("ix_swarm_jobs_suite_id", "swarm_jobs", ["suite_id"])

    # Add flow_ids to swarm_jobs
    op.add_column("swarm_jobs", sa.Column("flow_ids", sa.JSON(), nullable=True))

    # Add completed_iterations and total_iterations to flow_runs (which track swarm executions)
    op.add_column(
        "flow_runs",
        sa.Column(
            "completed_iterations", sa.Integer(), nullable=True, server_default="0"
        ),
    )
    op.add_column(
        "flow_runs", sa.Column("total_iterations", sa.Integer(), nullable=True)
    )

    # Add suite_id, flow_id, and additional fields to bug_reports
    op.add_column("bug_reports", sa.Column("suite_id", sa.Integer(), nullable=True))
    op.add_column(
        "bug_reports", sa.Column("flow_id", UUID(as_uuid=True), nullable=True)
    )
    op.add_column(
        "bug_reports",
        sa.Column("occurrence_count", sa.Integer(), nullable=True, server_default="1"),
    )
    op.add_column(
        "bug_reports", sa.Column("assigned_to_user_id", sa.Integer(), nullable=True)
    )
    op.add_column("bug_reports", sa.Column("error_type", sa.String(100), nullable=True))
    op.add_column("bug_reports", sa.Column("step_info", sa.JSON(), nullable=True))

    # Create foreign keys for bug_reports
    op.create_foreign_key(
        "fk_bug_reports_suite_id",
        "bug_reports",
        "suites",
        ["suite_id"],
        ["id"],
        ondelete="CASCADE",
    )
    op.create_foreign_key(
        "fk_bug_reports_flow_id",
        "bug_reports",
        "user_flows",
        ["flow_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_foreign_key(
        "fk_bug_reports_assigned_to",
        "bug_reports",
        "users",
        ["assigned_to_user_id"],
        ["id"],
        ondelete="SET NULL",
    )

    # Create indexes for bug_reports
    op.create_index("ix_bug_reports_suite_id", "bug_reports", ["suite_id"])
    op.create_index("ix_bug_reports_flow_id", "bug_reports", ["flow_id"])


def downgrade() -> None:
    """Downgrade schema."""
    # Remove scout_runs changes
    op.drop_index("ix_scout_runs_suite_id", "scout_runs")
    op.drop_constraint("fk_scout_runs_suite_id", "scout_runs", type_="foreignkey")
    op.drop_column("scout_runs", "suite_id")

    # Remove indexes from bug_reports
    op.drop_index("ix_bug_reports_flow_id", "bug_reports")
    op.drop_index("ix_bug_reports_suite_id", "bug_reports")

    # Remove foreign keys from bug_reports
    op.drop_constraint("fk_bug_reports_assigned_to", "bug_reports", type_="foreignkey")
    op.drop_constraint("fk_bug_reports_flow_id", "bug_reports", type_="foreignkey")
    op.drop_constraint("fk_bug_reports_suite_id", "bug_reports", type_="foreignkey")

    # Remove columns from bug_reports
    op.drop_column("bug_reports", "step_info")
    op.drop_column("bug_reports", "error_type")
    op.drop_column("bug_reports", "assigned_to_user_id")
    op.drop_column("bug_reports", "occurrence_count")
    op.drop_column("bug_reports", "flow_id")
    op.drop_column("bug_reports", "suite_id")

    # Remove columns from flow_runs
    op.drop_column("flow_runs", "total_iterations")
    op.drop_column("flow_runs", "completed_iterations")

    # Remove columns from swarm_jobs
    op.drop_column("swarm_jobs", "flow_ids")
    op.drop_index("ix_swarm_jobs_suite_id", "swarm_jobs")
    op.drop_constraint("fk_swarm_jobs_suite_id", "swarm_jobs", type_="foreignkey")
    op.drop_column("swarm_jobs", "suite_id")

    # Remove columns from user_flows
    op.drop_column("user_flows", "step_count")
    op.drop_column("user_flows", "source_test_ids")
    op.drop_index("ix_user_flows_suite_id", "user_flows")
    op.drop_constraint("fk_user_flows_suite_id", "user_flows", type_="foreignkey")
    op.drop_column("user_flows", "suite_id")

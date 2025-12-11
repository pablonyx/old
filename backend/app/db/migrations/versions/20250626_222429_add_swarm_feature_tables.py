"""Add swarm feature tables

Revision ID: add_swarm_feature_tables
Revises: add_ai_failover_fields
Create Date: 2025-06-26 22:24:29.000000+00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "add_swarm_feature_tables"
down_revision: Union[str, None] = "add_ai_failover_fields"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # Create SwarmJobStatus enum
    # op.execute(
    #     "CREATE TYPE swarmjobstatus AS ENUM ('pending', 'recon', 'running', 'deduping', 'finished', 'failed')"
    # )
    op.execute("DROP TYPE IF EXISTS swarmjobstatus")
    op.execute("DROP TYPE IF EXISTS bugseverity")
    op.execute("DROP TYPE IF EXISTS bugevidencetype")

    # # Create BugSeverity enum
    # op.execute(
    #     "CREATE TYPE bugseverity AS ENUM ('low', 'medium', 'high', 'critical')"
    # )

    # # Create BugEvidenceType enum
    # op.execute(
    #     "CREATE TYPE bugevidencetype AS ENUM ('screenshot', 'rrweb', 'console')"
    # )

    # Create swarm_jobs table
    op.create_table(
        "swarm_jobs",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("organization_id", sa.Integer(), nullable=False),
        sa.Column("base_url", sa.String(), nullable=False),
        sa.Column("agent_count", sa.Integer(), nullable=False),
        sa.Column(
            "status",
            postgresql.ENUM(
                "pending",
                "recon",
                "running",
                "deduping",
                "finished",
                "failed",
                name="swarmjobstatus",
            ),
            nullable=False,
        ),
        sa.Column(
            "page_catalog", postgresql.JSONB(astext_type=sa.Text()), nullable=True
        ),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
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

    # Create bug_reports table
    op.create_table(
        "bug_reports",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("swarm_job_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("agent_name", sa.String(), nullable=False),
        sa.Column("url", sa.String(), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column(
            "severity",
            postgresql.ENUM("low", "medium", "high", "critical", name="bugseverity"),
            nullable=False,
        ),
        sa.Column(
            "reproduction_steps",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
        ),
        sa.Column(
            "first_seen_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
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
            ["swarm_job_id"], ["swarm_jobs.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id"),
    )

    # Create bug_evidence table
    op.create_table(
        "bug_evidence",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("bug_report_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            "type",
            postgresql.ENUM("screenshot", "rrweb", "console", name="bugevidencetype"),
            nullable=False,
        ),
        sa.Column("url", sa.String(), nullable=False),
        sa.Column("meta", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["bug_report_id"], ["bug_reports.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id"),
    )

    # Create indexes
    op.create_index(
        "ix_swarm_jobs_organization_id", "swarm_jobs", ["organization_id"], unique=False
    )
    op.create_index("ix_swarm_jobs_status", "swarm_jobs", ["status"], unique=False)
    op.create_index(
        "ix_bug_reports_swarm_job_id", "bug_reports", ["swarm_job_id"], unique=False
    )
    op.create_index(
        "ix_bug_reports_severity", "bug_reports", ["severity"], unique=False
    )
    op.create_index(
        "ix_bug_reports_swarm_job_id_severity",
        "bug_reports",
        ["swarm_job_id", "severity"],
        unique=False,
    )
    op.create_index(
        "ix_bug_evidence_bug_report_id", "bug_evidence", ["bug_report_id"], unique=False
    )


def downgrade() -> None:
    """Downgrade schema."""
    # Drop indexes (with IF EXISTS for idempotency)
    op.execute("DROP INDEX IF EXISTS ix_bug_evidence_bug_report_id")
    op.execute("DROP INDEX IF EXISTS ix_bug_reports_swarm_job_id_severity")
    op.execute("DROP INDEX IF EXISTS ix_bug_reports_severity")
    op.execute("DROP INDEX IF EXISTS ix_bug_reports_swarm_job_id")
    op.execute("DROP INDEX IF EXISTS ix_swarm_jobs_status")
    op.execute("DROP INDEX IF EXISTS ix_swarm_jobs_organization_id")

    # Drop tables (with IF EXISTS for idempotency)
    op.execute("DROP TABLE IF EXISTS bug_evidence CASCADE")
    op.execute("DROP TABLE IF EXISTS bug_reports CASCADE")
    op.execute("DROP TABLE IF EXISTS swarm_jobs CASCADE")

    # Drop enums (with IF EXISTS for idempotency)
    op.execute("DROP TYPE IF EXISTS bugevidencetype")
    op.execute("DROP TYPE IF EXISTS bugseverity")
    op.execute("DROP TYPE IF EXISTS swarmjobstatus")

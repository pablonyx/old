"""Add organizational scenario tables

Revision ID: add_org_scenario_tables
Revises: add_scenario_tables
Create Date: 2025-06-14

"""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision = "add_org_scenario_tables"
down_revision = "add_scenario_tables"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Create scenario_tables table
    op.create_table(
        "scenario_tables",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("organization_id", sa.Integer(), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("description", sa.Text(), nullable=True),
        sa.Column(
            "columns",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default="[]",
        ),
        sa.Column(
            "scenarios",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default="[]",
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=True,
        ),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_by", sa.Integer(), nullable=True),
        sa.ForeignKeyConstraint(
            ["created_by"],
            ["users.id"],
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_scenario_tables_id"), "scenario_tables", ["id"], unique=False
    )

    # Create test_scenario_table_links table
    op.create_table(
        "test_scenario_table_links",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("test_id", sa.Integer(), nullable=False),
        sa.Column("scenario_table_id", sa.Integer(), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=True,
        ),
        sa.ForeignKeyConstraint(
            ["scenario_table_id"], ["scenario_tables.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["test_id"], ["test_cases.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_test_scenario_table_links_id"),
        "test_scenario_table_links",
        ["id"],
        unique=False,
    )

    # Add indexes for better query performance
    op.create_index(
        "ix_scenario_tables_organization_id", "scenario_tables", ["organization_id"]
    )
    op.create_index(
        "ix_test_scenario_table_links_test_id", "test_scenario_table_links", ["test_id"]
    )
    op.create_index(
        "ix_test_scenario_table_links_scenario_table_id",
        "test_scenario_table_links",
        ["scenario_table_id"],
    )

    # Add unique constraint to prevent duplicate links
    op.create_unique_constraint(
        "uq_test_scenario_table_link",
        "test_scenario_table_links",
        ["test_id", "scenario_table_id"],
    )


def downgrade() -> None:
    # Drop indexes
    op.drop_index(
        "ix_test_scenario_table_links_scenario_table_id",
        table_name="test_scenario_table_links",
    )
    op.drop_index(
        "ix_test_scenario_table_links_test_id", table_name="test_scenario_table_links"
    )
    op.drop_index("ix_scenario_tables_organization_id", table_name="scenario_tables")

    # Drop tables
    op.drop_index(
        op.f("ix_test_scenario_table_links_id"), table_name="test_scenario_table_links"
    )
    op.drop_table("test_scenario_table_links")
    op.drop_index(op.f("ix_scenario_tables_id"), table_name="scenario_tables")
    op.drop_table("scenario_tables")

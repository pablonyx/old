"""suite_centric_architecture

Revision ID: suite_centric_001
Revises: b6b1ade0efb
Create Date: 2025-06-14 00:00:00.000000+00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "suite_centric_001"
down_revision: Union[str, None] = "b6b1ade0efb"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Convert to suite-centric architecture where each test belongs to exactly one suite."""

    # Step 1: Add suite_id to test_cases (nullable initially)
    op.add_column("test_cases", sa.Column("suite_id", sa.Integer(), nullable=True))

    # Step 2: Add base_url_id to suites
    op.add_column("suites", sa.Column("base_url_id", sa.Integer(), nullable=True))

    # Step 3: Add foreign key constraints
    op.create_foreign_key(
        "fk_test_cases_suite_id",
        "test_cases",
        "suites",
        ["suite_id"],
        ["id"],
        ondelete="RESTRICT",
    )

    op.create_foreign_key(
        "fk_suites_base_url_id",
        "suites",
        "base_urls",
        ["base_url_id"],
        ["id"],
        ondelete="SET NULL",
    )

    # Step 4: Create indexes for performance
    op.create_index("ix_test_cases_suite_id", "test_cases", ["suite_id"])
    op.create_index("ix_suites_base_url_id", "suites", ["base_url_id"])

    # Step 5: Data migration - Create default "Uncategorized" suite for each organization
    op.execute(
        """
        INSERT INTO suites (organization_id, name, description, selector_type, created_at)
        SELECT DISTINCT organization_id, 'Uncategorized', 'Tests without a suite', 'list'::suite_selector_type, NOW()
        FROM test_cases
        WHERE NOT EXISTS (
            SELECT 1 FROM suites s
            WHERE s.organization_id = test_cases.organization_id
            AND s.name = 'Uncategorized'
        )
    """
    )

    # Step 6: Migrate base_url from tests to their suites
    op.execute(
        """
        WITH suite_base_urls AS (
            SELECT DISTINCT st.suite_id, tc.base_url_id
            FROM suite_tests st
            JOIN test_cases tc ON tc.id = st.test_id
            WHERE tc.base_url_id IS NOT NULL
        )
        UPDATE suites s
        SET base_url_id = sbu.base_url_id
        FROM suite_base_urls sbu
        WHERE s.id = sbu.suite_id
        AND s.base_url_id IS NULL
    """
    )

    # Step 7: Migrate existing test-suite relationships (take first suite if multiple)
    op.execute(
        """
        UPDATE test_cases t
        SET suite_id = (
            SELECT suite_id
            FROM suite_tests st
            WHERE st.test_id = t.id
            ORDER BY suite_id
            LIMIT 1
        )
        WHERE EXISTS (
            SELECT 1 FROM suite_tests st WHERE st.test_id = t.id
        )
    """
    )

    # Step 8: Assign orphan tests to "Uncategorized" suite
    op.execute(
        """
        UPDATE test_cases t
        SET suite_id = (
            SELECT id
            FROM suites
            WHERE organization_id = t.organization_id
            AND name = 'Uncategorized'
            LIMIT 1
        )
        WHERE suite_id IS NULL
    """
    )

    # Step 9: Make suite_id NOT NULL after migration
    op.alter_column("test_cases", "suite_id", nullable=False)

    # Step 10: Drop the many-to-many relationship table
    op.drop_table("suite_tests")

    # Step 11: Drop base_url_id from test_cases (now on suites)
    op.drop_constraint("fk_test_cases_base_url_id", "test_cases", type_="foreignkey")
    op.drop_column("test_cases", "base_url_id")


def downgrade() -> None:
    """Revert to many-to-many test-suite relationships."""

    # Step 1: Re-add base_url_id to test_cases
    op.add_column("test_cases", sa.Column("base_url_id", sa.Integer(), nullable=True))

    op.create_foreign_key(
        "fk_test_cases_base_url_id",
        "test_cases",
        "base_urls",
        ["base_url_id"],
        ["id"],
        ondelete="SET NULL",
    )

    # Step 2: Recreate suite_tests table
    op.create_table(
        "suite_tests",
        sa.Column("suite_id", sa.Integer(), nullable=False),
        sa.Column("test_id", sa.Integer(), nullable=False),
        sa.ForeignKeyConstraint(["suite_id"], ["suites.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["test_id"], ["test_cases.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("suite_id", "test_id"),
        sa.UniqueConstraint("suite_id", "test_id", name="uix_suite_test"),
    )

    # Step 3: Restore test-suite relationships
    op.execute(
        """
        INSERT INTO suite_tests (suite_id, test_id)
        SELECT suite_id, id
        FROM test_cases
        WHERE suite_id IS NOT NULL
        AND suite_id NOT IN (
            SELECT id FROM suites WHERE name = 'Uncategorized'
        )
    """
    )

    # Step 4: Restore base_url_id on tests from suites
    op.execute(
        """
        UPDATE test_cases t
        SET base_url_id = s.base_url_id
        FROM suites s
        WHERE t.suite_id = s.id
        AND s.base_url_id IS NOT NULL
    """
    )

    # Step 5: Drop indexes
    op.drop_index("ix_test_cases_suite_id", "test_cases")
    op.drop_index("ix_suites_base_url_id", "suites")

    # Step 6: Drop foreign keys
    op.drop_constraint("fk_test_cases_suite_id", "test_cases", type_="foreignkey")
    op.drop_constraint("fk_suites_base_url_id", "suites", type_="foreignkey")

    # Step 7: Drop columns
    op.drop_column("test_cases", "suite_id")
    op.drop_column("suites", "base_url_id")

    # Step 8: Delete "Uncategorized" suites
    op.execute(
        """
        DELETE FROM suites WHERE name = 'Uncategorized'
    """
    )

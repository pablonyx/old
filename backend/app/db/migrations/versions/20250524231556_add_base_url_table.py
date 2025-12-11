"""add base url table

Revision ID: ba404f364d79
Revises: 7994b18cf6d8
Create Date: 2025-05-24 23:15:56.429529+00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.sql import text

# revision identifiers, used by Alembic.
revision: str = "ba404f364d79"
down_revision: Union[str, None] = "7994b18cf6d8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. Create base_urls table
    op.create_table(
        "base_urls",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("organization_id", sa.Integer(), nullable=True),
        sa.Column("url", sa.String(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("NOW()"),
            nullable=True,
        ),
        sa.ForeignKeyConstraint(
            ["organization_id"], ["organizations.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("organization_id", "url"),
    )

    # 2. Migrate existing test.base_url to base_urls table
    connection = op.get_bind()
    connection.execute(
        text(
            """
        INSERT INTO base_urls (organization_id, url)
        SELECT DISTINCT
            organization_id,
            COALESCE(base_url, 'https://example.com') as url
        FROM test_cases
        WHERE base_url IS NOT NULL
    """
        )
    )

    # 3. Add base_url_id column to test_cases
    op.add_column("test_cases", sa.Column("base_url_id", sa.Integer(), nullable=True))
    op.create_foreign_key(
        "fk_test_cases_base_url_id",
        "test_cases",
        "base_urls",
        ["base_url_id"],
        ["id"],
        ondelete="SET NULL",
    )

    # 4. Update test_cases to reference base_urls
    connection.execute(
        text(
            """
        UPDATE test_cases
        SET base_url_id = (
            SELECT id FROM base_urls
            WHERE base_urls.organization_id = test_cases.organization_id
            AND base_urls.url = test_cases.base_url
            LIMIT 1
        )
        WHERE base_url IS NOT NULL
    """
        )
    )

    # 5. Drop old base_url column
    op.drop_column("test_cases", "base_url")


def downgrade() -> None:
    # 1. Add back base_url column
    op.add_column("test_cases", sa.Column("base_url", sa.String(), nullable=True))

    # 2. Migrate data back from base_urls to test_cases.base_url
    connection = op.get_bind()
    connection.execute(
        text(
            """
        UPDATE test_cases
        SET base_url = (
            SELECT url FROM base_urls
            WHERE base_urls.id = test_cases.base_url_id
        )
        WHERE base_url_id IS NOT NULL
    """
        )
    )

    # 3. Drop foreign key and base_url_id column
    op.drop_constraint("fk_test_cases_base_url_id", "test_cases", type_="foreignkey")
    op.drop_column("test_cases", "base_url_id")

    # 4. Drop base_urls table
    op.drop_table("base_urls")

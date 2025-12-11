"""add rrweb fields to draft tests

Revision ID: add_rrweb_fields
Revises: 623bc36e5eac
Create Date: 2025-06-20 20:05:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "add_rrweb_fields"
down_revision: Union[str, None] = "623bc36e5eac"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Add new columns to draft_tests table
    op.add_column(
        "draft_tests", sa.Column("rrweb_url", sa.String(length=1024), nullable=True)
    )
    op.add_column(
        "draft_tests", sa.Column("rrweb_event_count", sa.Integer(), nullable=True)
    )
    op.add_column("draft_tests", sa.Column("duration_ms", sa.Integer(), nullable=True))


def downgrade() -> None:
    # Remove columns from draft_tests table
    op.drop_column("draft_tests", "duration_ms")
    op.drop_column("draft_tests", "rrweb_event_count")
    op.drop_column("draft_tests", "rrweb_url")

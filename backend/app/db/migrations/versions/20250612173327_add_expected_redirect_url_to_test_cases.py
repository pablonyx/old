"""add_expected_redirect_url_to_test_cases

Revision ID: 20b77b8223ff
Revises: 20250610130000
Create Date: 2025-06-12 17:33:27.111708+00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "20b77b8223ff"
down_revision: Union[str, None] = "20250610130000"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.add_column(
        "test_cases", sa.Column("expected_redirect_url", sa.String(500), nullable=True)
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_column("test_cases", "expected_redirect_url")

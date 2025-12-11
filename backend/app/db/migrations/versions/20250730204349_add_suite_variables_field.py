"""add suite variables field

Revision ID: ba47479da7ca
Revises: merge_indexes_20250721
Create Date: 2025-07-30 20:43:49.303329+00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision: str = 'ba47479da7ca'
down_revision: Union[str, None] = 'merge_indexes_20250721'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # Add variables column to suites
    op.add_column('suites',
        sa.Column('variables', postgresql.JSONB, nullable=False, server_default='{}')
    )

    # Add index for JSONB queries in PostgreSQL
    op.execute("CREATE INDEX idx_suite_variables ON suites USING gin(variables)")


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("DROP INDEX IF EXISTS idx_suite_variables")
    op.drop_column('suites', 'variables')

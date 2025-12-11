"""add_missing_promoted_at_column

Revision ID: 0773fb1464d1
Revises: 20b77b8223ff
Create Date: 2025-06-12 18:22:40.575262+00:00

"""
from typing import Sequence, Union

# revision identifiers, used by Alembic.
revision: str = "0773fb1464d1"
down_revision: Union[str, None] = "20b77b8223ff"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    pass


def downgrade() -> None:
    """Downgrade schema."""
    pass

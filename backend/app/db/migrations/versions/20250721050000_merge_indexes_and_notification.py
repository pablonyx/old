"""merge indexes and notification heads

Revision ID: merge_indexes_20250721
Revises: 7e4ea7bbc736, add_missing_critical_indexes
Create Date: 2025-07-21 05:00:00.000000

"""
from typing import Sequence, Union

# revision identifiers, used by Alembic.
revision: str = "merge_indexes_20250721"
down_revision: Union[str, Sequence[str], None] = (
    "7e4ea7bbc736",
    "add_missing_critical_indexes",
)
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Merge migration - no schema changes needed."""
    pass


def downgrade() -> None:
    """Merge migration - no schema changes needed."""
    pass

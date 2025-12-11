"""Merge add_url_path_to_userflow into main branch

Revision ID: 12ac60ef7d74
Revises: a7255ff9e0f8, add_url_path_001
Create Date: 2025-07-11 23:32:48.386609+00:00

"""
from typing import Sequence, Union

# revision identifiers, used by Alembic.
revision: str = "12ac60ef7d74"
down_revision: Union[str, tuple[str, ...], None] = ("a7255ff9e0f8", "add_url_path_001")
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    pass


def downgrade() -> None:
    """Downgrade schema."""
    pass

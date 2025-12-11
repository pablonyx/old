"""Merge heads 8481e9391232 and 47c1c7b61e0d

Revision ID: bfbcf84d9874
Revises: 8481e9391232, 47c1c7b61e0d
Create Date: 2025-06-18 23:13:21.047444+00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'bfbcf84d9874'
down_revision: Union[str, tuple[str, str], None] = ('8481e9391232', '47c1c7b61e0d')
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    pass


def downgrade() -> None:
    """Downgrade schema."""
    pass

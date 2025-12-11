"""Merge multiple heads

Revision ID: f1fc844e92aa
Revises: 722845895916, flow_runs_001
Create Date: 2025-07-10 17:23:38.266535+00:00

"""
from typing import Sequence, Union

# revision identifiers, used by Alembic.
revision: str = "f1fc844e92aa"
down_revision: Union[str, Sequence[str], None] = ("722845895916", "flow_runs_001")
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    pass


def downgrade() -> None:
    """Downgrade schema."""
    pass

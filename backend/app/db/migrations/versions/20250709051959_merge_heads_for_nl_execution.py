"""merge heads for nl execution

Revision ID: 722845895916
Revises: add_generation_metadata, b1c2d3e4f5g6
Create Date: 2025-07-09 05:19:59.441040+00:00

"""
from typing import Sequence, Union

# revision identifiers, used by Alembic.
revision: str = "722845895916"
down_revision: Union[str, Sequence[str], None] = (
    "add_generation_metadata",
    "b1c2d3e4f5g6",
)
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    pass


def downgrade() -> None:
    """Downgrade schema."""
    pass

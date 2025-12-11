"""merge_notification_trigger

Revision ID: 7e4ea7bbc736
Revises: 5e250640e8a3, add_notification_trigger
Create Date: 2025-07-19 06:56:35.994296+00:00

"""
from typing import Sequence, Union

# revision identifiers, used by Alembic.
revision: str = "7e4ea7bbc736"
down_revision: Union[str, Sequence[str], None] = (
    "5e250640e8a3",
    "add_notification_trigger",
)
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    pass


def downgrade() -> None:
    """Downgrade schema."""
    pass

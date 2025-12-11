"""add default_team_id to linear integration

Revision ID: b1c2d3e4f567
Revises: 2a5e65a35033
Create Date: 2025-06-10 00:15:00.000000+00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'b1c2d3e4f567'
down_revision: Union[str, None] = '2a5e65a35033'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # Add default_team_id column to linear_integrations table
    op.add_column(
        'linear_integrations',
        sa.Column('default_team_id', sa.String(), nullable=True)
    )


def downgrade() -> None:
    """Downgrade schema."""
    # Remove default_team_id column from linear_integrations table
    op.drop_column('linear_integrations', 'default_team_id')
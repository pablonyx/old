"""add_description_to_step_result

Revision ID: 378f43ad0e6b
Revises: 901094a7ede6
Create Date: 2025-06-01 19:08:07.907168+00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "378f43ad0e6b"
down_revision: Union[str, None] = "901094a7ede6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # Add description column to step_results table
    op.add_column("step_results", sa.Column("description", sa.Text(), nullable=True))


def downgrade() -> None:
    """Downgrade schema."""
    # Remove description column from step_results table
    op.drop_column("step_results", "description")

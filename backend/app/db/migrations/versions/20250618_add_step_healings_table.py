"""add step healings table for AI recovery

Revision ID: c7f8d9e2a3b1
Revises: bfbcf84d9874
Create Date: 2025-06-18 23:58:00.000000+00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision: str = 'c7f8d9e2a3b1'
down_revision: Union[str, None] = 'bfbcf84d9874'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # Create step_healings table
    op.create_table(
        'step_healings',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('run_id', sa.String(), nullable=False),
        sa.Column('step_id', sa.String(255), nullable=False),
        sa.Column('original_selector', sa.String(1024), nullable=False),
        sa.Column('healed_selector', sa.String(1024), nullable=False),
        sa.Column('applied_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=True),
        sa.Column('status', sa.String(50), nullable=False, server_default='applied'),
        sa.Column('details', postgresql.JSONB(), nullable=True),
        sa.ForeignKeyConstraint(['run_id'], ['runs.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id')
    )

    # Create indexes for better query performance
    op.create_index('ix_step_healings_run_id', 'step_healings', ['run_id'])
    op.create_index('ix_step_healings_step_id', 'step_healings', ['step_id'])
    op.create_index('ix_step_healings_status', 'step_healings', ['status'])


def downgrade() -> None:
    """Downgrade schema."""
    # Drop indexes
    op.drop_index('ix_step_healings_status', 'step_healings')
    op.drop_index('ix_step_healings_step_id', 'step_healings')
    op.drop_index('ix_step_healings_run_id', 'step_healings')

    # Drop table
    op.drop_table('step_healings')

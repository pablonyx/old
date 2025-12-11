"""add github integration tables

Revision ID: 2a5e65a35033
Revises: 95ff6a51204b
Create Date: 2025-06-09 18:35:53.675997+00:00

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


# revision identifiers, used by Alembic.
revision: str = '2a5e65a35033'
down_revision: Union[str, None] = '95ff6a51204b'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # Create github_installations table
    op.create_table(
        'github_installations',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('organization_id', sa.Integer(), nullable=False),
        sa.Column('installation_id', sa.Integer(), nullable=False),
        sa.Column('account_name', sa.String(255), nullable=False),
        sa.Column('account_type', sa.String(50), nullable=True),
        sa.Column('repositories', postgresql.JSONB(), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=True),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(['organization_id'], ['organizations.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('installation_id'),
        sa.UniqueConstraint('organization_id', 'installation_id', name='uix_org_installation')
    )

    # Create github_repo_configs table
    op.create_table(
        'github_repo_configs',
        sa.Column('id', sa.Integer(), nullable=False),
        sa.Column('installation_id', sa.Integer(), nullable=False),
        sa.Column('repo_full_name', sa.String(255), nullable=False),
        sa.Column('default_suite_id', sa.Integer(), nullable=True),
        sa.Column('pr_checks_enabled', sa.Boolean(), nullable=False, server_default='true'),
        sa.Column('auto_promote_on_merge', sa.Boolean(), nullable=False, server_default='true'),
        sa.Column('staging_url_pattern', sa.String(255), nullable=True),
        sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=True),
        sa.Column('updated_at', sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(['installation_id'], ['github_installations.id'], ondelete='CASCADE'),
        sa.ForeignKeyConstraint(['default_suite_id'], ['suites.id'], ondelete='SET NULL'),
        sa.PrimaryKeyConstraint('id'),
        sa.UniqueConstraint('installation_id', 'repo_full_name', name='uix_installation_repo')
    )

    # Create indexes
    op.create_index('ix_github_installations_organization_id', 'github_installations', ['organization_id'])
    op.create_index('ix_github_repo_configs_repo_full_name', 'github_repo_configs', ['repo_full_name'])


def downgrade() -> None:
    """Downgrade schema."""
    # Drop indexes
    op.drop_index('ix_github_repo_configs_repo_full_name', 'github_repo_configs')
    op.drop_index('ix_github_installations_organization_id', 'github_installations')

    # Drop tables
    op.drop_table('github_repo_configs')
    op.drop_table('github_installations')

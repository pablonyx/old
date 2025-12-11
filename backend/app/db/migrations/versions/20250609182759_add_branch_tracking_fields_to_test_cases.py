"""add branch tracking fields to test cases

Revision ID: 95ff6a51204b
Revises: 0db36212fb03
Create Date: 2025-06-09 18:27:59.653003+00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "95ff6a51204b"
down_revision: Union[str, None] = "0db36212fb03"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # Add branch tracking fields for GitHub integration
    op.add_column(
        "test_cases", sa.Column("created_from_branch", sa.String(255), nullable=True)
    )
    op.add_column(
        "test_cases", sa.Column("created_from_pr", sa.Integer(), nullable=True)
    )
    op.add_column("test_cases", sa.Column("promoted_at", sa.DateTime(), nullable=True))
    op.add_column(
        "test_cases",
        sa.Column(
            "promoted_to_production",
            sa.Boolean(),
            server_default="false",
            nullable=False,
        ),
    )
    op.add_column("test_cases", sa.Column("github_repo", sa.String(255), nullable=True))

    # Add index for efficient branch queries
    op.create_index(
        "ix_test_cases_created_from_branch", "test_cases", ["created_from_branch"]
    )
    op.create_index("ix_test_cases_github_repo", "test_cases", ["github_repo"])


def downgrade() -> None:
    """Downgrade schema."""
    # Drop indexes
    op.drop_index("ix_test_cases_github_repo", "test_cases")
    op.drop_index("ix_test_cases_created_from_branch", "test_cases")

    # Drop columns
    op.drop_column("test_cases", "github_repo")
    op.drop_column("test_cases", "promoted_to_production")
    op.drop_column("test_cases", "promoted_at")
    op.drop_column("test_cases", "created_from_pr")
    op.drop_column("test_cases", "created_from_branch")

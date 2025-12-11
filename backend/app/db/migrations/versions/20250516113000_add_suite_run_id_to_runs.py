"""add suite_run_id to runs

Revision ID: add_suite_run_id_to_runs
Revises: ff7c9df003f9
Create Date: 2025-05-16 11:30:00.000000+00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "add_suite_run_id_to_runs"
down_revision: Union[str, None] = "ff7c9df003f9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Add suite_run_id column to runs table."""
    # Add the column
    op.add_column("runs", sa.Column("suite_run_id", sa.String(), nullable=True))

    # Add the foreign key
    op.create_foreign_key(
        "fk_runs_suite_run_id",
        "runs",
        "suite_runs",
        ["suite_run_id"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    """Remove suite_run_id column from runs table."""
    # Drop the foreign key constraint first
    op.drop_constraint("fk_runs_suite_run_id", "runs", type_="foreignkey")

    # Drop the column
    op.drop_column("runs", "suite_run_id")

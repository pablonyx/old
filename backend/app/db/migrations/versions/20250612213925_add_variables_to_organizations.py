"""add_variables_to_organizations

Revision ID: b6b1ade0efb
Revises: 0773fb1464d1
Create Date: 2025-06-12 21:39:25.000000+00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "b6b1ade0efb"
down_revision: Union[str, None] = "0773fb1464d1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Add variables_ciphertext column to organizations table."""
    op.add_column(
        "organizations", sa.Column("variables_ciphertext", sa.Text(), nullable=True)
    )
    op.add_column(
        "organizations",
        sa.Column("variables_updated_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "organizations", sa.Column("variables_updated_by", sa.Integer(), nullable=True)
    )

    # Add foreign key constraint for variables_updated_by
    op.create_foreign_key(
        "fk_organizations_variables_updated_by",
        "organizations",
        "users",
        ["variables_updated_by"],
        ["id"],
        ondelete="SET NULL",
    )


def downgrade() -> None:
    """Remove variables columns from organizations table."""
    op.drop_constraint(
        "fk_organizations_variables_updated_by", "organizations", type_="foreignkey"
    )
    op.drop_column("organizations", "variables_updated_by")
    op.drop_column("organizations", "variables_updated_at")
    op.drop_column("organizations", "variables_ciphertext")

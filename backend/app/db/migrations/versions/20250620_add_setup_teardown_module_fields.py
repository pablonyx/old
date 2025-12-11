"""Add setup and teardown module fields to test_cases

Revision ID: add_setup_teardown_modules
Revises: 47c1c7b61e0d
Create Date: 2025-06-20 00:00:00.000000

"""
import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision = "add_setup_teardown_modules"
down_revision = "c7f8d9e2a3b1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Add is_setup_module column
    op.add_column(
        "test_cases",
        sa.Column(
            "is_setup_module", sa.Boolean(), server_default="false", nullable=False
        ),
    )

    # Add is_teardown_module column
    op.add_column(
        "test_cases",
        sa.Column(
            "is_teardown_module", sa.Boolean(), server_default="false", nullable=False
        ),
    )


def downgrade() -> None:
    # Remove is_teardown_module column
    op.drop_column("test_cases", "is_teardown_module")

    # Remove is_setup_module column
    op.drop_column("test_cases", "is_setup_module")

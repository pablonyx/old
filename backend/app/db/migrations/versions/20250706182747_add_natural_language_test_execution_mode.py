"""Add natural language test execution mode

Revision ID: a5cc1eb79fd4
Revises: 11cedad0ec56
Create Date: 2025-07-06 18:27:47.135705+00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "a5cc1eb79fd4"
down_revision: Union[str, None] = "11cedad0ec56"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # Create the enum type
    op.execute("CREATE TYPE test_execution_mode AS ENUM ('steps', 'natural_language')")

    # Add execution_mode column to test_cases table
    op.add_column(
        "test_cases",
        sa.Column(
            "execution_mode",
            sa.Enum("steps", "natural_language", name="test_execution_mode"),
            server_default="steps",
            nullable=False,
        ),
    )

    # Add constraint to ensure natural language tests have a description
    op.execute(
        """
        ALTER TABLE test_cases
        ADD CONSTRAINT chk_nl_requires_description
        CHECK (
            execution_mode = 'steps' OR
            (execution_mode = 'natural_language' AND business_logic_description IS NOT NULL)
        )
    """
    )


def downgrade() -> None:
    """Downgrade schema."""
    # Remove the constraint
    op.execute(
        "ALTER TABLE test_cases DROP CONSTRAINT IF EXISTS chk_nl_requires_description"
    )

    # Drop the column
    op.drop_column("test_cases", "execution_mode")

    # Drop the enum type
    op.execute("DROP TYPE IF EXISTS test_execution_mode")

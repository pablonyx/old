"""fix circular dependency in suite deletion

Revision ID: fix_suite_cascade
Revises: add_rrweb_fields
Create Date: 2025-06-21 16:15:00.000000

"""
from typing import Sequence, Union

from alembic import op

# revision identifiers, used by Alembic.
revision: str = "fix_suite_cascade"
down_revision: Union[str, None] = "add_rrweb_fields"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Change TestCase.suite_id foreign key constraint from RESTRICT to CASCADE"""
    # Drop the existing foreign key constraint
    # op.drop_constraint("test_cases_suite_id_fkey", "test_cases", type_="foreignkey")

    # Create new foreign key constraint with CASCADE on delete
    op.create_foreign_key(
        "test_cases_suite_id_fkey",
        "test_cases",
        "suites",
        ["suite_id"],
        ["id"],
        ondelete="CASCADE",
    )


def downgrade() -> None:
    """Revert TestCase.suite_id foreign key constraint back to RESTRICT"""
    # Drop the CASCADE constraint
    # op.drop_constraint("test_cases_suite_id_fkey", "test_cases", type_="foreignkey")

    # Recreate with RESTRICT on delete
    op.create_foreign_key(
        "test_cases_suite_id_fkey",
        "test_cases",
        "suites",
        ["suite_id"],
        ["id"],
        ondelete="RESTRICT",
    )

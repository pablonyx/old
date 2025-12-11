"""Add notification_trigger to suites table

Revision ID: add_notification_trigger
Revises: fix_suite_cascade_delete
Create Date: 2025-07-19 06:50:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "add_notification_trigger"
down_revision: Union[str, None] = "fix_suite_cascade"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Create the enum type
    op.execute("CREATE TYPE notificationtrigger AS ENUM ('on_failure', 'always')")

    # Add the column with default value
    op.add_column(
        "suites",
        sa.Column(
            "notification_trigger",
            sa.Enum("on_failure", "always", name="notificationtrigger"),
            nullable=False,
            server_default="on_failure",
        ),
    )


def downgrade() -> None:
    # Remove the column
    op.drop_column("suites", "notification_trigger")

    # Drop the enum type
    op.execute("DROP TYPE notificationtrigger")

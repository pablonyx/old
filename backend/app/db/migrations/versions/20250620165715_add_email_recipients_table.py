"""add_email_recipients_table

Revision ID: add_email_recipients
Revises: fix_suite_cascade
Create Date: 2025-06-20 16:57:15

"""
import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision = "add_email_recipients"
down_revision = "fix_suite_cascade"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Create the email_recipients table
    op.create_table(
        "email_recipients",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("gmail_integration_id", sa.Integer(), nullable=False),
        sa.Column("email", sa.String(), nullable=False),
        sa.Column("name", sa.String(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=True,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=True,
        ),
        sa.ForeignKeyConstraint(
            ["gmail_integration_id"], ["gmail_integrations.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "gmail_integration_id", "email", name="uq_integration_email"
        ),
    )
    op.create_index(
        op.f("ix_email_recipients_gmail_integration_id"),
        "email_recipients",
        ["gmail_integration_id"],
        unique=False,
    )


def downgrade() -> None:
    # Drop the email_recipients table
    op.drop_index(
        op.f("ix_email_recipients_gmail_integration_id"), table_name="email_recipients"
    )
    op.drop_table("email_recipients")

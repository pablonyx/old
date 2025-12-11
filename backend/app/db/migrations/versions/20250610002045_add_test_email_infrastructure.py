"""Add test email infrastructure

Revision ID: 20250610002045
Revises: 20250609183553
Create Date: 2025-06-10 00:20:45.000000+00:00

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

# revision identifiers, used by Alembic.
revision: str = "20250610002045"
down_revision: Union[str, None] = "b1c2d3e4f567"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # Create test_email_inboxes table
    op.create_table(
        "test_email_inboxes",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("organization_id", sa.Integer(), nullable=False),
        sa.Column("inbox_name", sa.String(length=255), nullable=False),
        sa.Column("full_address", sa.String(length=255), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False),
        sa.Column("ttl_hours", sa.Integer(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=True,
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["organization_id"],
            ["organizations.id"],
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("full_address"),
    )

    # Create indexes for test_email_inboxes
    op.create_index(
        "idx_test_email_inboxes_org",
        "test_email_inboxes",
        ["organization_id"],
        unique=False,
    )
    op.create_index(
        "idx_test_email_inboxes_org_name",
        "test_email_inboxes",
        ["organization_id", "inbox_name"],
        unique=True,
    )
    op.create_index(
        "ix_test_email_inboxes_id", "test_email_inboxes", ["id"], unique=False
    )

    # Create test_emails table
    op.create_table(
        "test_emails",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("inbox_id", sa.Integer(), nullable=False),
        sa.Column("message_id", sa.String(length=255), nullable=True),
        sa.Column("subject", sa.Text(), nullable=True),
        sa.Column("from_address", sa.String(length=255), nullable=True),
        sa.Column("from_name", sa.String(length=255), nullable=True),
        sa.Column("to_address", sa.String(length=255), nullable=True),
        sa.Column("body_text", sa.Text(), nullable=True),
        sa.Column("body_html", sa.Text(), nullable=True),
        sa.Column("headers", JSONB(), nullable=True),
        sa.Column("attachments", JSONB(), nullable=True),
        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=True,
        ),
        sa.ForeignKeyConstraint(
            ["inbox_id"],
            ["test_email_inboxes.id"],
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("message_id"),
    )

    # Create indexes for test_emails
    op.create_index(
        "idx_test_emails_inbox_received",
        "test_emails",
        ["inbox_id", "received_at"],
        unique=False,
    )
    op.create_index("ix_test_emails_id", "test_emails", ["id"], unique=False)

    # Create test_email_attachments table
    op.create_table(
        "test_email_attachments",
        sa.Column("id", sa.Integer(), nullable=False),
        sa.Column("email_id", sa.Integer(), nullable=False),
        sa.Column("filename", sa.String(length=255), nullable=True),
        sa.Column("content_type", sa.String(length=100), nullable=True),
        sa.Column("size_bytes", sa.Integer(), nullable=True),
        sa.Column("storage_key", sa.String(length=255), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=True,
        ),
        sa.ForeignKeyConstraint(
            ["email_id"],
            ["test_emails.id"],
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("storage_key"),
    )

    # Create indexes for test_email_attachments
    op.create_index(
        "idx_test_email_attachments_email",
        "test_email_attachments",
        ["email_id"],
        unique=False,
    )
    op.create_index(
        "ix_test_email_attachments_id", "test_email_attachments", ["id"], unique=False
    )


def downgrade() -> None:
    """Downgrade schema."""
    # Drop indexes first
    op.drop_index("ix_test_email_attachments_id", table_name="test_email_attachments")
    op.drop_index(
        "idx_test_email_attachments_email", table_name="test_email_attachments"
    )
    op.drop_index("ix_test_emails_id", table_name="test_emails")
    op.drop_index("idx_test_emails_inbox_received", table_name="test_emails")
    op.drop_index("ix_test_email_inboxes_id", table_name="test_email_inboxes")
    op.drop_index("idx_test_email_inboxes_org_name", table_name="test_email_inboxes")
    op.drop_index("idx_test_email_inboxes_org", table_name="test_email_inboxes")

    # Drop tables
    op.drop_table("test_email_attachments")
    op.drop_table("test_emails")
    op.drop_table("test_email_inboxes")

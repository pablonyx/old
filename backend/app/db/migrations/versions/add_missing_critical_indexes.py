"""Add missing critical database indexes for performance

Revision ID: add_missing_critical_indexes
Revises: add_notification_trigger
Create Date: 2025-07-21 03:45:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "add_missing_critical_indexes"
down_revision: Union[str, None] = "add_notification_trigger"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Get connection to check existing indexes
    connection = op.get_bind()

    # Function to check if index exists
    def index_exists(index_name: str) -> bool:
        result = connection.execute(
            sa.text("SELECT 1 FROM pg_indexes WHERE indexname = :name"),
            {"name": index_name},
        )
        return result.fetchone() is not None

    # Critical performance indexes for runs table
    if not index_exists("ix_runs_test_version_id"):
        op.create_index("ix_runs_test_version_id", "runs", ["test_version_id"])
    if not index_exists("ix_runs_suite_run_id"):
        op.create_index("ix_runs_suite_run_id", "runs", ["suite_run_id"])
    if not index_exists("ix_runs_environment_id"):
        op.create_index("ix_runs_environment_id", "runs", ["environment_id"])
    if not index_exists("ix_runs_user_id"):
        op.create_index("ix_runs_user_id", "runs", ["user_id"])
    if not index_exists("ix_runs_parent_run_id"):
        op.create_index("ix_runs_parent_run_id", "runs", ["parent_run_id"])

    # Critical indexes for step_results - these are heavily queried
    if not index_exists("ix_step_results_started_at"):
        op.create_index("ix_step_results_started_at", "step_results", ["started_at"])
    if not index_exists("ix_step_results_status"):
        op.create_index("ix_step_results_status", "step_results", ["status"])
    if not index_exists("ix_step_results_verb"):
        op.create_index("ix_step_results_verb", "step_results", ["verb"])

    # MOST CRITICAL - test_versions.test_id is used in almost every query
    if not index_exists("ix_test_versions_test_id"):
        op.create_index("ix_test_versions_test_id", "test_versions", ["test_id"])
    if not index_exists("ix_test_versions_author_id"):
        op.create_index("ix_test_versions_author_id", "test_versions", ["author_id"])

    # Critical indexes for test_cases - frequently joined
    if not index_exists("ix_test_cases_suite_id"):
        op.create_index("ix_test_cases_suite_id", "test_cases", ["suite_id"])
    if not index_exists("ix_test_cases_auth_module_id"):
        op.create_index(
            "ix_test_cases_auth_module_id", "test_cases", ["auth_module_id"]
        )
    if not index_exists("ix_test_cases_created_by"):
        op.create_index("ix_test_cases_created_by", "test_cases", ["created_by"])

    # Suite related indexes
    if not index_exists("ix_suite_runs_environment_id"):
        op.create_index(
            "ix_suite_runs_environment_id", "suite_runs", ["environment_id"]
        )
    if not index_exists("ix_suite_runs_created_by_id"):
        op.create_index("ix_suite_runs_created_by_id", "suite_runs", ["created_by_id"])
    if not index_exists("ix_suite_runs_status"):
        op.create_index("ix_suite_runs_status", "suite_runs", ["status"])
    if not index_exists("ix_suites_default_env_id"):
        op.create_index("ix_suites_default_env_id", "suites", ["default_env_id"])
    if not index_exists("ix_suites_created_by"):
        op.create_index("ix_suites_created_by", "suites", ["created_by"])
    if not index_exists("ix_suites_base_url_id"):
        op.create_index("ix_suites_base_url_id", "suites", ["base_url_id"])
    if not index_exists("ix_suites_default_auth_module_id"):
        op.create_index(
            "ix_suites_default_auth_module_id", "suites", ["default_auth_module_id"]
        )

    print("✅ Added missing critical performance indexes")


def downgrade() -> None:
    # Drop all indexes in reverse order
    op.drop_index("ix_suites_default_auth_module_id", "suites")
    op.drop_index("ix_suites_base_url_id", "suites")
    op.drop_index("ix_suites_created_by", "suites")
    op.drop_index("ix_suites_default_env_id", "suites")
    op.drop_index("ix_suite_runs_status", "suite_runs")
    op.drop_index("ix_suite_runs_created_by_id", "suite_runs")
    op.drop_index("ix_suite_runs_environment_id", "suite_runs")
    op.drop_index("ix_test_cases_created_by", "test_cases")
    op.drop_index("ix_test_cases_auth_module_id", "test_cases")
    op.drop_index("ix_test_cases_suite_id", "test_cases")
    op.drop_index("ix_test_versions_author_id", "test_versions")
    op.drop_index("ix_test_versions_test_id", "test_versions")
    op.drop_index("ix_step_results_verb", "step_results")
    op.drop_index("ix_step_results_status", "step_results")
    op.drop_index("ix_step_results_started_at", "step_results")
    op.drop_index("ix_runs_parent_run_id", "runs")
    op.drop_index("ix_runs_user_id", "runs")
    op.drop_index("ix_runs_environment_id", "runs")
    op.drop_index("ix_runs_suite_run_id", "runs")
    op.drop_index("ix_runs_test_version_id", "runs")

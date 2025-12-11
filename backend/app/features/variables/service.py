"""
Centralized service for managing variables across the platform.

This module provides a unified way to collect and merge variables from different sources
(organization, suite, scenario) for use in test runs and Studio sessions.
"""
from typing import Dict, Optional

from sqlalchemy.orm import Session

from backend.app.core.category_logger import LogCategory, get_logger

# Initialize logger
logger = get_logger(__name__)


def get_all_variables_for_runner(
    org_id: Optional[int] = None,
    suite_id: Optional[int] = None,
    scenario_data: Optional[Dict[str, str]] = None,
    db: Optional[Session] = None,
    base_url: Optional[str] = None,
) -> Dict[str, str]:
    """
    Get all variables for a runner session, merging from all sources.

    Variables are collected in the following precedence order (later overrides earlier):
    1. Organization variables (ORG_*)
    2. Suite variables (SUITE_*)
    3. Scenario variables (SCENARIO_*)
    4. Direct scenario data (without prefix)
    5. Base URL if provided

    Args:
        org_id: Organization ID
        suite_id: Suite ID (for suite runs)
        scenario_data: Scenario-specific variables
        db: Database session
        base_url: Base URL for the test

    Returns:
        Dictionary of environment variable names to values
    """
    env_vars: Dict[str, str] = {}

    # 1. Organization variables
    if org_id and db:
        from backend.app.features.organizations.service import (
            get_organization_variables_for_runner,
        )

        try:
            org_vars = get_organization_variables_for_runner(org_id, db) or {}
            if org_vars:
                env_vars.update(org_vars)
                logger.info(
                    f"Added {len(org_vars)} organization variables: {list(org_vars.keys())}"
                )
        except Exception as e:
            logger.warning(
                f"Failed to get organization variables: {e}",
                category=LogCategory.VARIABLES,
            )

    # 2. Suite variables
    if suite_id:
        from backend.app.features.suites.redis_variables import get_suite_variables

        try:
            suite_vars = get_suite_variables(str(suite_id)) or {}
            if suite_vars:
                # Add both with and without SUITE_ prefix
                for key, value in suite_vars.items():
                    env_vars[key] = value
                    env_vars[f"SUITE_{key}"] = value
                logger.info(
                    f"Added {len(suite_vars)} suite variables: {list(suite_vars.keys())}"
                )
        except Exception as e:
            logger.warning(
                f"Failed to get suite variables: {e}", category=LogCategory.VARIABLES
            )

    # 3. Scenario variables
    if scenario_data:
        # Add both with and without SCENARIO_ prefix for backward compatibility
        for key, value in scenario_data.items():
            str_val = str(value)
            env_vars[key] = str_val
            env_vars[f"SCENARIO_{key}"] = str_val
        logger.info(f"Added {len(scenario_data)} scenario variables")

    # 4. Base URL
    if base_url:
        env_vars["BASE_URL"] = base_url
        logger.info(f"Added BASE_URL: {base_url}", category=LogCategory.VARIABLES)

    # Log summary
    total_vars = len(env_vars)
    if total_vars > 0:
        logger.info(
            f"Total variables prepared for runner: {total_vars}",
            category=LogCategory.VARIABLES,
        )
        # Group by prefix for logging
        org_count = sum(1 for k in env_vars if k.startswith("ORG_"))
        suite_count = sum(1 for k in env_vars if k.startswith("SUITE_"))
        scenario_count = sum(1 for k in env_vars if k.startswith("SCENARIO_"))
        other_count = total_vars - org_count - suite_count - scenario_count

        logger.info(
            f"Variable breakdown: ORG={org_count}, SUITE={suite_count}, "
            f"SCENARIO={scenario_count}, OTHER={other_count}",
            category=LogCategory.VARIABLES,
        )
    else:
        logger.info("No variables to pass to runner", category=LogCategory.VARIABLES)

    return env_vars


def validate_required_variables(
    env_vars: Dict[str, str], required_vars: list[str], context: str = "test"
) -> list[str]:
    """
    Validate that required variables are present.

    Args:
        env_vars: Dictionary of available variables
        required_vars: List of required variable names
        context: Context for error messages (e.g., "test", "studio")

    Returns:
        List of missing variable names
    """
    missing_vars = []

    for var_name in required_vars:
        # Check both with and without common prefixes
        found = False
        for prefix in ["", "ORG_", "SUITE_", "SCENARIO_"]:
            if f"{prefix}{var_name}" in env_vars:
                found = True
                break

        if not found:
            missing_vars.append(var_name)

    if missing_vars:
        logger.warning(
            f"Missing required variables in {context}: {missing_vars}",
            category=LogCategory.VARIABLES,
        )

    return missing_vars

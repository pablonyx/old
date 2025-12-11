"""
Service layer for the organizations feature.
Contains business logic and orchestrates crud operations.
"""
from datetime import datetime
from typing import Dict, List, Optional

from sqlalchemy.orm import Session

from backend.app.core.category_logger import LogCategory, get_logger
from backend.app.core.crypto import crypto_service
from backend.app.features.organizations import crud
from backend.app.features.organizations.models import Membership, Organization
from backend.app.features.organizations.schemas import (
    OrganizationCreate,
    OrganizationUpdate,
    OrganizationVariable,
    OrganizationVariablesRead,
    OrganizationVariablesUpdate,
)
from backend.app.features.users.models import Role, User

logger = get_logger(__name__)


def get_organization(org_id: int, db: Session) -> Optional[Organization]:
    """Get an organization by ID."""
    logger.info(f"Retrieving organization with id={org_id}", category=LogCategory.API)
    return crud.get_organization(db, org_id)


def get_organization_by_slug(slug: str, db: Session) -> Optional[Organization]:
    """Get an organization by slug."""
    logger.info(f"Looking up organization by slug: {slug}", category=LogCategory.API)
    return crud.get_organization_by_slug(db, slug)


def create_organization(
    org_data: OrganizationCreate, user_id: int, db: Session
) -> Organization:
    """Create a new organization with the current user as owner."""
    logger.info(
        f"Creating organization: {org_data.name} for user_id={user_id}",
        category=LogCategory.API,
    )
    try:
        return crud.create_organization(db, org_data, user_id)
    except Exception as e:
        logger.warning(
            f"Failed to create organization: {str(e)}", category=LogCategory.API
        )
        raise


def update_organization(
    org_id: int, org_update: OrganizationUpdate, db: Session
) -> Optional[Organization]:
    """Update an organization's details."""
    logger.info(f"Updating organization id={org_id}", category=LogCategory.API)
    return crud.update_organization(db, org_id, org_update)


def delete_organization(org_id: int, db: Session) -> bool:
    """Delete an organization and all its associated data."""
    logger.info(f"Deleting organization id={org_id}", category=LogCategory.API)
    try:
        result: bool = crud.delete_organization(db, org_id)
        return result
    except Exception as e:
        logger.warning(
            f"Failed to delete organization: {str(e)}", category=LogCategory.API
        )
        raise


def get_organization_members_with_user_details(
    org_id: int, db: Session
) -> List[Membership]:
    """Get all active members of an organization with full user details."""
    logger.info(
        f"Retrieving members with user details for organization id={org_id}",
        category=LogCategory.API,
    )
    members: List[Membership] = crud.get_organization_members(db, org_id)
    return members


def get_organization_members(org_id: int, db: Session) -> List[Membership]:
    """Get all members of an organization with their roles."""
    logger.info(
        f"Retrieving members for organization id={org_id}", category=LogCategory.API
    )
    members: List[Membership] = crud.get_organization_members(db, org_id)
    return members


def update_member_role(
    org_id: int, user_id: int, role: Role, db: Session
) -> Optional[Membership]:
    """Update a member's role in an organization."""
    logger.info(
        f"Updating role to {role} for user_id={user_id} in organization id={org_id}",
        category=LogCategory.API,
    )
    return crud.update_member_role(db, user_id, org_id, role)


def remove_member_from_organization(org_id: int, user_id: int, db: Session) -> bool:
    """Remove a user from an organization."""
    logger.info(
        f"Removing user_id={user_id} from organization id={org_id}",
        category=LogCategory.API,
    )
    try:
        result: bool = crud.remove_organization_member(db, user_id, org_id)
        return result
    except Exception as e:
        logger.warning(
            f"Failed to remove member from organization: {str(e)}",
            category=LogCategory.API,
        )
        raise


def transfer_organization_ownership(
    org_id: int, current_owner_id: int, new_owner_id: int, db: Session
) -> bool:
    """Transfer ownership of an organization to another member."""
    logger.info(
        f"Transferring ownership of organization id={org_id} from user_id={current_owner_id} to user_id={new_owner_id}",
        category=LogCategory.API,
    )
    try:
        result: bool = crud.transfer_ownership(
            db, current_owner_id, new_owner_id, org_id
        )
        return result
    except Exception as e:
        logger.warning(
            f"Failed to transfer organization ownership: {str(e)}",
            category=LogCategory.API,
        )
        raise


# Organization Variables Management


def get_organization_variables(
    org_id: int, db: Session, include_secrets: bool = True
) -> OrganizationVariablesRead:
    """
    Get all variables for an organization.

    Args:
        org_id: Organization ID
        db: Database session
        include_secrets: Whether to include secret values (if False, they're masked)

    Returns:
        OrganizationVariablesRead with all variables
    """
    logger.info(
        f"Retrieving variables for organization id={org_id}", category=LogCategory.API
    )

    org = get_organization(org_id, db)
    if not org:
        raise ValueError(f"Organization {org_id} not found")

    # If no variables are stored yet, return empty
    if not org.variables_ciphertext:
        logger.info(
            f"No variables stored for organization {org_id}", category=LogCategory.API
        )
        return OrganizationVariablesRead(
            variables={}, updated_at=None, updated_by_email=None
        )

    try:
        # Decrypt the variables
        decrypted_data = crypto_service.decrypt_dict(org.variables_ciphertext)
        variables_dict = decrypted_data.get("variables", {})

        # Convert to OrganizationVariable objects
        variables = {}
        logger.info(f"Found {len(variables_dict)} variables for organization {org_id}")
        for name, var_data in variables_dict.items():
            var = OrganizationVariable(
                name=name,
                value=var_data["value"]
                if include_secrets or not var_data.get("is_secret", False)
                else "********",
                description=var_data.get("description"),
                is_secret=var_data.get("is_secret", False),
                created_at=var_data.get("created_at"),
                updated_at=var_data.get("updated_at"),
            )
            variables[name] = var
            logger.info(
                f"Variable {name}: is_secret={var_data.get('is_secret', False)}",
                category=LogCategory.API,
            )

        # Get updater email if available
        updater_email = None
        if org.variables_updated_by:
            updater = db.query(User).filter(User.id == org.variables_updated_by).first()
            if updater:
                updater_email = updater.email

        return OrganizationVariablesRead(
            variables=variables,
            updated_at=org.variables_updated_at,
            updated_by_email=updater_email,
        )
    except Exception as e:
        logger.warning(
            f"Failed to decrypt organization variables: {str(e)}",
            category=LogCategory.API,
        )
        raise ValueError("Failed to decrypt organization variables") from e


def update_organization_variables(
    org_id: int,
    variables_update: OrganizationVariablesUpdate,
    user_id: int,
    db: Session,
) -> OrganizationVariablesRead:
    """
    Update all variables for an organization.

    Args:
        org_id: Organization ID
        variables_update: New set of variables
        user_id: ID of user making the update
        db: Database session

    Returns:
        Updated OrganizationVariablesRead
    """
    logger.info(
        f"Updating variables for organization id={org_id} by user_id={user_id}",
        category=LogCategory.API,
    )

    org = get_organization(org_id, db)
    if not org:
        raise ValueError(f"Organization {org_id} not found")

    try:
        # Prepare data for encryption
        variables_data = {}
        now = datetime.utcnow()

        # Get existing variables to preserve created_at timestamps
        existing_vars = {}
        if org.variables_ciphertext:
            try:
                decrypted_data = crypto_service.decrypt_dict(org.variables_ciphertext)
                existing_vars = decrypted_data.get("variables", {})
            except Exception:
                # If decryption fails, start fresh
                existing_vars = {}

        # Build the variables data
        for name, var in variables_update.variables.items():
            created_at = existing_vars.get(name, {}).get("created_at", now.isoformat())
            variables_data[name] = {
                "value": var.value,
                "description": var.description,
                "is_secret": var.is_secret,
                "created_at": created_at,
                "updated_at": now.isoformat(),
            }

        # Encrypt the data
        encrypted_data = crypto_service.encrypt_dict({"variables": variables_data})

        # Update the organization
        org.variables_ciphertext = encrypted_data
        org.variables_updated_at = now
        org.variables_updated_by = user_id

        db.commit()

        # Return the updated variables
        return get_organization_variables(org_id, db, include_secrets=True)

    except Exception as e:
        db.rollback()
        logger.warning(
            f"Failed to update organization variables: {str(e)}",
            category=LogCategory.API,
        )
        raise


def delete_organization_variable(
    org_id: int, variable_name: str, user_id: int, db: Session
) -> OrganizationVariablesRead:
    """
    Delete a single variable from an organization.

    Args:
        org_id: Organization ID
        variable_name: Name of variable to delete
        user_id: ID of user making the deletion
        db: Database session

    Returns:
        Updated OrganizationVariablesRead
    """
    logger.info(
        f"Deleting variable '{variable_name}' from organization id={org_id}",
        category=LogCategory.API,
    )

    # Get current variables
    current_vars = get_organization_variables(org_id, db, include_secrets=True)

    # Remove the variable
    if variable_name in current_vars.variables:
        del current_vars.variables[variable_name]

        # Update with the reduced set
        variables_update = OrganizationVariablesUpdate(variables=current_vars.variables)
        return update_organization_variables(org_id, variables_update, user_id, db)
    else:
        raise ValueError(f"Variable '{variable_name}' not found")


def add_or_update_organization_variable(
    org_id: int,
    variable_name: str,
    variable: OrganizationVariable,
    user_id: int,
    db: Session,
) -> OrganizationVariablesRead:
    """
    Add or update a single variable for an organization.

    Args:
        org_id: Organization ID
        variable_name: Name of variable
        variable: Variable data
        user_id: ID of user making the update
        db: Database session

    Returns:
        Updated OrganizationVariablesRead
    """
    logger.info(
        f"Adding/updating variable '{variable_name}' for organization id={org_id}",
        category=LogCategory.API,
    )

    # Get current variables
    current_vars = get_organization_variables(org_id, db, include_secrets=True)

    # Add or update the variable
    current_vars.variables[variable_name] = variable

    # Update with the new set
    variables_update = OrganizationVariablesUpdate(variables=current_vars.variables)
    return update_organization_variables(org_id, variables_update, user_id, db)


def get_organization_variables_for_runner(org_id: int, db: Session) -> Dict[str, str]:
    """
    Get organization variables formatted as environment variables for the runner.

    Variables are prefixed with ORG_ to distinguish them from other env vars.
    Secret values are included since they need to be passed to the runner.

    Args:
        org_id: Organization ID
        db: Database session

    Returns:
        Dict of environment variable names to values
    """
    logger.info(
        f"Getting organization variables for runner, org_id={org_id}",
        category=LogCategory.API,
    )

    try:
        org_vars = get_organization_variables(org_id, db, include_secrets=True)

        # Convert to env var format
        env_vars = {}
        for name, var in org_vars.variables.items():
            # Prefix with ORG_ to avoid conflicts
            env_var_name = f"ORG_{name}"
            env_vars[env_var_name] = var.value

        logger.info(f"Prepared {len(env_vars)} organization variables for runner")
        return env_vars

    except Exception as e:
        logger.warning(
            f"Failed to get organization variables for runner: {str(e)}",
            category=LogCategory.API,
        )
        # Return empty dict on error to not block test execution
        return {}

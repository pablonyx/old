"""
CRUD operations for organizational scenario tables.
"""
import csv
import io
from typing import Any, Dict, List, Optional

from sqlalchemy import func
from sqlalchemy.orm import Session, joinedload

from backend.app.features.scenario_tables.models import (
    ScenarioTable,
    TestScenarioTableLink,
)
from backend.app.features.scenario_tables.schemas import (
    CsvImportOptions,
    CsvImportResult,
    ScenarioTableCreate,
    ScenarioTableUpdate,
)


def create_scenario_table(
    db: Session,
    scenario_table: ScenarioTableCreate,
    organization_id: int,
    created_by: Optional[int] = None,
) -> ScenarioTable:
    """Create a new scenario table."""
    db_scenario_table = ScenarioTable(
        organization_id=organization_id,
        name=scenario_table.name,
        description=scenario_table.description,
        columns=[col.model_dump() for col in scenario_table.columns],
        scenarios=[scenario.model_dump() for scenario in scenario_table.scenarios],
        created_by=created_by,
    )
    db.add(db_scenario_table)
    db.commit()
    db.refresh(db_scenario_table)
    return db_scenario_table


def get_scenario_table(
    db: Session, scenario_table_id: int, organization_id: int
) -> Optional[ScenarioTable]:
    """Get a scenario table by ID."""
    return (
        db.query(ScenarioTable)
        .filter(
            ScenarioTable.id == scenario_table_id,
            ScenarioTable.organization_id == organization_id,
        )
        .first()
    )


def get_scenario_tables(
    db: Session,
    organization_id: int,
    skip: int = 0,
    limit: int = 100,
) -> List[ScenarioTable]:
    """Get all scenario tables for an organization."""
    result: List[ScenarioTable] = (
        db.query(ScenarioTable)
        .filter(ScenarioTable.organization_id == organization_id)
        .offset(skip)
        .limit(limit)
        .all()
    )
    return result


def update_scenario_table(
    db: Session,
    scenario_table_id: int,
    scenario_table_update: ScenarioTableUpdate,
    organization_id: int,
) -> Optional[ScenarioTable]:
    """Update a scenario table."""
    db_scenario_table = get_scenario_table(db, scenario_table_id, organization_id)
    if not db_scenario_table:
        return None

    update_data = scenario_table_update.model_dump(exclude_unset=True)

    # Convert column and scenario objects to dicts
    if "columns" in update_data:
        update_data["columns"] = [
            col.model_dump() for col in scenario_table_update.columns
        ]
    if "scenarios" in update_data:
        update_data["scenarios"] = [
            scenario.model_dump() for scenario in scenario_table_update.scenarios
        ]

    for field, value in update_data.items():
        setattr(db_scenario_table, field, value)

    db.commit()
    db.refresh(db_scenario_table)
    return db_scenario_table


def delete_scenario_table(
    db: Session, scenario_table_id: int, organization_id: int
) -> bool:
    """Delete a scenario table."""
    db_scenario_table = get_scenario_table(db, scenario_table_id, organization_id)
    if not db_scenario_table:
        return False

    db.delete(db_scenario_table)
    db.commit()
    return True


def link_test_to_scenario_table(
    db: Session,
    test_id: int,
    scenario_table_id: int,
    enabled: bool = True,
) -> TestScenarioTableLink:
    """Link a test to a scenario table."""
    # Check if link already exists
    existing_link = (
        db.query(TestScenarioTableLink)
        .filter(
            TestScenarioTableLink.test_id == test_id,
            TestScenarioTableLink.scenario_table_id == scenario_table_id,
        )
        .first()
    )

    if existing_link:
        existing_link.enabled = enabled
        db.commit()
        db.refresh(existing_link)
        return existing_link

    # Create new link
    db_link = TestScenarioTableLink(
        test_id=test_id,
        scenario_table_id=scenario_table_id,
        enabled=enabled,
    )
    db.add(db_link)
    db.commit()
    db.refresh(db_link)
    return db_link


def unlink_test_from_scenario_table(
    db: Session,
    test_id: int,
    scenario_table_id: int,
) -> bool:
    """Unlink a test from a scenario table."""
    db_link = (
        db.query(TestScenarioTableLink)
        .filter(
            TestScenarioTableLink.test_id == test_id,
            TestScenarioTableLink.scenario_table_id == scenario_table_id,
        )
        .first()
    )

    if not db_link:
        return False

    db.delete(db_link)
    db.commit()
    return True


def get_test_scenario_tables(db: Session, test_id: int) -> List[TestScenarioTableLink]:
    """Get all scenario tables linked to a test."""
    result: List[TestScenarioTableLink] = (
        db.query(TestScenarioTableLink)
        .options(joinedload(TestScenarioTableLink.scenario_table))
        .filter(TestScenarioTableLink.test_id == test_id)
        .all()
    )
    return result


def get_scenario_table_with_counts(
    db: Session, organization_id: int
) -> List[Dict[str, Any]]:
    """Get scenario tables with counts."""
    # Query with counts
    results = (
        db.query(
            ScenarioTable,
            func.jsonb_array_length(ScenarioTable.scenarios).label("scenario_count"),
            func.count(TestScenarioTableLink.id).label("linked_test_count"),
        )
        .outerjoin(
            TestScenarioTableLink,
            ScenarioTable.id == TestScenarioTableLink.scenario_table_id,
        )
        .filter(ScenarioTable.organization_id == organization_id)
        .group_by(ScenarioTable.id)
        .all()
    )

    return [
        {
            "id": st.id,
            "name": st.name,
            "description": st.description,
            "created_at": st.created_at,
            "scenario_count": scenario_count or 0,
            "linked_test_count": linked_test_count or 0,
        }
        for st, scenario_count, linked_test_count in results
    ]


def import_csv_to_scenario_table(
    db: Session,
    scenario_table_id: int,
    csv_content: str,
    options: CsvImportOptions,
    organization_id: int,
) -> CsvImportResult:
    """Import CSV data into scenario table."""
    # Validate scenario table exists and belongs to org
    scenario_table = get_scenario_table(db, scenario_table_id, organization_id)
    if not scenario_table:
        return CsvImportResult(
            success=False,
            imported_count=0,
            failed_count=0,
            total_rows=0,
            errors=[{"error": "Scenario table not found"}],
        )

    # Parse CSV content
    csv_file = io.StringIO(csv_content)
    reader = csv.DictReader(csv_file)

    imported_count = 0
    failed_count = 0
    errors = []
    warnings = []

    # Get existing columns
    existing_columns = {col["name"]: col for col in scenario_table.columns}

    # If replace_existing, clear existing scenarios
    if options.replace_existing:
        scenario_table.scenarios = []

    # Process each row
    rows = list(reader)
    total_rows = len(rows)

    for row_num, row in enumerate(rows, 1):
        try:
            # Map columns if mapping provided
            if options.column_mapping:
                mapped_row = {}
                for csv_col, table_col in options.column_mapping.items():
                    if csv_col in row:
                        mapped_row[table_col] = row[csv_col]
                row = mapped_row

            # Validate required columns
            for col_name, col_def in existing_columns.items():
                if col_def.get("required", True) and not row.get(col_name):
                    errors.append(
                        {
                            "row": row_num,
                            "error": f"Missing required column: {col_name}",
                        }
                    )
                    failed_count += 1
                    continue

            # Create scenario row
            scenario_id = (
                f"imported-{scenario_table_id}-{len(scenario_table.scenarios) + 1}"
            )
            scenario_name = row.get(
                "scenario_name", f"Scenario {len(scenario_table.scenarios) + 1}"
            )

            # Extract data for columns (excluding scenario_name if it exists)
            scenario_data = {
                k: v
                for k, v in row.items()
                if k != "scenario_name" and k in existing_columns
            }

            # Check for enabled field
            enabled = True
            if "enabled" in row:
                enabled_str = row["enabled"].lower()
                enabled = enabled_str in ["true", "yes", "1", "on"]
                scenario_data.pop(
                    "enabled", None
                )  # Remove from data as it's a separate field

            new_scenario = {
                "id": scenario_id,
                "name": scenario_name,
                "enabled": enabled,
                "data": scenario_data,
            }

            # Append to scenarios
            if scenario_table.scenarios is None:
                scenario_table.scenarios = []
            scenario_table.scenarios.append(new_scenario)
            imported_count += 1

        except Exception as e:
            errors.append(
                {
                    "row": row_num,
                    "error": str(e),
                }
            )
            failed_count += 1

    # Check for unmapped columns
    if rows and not options.column_mapping:
        csv_columns = set(rows[0].keys())
        table_columns = set(existing_columns.keys())
        unmapped = csv_columns - table_columns - {"scenario_name", "enabled"}
        if unmapped:
            warnings.append(f"Unmapped columns in CSV: {', '.join(unmapped)}")

    # Save changes
    db.commit()
    db.refresh(scenario_table)

    return CsvImportResult(
        success=imported_count > 0,
        imported_count=imported_count,
        failed_count=failed_count,
        total_rows=total_rows,
        errors=errors,
        warnings=warnings,
    )

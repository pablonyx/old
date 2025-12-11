"""Export service module."""

import json
import os
import zipfile
from typing import Any, Dict, List, Optional

from sqlalchemy.orm import Session

from backend.app.core.category_logger import get_logger
from backend.app.features.export.exporters.playwright import (
    generate_github_workflow,
    generate_helper_file,
    generate_playwright_config,
    to_playwright_ts,
)

# Replace legacy crud imports with feature module imports
from backend.app.features.suites.crud import get_suite_with_tests

logger = get_logger(__name__)
from backend.app.features.tests.crud import get_test_by_slug_with_latest_version
from backend.app.features.tests.models import Step, TestCase, TestVersion


def generate_playwright_code(
    step_payloads: List[Dict[str, Any]], meta: Dict[str, Any]
) -> str:
    """Generate Playwright TypeScript code based on step payloads and metadata."""
    code: str = to_playwright_ts(step_payloads, meta)
    return code


def generate_test_project_files(
    temp_dir: str, test_code: str, slug: str, meta: Dict[str, Any]
) -> None:
    """Generate all files required for a complete Playwright test project."""
    # Create test directory structure
    os.makedirs(os.path.join(temp_dir, "tests"), exist_ok=True)
    os.makedirs(os.path.join(temp_dir, ".github", "workflows"), exist_ok=True)

    # Write test file
    test_file_path = os.path.join(
        temp_dir, "tests", f"{slug.replace('-', '_')}.spec.ts"
    )
    with open(test_file_path, "w") as f:
        f.write(test_code)

    # Generate helper file
    helper_code = generate_helper_file()
    helper_file_path = os.path.join(temp_dir, "helpers.ts")
    with open(helper_file_path, "w") as f:
        f.write(helper_code)

    # Generate Playwright config
    config_code = generate_playwright_config(meta.get("base_url") or "")
    config_file_path = os.path.join(temp_dir, "playwright.config.ts")
    with open(config_file_path, "w") as f:
        f.write(config_code)

    # Generate GitHub workflow
    workflow_code = generate_github_workflow()
    workflow_file_path = os.path.join(
        temp_dir, ".github", "workflows", "playwright.yml"
    )
    with open(workflow_file_path, "w") as f:
        f.write(workflow_code)

    # Generate package.json
    package_json = {
        "name": f"{slug}-tests",
        "version": "1.0.0",
        "description": f"Playwright tests for {meta['name']}",
        "scripts": {"test": "playwright test", "test:ui": "playwright test --ui"},
        "dependencies": {"@playwright/test": "^1.40.0"},
    }
    with open(os.path.join(temp_dir, "package.json"), "w") as f:
        json.dump(package_json, f, indent=2)

    # Generate README.md
    readme = f"""# {meta['name']} Tests

Automated tests built with Playwright.

## Setup

1. Install dependencies:
   ```bash
   npm install
   ```

2. Install Playwright browsers:
   ```bash
   npx playwright install --with-deps
   ```

3. Set environment variables:
   ```bash
   export BASE_URL={meta.get('base_url') or 'https://your-site.com'}
   export EMAIL=your-test-email@example.com
   export PASSWORD=your-password
   ```

## Running Tests

Run all tests:
```bash
npm test
```

Run with UI mode:
```bash
npm run test:ui
```

## CI/CD Integration

This project includes a GitHub Actions workflow configuration in `.github/workflows/playwright.yml`.
"""
    with open(os.path.join(temp_dir, "README.md"), "w") as f:
        f.write(readme)


def get_test_steps_and_meta(
    db: Session, org_id: int, slug: str, branch: Optional[str] = None
) -> Optional[Dict[str, Any]]:
    """Get test steps and metadata from the database."""
    # Get test and its latest version
    result = get_test_by_slug_with_latest_version(db, org_id, slug, branch)

    if not result or not result.get("version"):
        return None

    # Get all steps for the version
    steps = (
        db.query(Step)
        .filter(Step.version_id == result["version"].id)
        .order_by(Step.order)
        .all()
    )

    # Extract step payloads
    step_payloads = [step.payload for step in steps]

    # Create test metadata
    meta = {
        "name": result["test"].name,
        "description": result["test"].description,
        "slug": result["test"].slug,
        "base_url": result["test"].suite.base_url.url
        if result["test"].suite and result["test"].suite.base_url
        else None,
    }

    return {
        "test": result["test"],
        "version": result["version"],
        "step_payloads": step_payloads,
        "meta": meta,
    }


def create_zip_from_directory(temp_dir: str, zip_path: str) -> None:
    """Create a ZIP file from the contents of a directory."""
    with zipfile.ZipFile(zip_path, "w") as zipf:
        # Add all files
        for root, _, files in os.walk(temp_dir):
            for file in files:
                if file.endswith(".zip"):  # Skip the zip file itself
                    continue

                file_path = os.path.join(root, file)
                arcname = os.path.relpath(file_path, temp_dir)
                zipf.write(file_path, arcname)


def get_test_files_for_suite(
    db: Session, suite_id: int, org_id: int
) -> Optional[Dict[str, Any]]:
    """Get test files for a suite."""
    # Get the suite with tests
    suite_with_tests = get_suite_with_tests(db, suite_id, org_id)

    if not suite_with_tests or not suite_with_tests.get("suite"):
        return None

    suite = suite_with_tests["suite"]
    test_ids = suite_with_tests.get("test_ids", [])

    if not test_ids:
        return None

    # For each test, get the latest version and generate code
    test_files = []
    base_url = None

    for test_id in test_ids:
        test_case = db.query(TestCase).filter(TestCase.id == test_id).first()
        if not test_case:
            continue

        # Get latest version
        latest_version = (
            db.query(TestVersion)
            .filter(TestVersion.test_id == test_id)
            .order_by(TestVersion.version_int.desc())
            .first()
        )

        if not latest_version:
            continue

        # Get steps
        steps = (
            db.query(Step)
            .filter(Step.version_id == latest_version.id)
            .order_by(Step.order)
            .all()
        )

        # Extract step payloads
        step_payloads = [step.payload for step in steps]

        # Create test metadata
        meta = {
            "name": test_case.name,
            "description": test_case.description,
            "slug": test_case.slug,
            "base_url": test_case.suite.base_url.url
            if test_case.suite and test_case.suite.base_url
            else None,
        }

        # Track base URL for config (use the first non-null one we find)
        if test_case.suite and test_case.suite.base_url and not base_url:
            base_url = test_case.suite.base_url.url

        # Generate code
        try:
            playwright_code = to_playwright_ts(step_payloads, meta)
            test_files.append(
                {
                    "test_name": meta["name"],
                    "code": playwright_code,
                    "file_name": f"{test_case.slug.replace('-', '_')}.spec.ts",
                    "meta": meta,
                    "step_payloads": step_payloads,
                }
            )
        except Exception as e:
            # Skip failed tests but continue with others
            logger.warning("Failed to generate code for test", slug=test_case.slug, error=str(e))

    return {"suite": suite, "test_files": test_files, "base_url": base_url}

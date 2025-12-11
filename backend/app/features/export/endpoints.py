import json
import os
import tempfile
import zipfile
from typing import Any, Dict

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, status
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from backend.app.core.category_logger import get_logger
from backend.app.db.session import get_db

logger = get_logger(__name__)
from backend.app.dependencies import get_current_org, get_current_user
from backend.app.features.export.exporters.playwright import (
    generate_github_workflow,
    generate_helper_file,
    generate_playwright_config,
    to_playwright_ts,
)
from backend.app.features.export.schemas import SuiteExportResponse, TestExportResponse
from backend.app.features.organizations.schemas import OrganizationRead
from backend.app.features.suites.crud import get_suite_with_tests
from backend.app.features.tests.crud import get_test_by_slug_with_latest_version
from backend.app.features.tests.models import Step, TestCase, TestVersion
from backend.app.features.users.schemas import SessionResponse

router = APIRouter(prefix="/export", tags=["export"])


@router.get("/playwright/{slug}", response_model=TestExportResponse)
def export_test_to_playwright(
    slug: str,
    branch: str = "main",
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> Dict[str, Any]:
    """
    Generate Playwright TypeScript code for a single test.
    """
    # Get test and its latest version
    result = get_test_by_slug_with_latest_version(db, org.id, slug, branch)

    if not result or not result.get("version"):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Test not found or has no versions",
        )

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

    # Generate the Playwright code
    try:
        playwright_code = to_playwright_ts(step_payloads, meta)

        # Return the generated code
        return {
            "test_name": meta["name"],
            "code": playwright_code,
            "file_name": f"{slug.replace('-', '_')}.spec.ts",
        }
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to generate Playwright code: {str(e)}",
        ) from e


@router.get("/playwright/{slug}/download", response_class=FileResponse)
async def download_playwright_test(
    slug: str,
    branch: str = "main",
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
    background_tasks: BackgroundTasks = BackgroundTasks(),
) -> FileResponse:
    """
    Download a complete Playwright test project as a ZIP file.
    """
    # Get test and its latest version
    result = get_test_by_slug_with_latest_version(db, org.id, slug, branch)

    if not result or not result.get("version"):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Test not found or has no versions",
        )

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

    # Create temp directory for files
    temp_dir = tempfile.mkdtemp()
    zip_path = os.path.join(temp_dir, f"{slug}_playwright.zip")

    # Generate the test file
    try:
        # Create test directory structure
        os.makedirs(os.path.join(temp_dir, "tests"), exist_ok=True)
        os.makedirs(os.path.join(temp_dir, ".github", "workflows"), exist_ok=True)

        # Generate test file
        test_code = to_playwright_ts(step_payloads, meta)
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

        # Create the ZIP file
        with zipfile.ZipFile(zip_path, "w") as zipf:
            # Add all files
            for root, _, files in os.walk(temp_dir):
                for file in files:
                    if file.endswith(".zip"):  # Skip the zip file itself
                        continue

                    file_path = os.path.join(root, file)
                    arcname = os.path.relpath(file_path, temp_dir)
                    zipf.write(file_path, arcname)

        # Clean up the temp directory when done
        def cleanup_temp_dir() -> None:
            import shutil

            shutil.rmtree(temp_dir, ignore_errors=True)

        background_tasks.add_task(cleanup_temp_dir)

        return FileResponse(
            zip_path,
            media_type="application/zip",
            filename=f"{slug}_playwright.zip",
            background=background_tasks,
        )

    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to generate Playwright download: {str(e)}",
        ) from e


@router.get("/playwright/suite/{suite_id}", response_model=SuiteExportResponse)
def export_suite_to_playwright(
    suite_id: int,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
) -> Dict[str, Any]:
    """
    Generate Playwright TypeScript code for all tests in a suite.
    """
    # Get the suite with tests
    suite_with_tests = get_suite_with_tests(db, suite_id, org.id)

    if not suite_with_tests or not suite_with_tests.get("suite"):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Suite with ID {suite_id} not found",
        )

    suite = suite_with_tests["suite"]
    test_ids = suite_with_tests.get("test_ids", [])

    if not test_ids:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Suite contains no tests"
        )

    # For each test, get the latest version and generate code
    test_files = []
    base_url = None

    for test_id in test_ids:
        logger.debug("Processing test for export", test_id=test_id)
        test_case = db.query(TestCase).filter(TestCase.id == test_id).first()
        if not test_case:
            logger.debug("Test case not found", test_id=test_id)
            continue

        # Get latest version
        latest_version = (
            db.query(TestVersion)
            .filter(TestVersion.test_id == test_id)
            .order_by(TestVersion.version_int.desc())
            .first()
        )

        if not latest_version:
            logger.debug("Latest version not found", test_id=test_id)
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
        if test_case.suite.base_url and not base_url:
            base_url = test_case.suite.base_url.url

        # Generate code
        try:
            playwright_code = to_playwright_ts(step_payloads, meta)
            test_files.append(
                {
                    "test_name": meta["name"],
                    "code": playwright_code,
                    "file_name": f"{test_case.slug.replace('-', '_')}.spec.ts",
                }
            )
        except Exception as e:
            # Skip failed tests but continue with others
            logger.warning("Failed to generate code for test", slug=test_case.slug, error=str(e))

    if not test_files:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="There were no valid tests found in the suite",
        )

    # Return all test files and metadata
    return {
        "suite_name": suite.name,
        "suite_description": suite.description,
        "test_files": test_files,
        "test_count": len(test_files),
        "base_url": base_url,
    }


@router.get("/playwright/suite/{suite_id}/download", response_class=FileResponse)
async def download_playwright_suite(
    suite_id: int,
    db: Session = Depends(get_db),
    user_data: SessionResponse = Depends(get_current_user),
    org: OrganizationRead = Depends(get_current_org),
    background_tasks: BackgroundTasks = BackgroundTasks(),
) -> FileResponse:
    """
    Download a complete Playwright project for all tests in a suite as a ZIP file.
    """
    # Get the suite with tests
    suite_with_tests = get_suite_with_tests(db, suite_id, org.id)

    if not suite_with_tests or not suite_with_tests.get("suite"):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Suite with ID {suite_id} not found",
        )

    suite = suite_with_tests["suite"]
    test_ids = suite_with_tests.get("test_ids", [])

    if not test_ids:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST, detail="Suite contains no tests"
        )

    # Create temp directory for files
    temp_dir = tempfile.mkdtemp()
    suite_slug = "".join(
        c if c.isalnum() or c == "-" else "_" for c in suite.name.lower()
    ).replace(" ", "-")
    zip_path = os.path.join(temp_dir, f"{suite_slug}_playwright.zip")

    # Create directory structure
    os.makedirs(os.path.join(temp_dir, "tests"), exist_ok=True)
    os.makedirs(os.path.join(temp_dir, ".github", "workflows"), exist_ok=True)

    # Track base URL for config
    base_url = None

    # Generate test files
    test_count = 0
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

        # Track base URL (use the first non-null one we find)
        if test_case.suite.base_url and not base_url:
            base_url = test_case.suite.base_url.url

        # Generate code
        try:
            test_code = to_playwright_ts(step_payloads, meta)
            test_file_path = os.path.join(
                temp_dir, "tests", f"{test_case.slug.replace('-', '_')}.spec.ts"
            )
            with open(test_file_path, "w") as f:
                f.write(test_code)
            test_count += 1
        except Exception as e:
            # Skip failed tests but continue with others
            logger.warning("Failed to generate code for test in ZIP export", slug=test_case.slug, error=str(e))

    if test_count == 0:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Could not generate code for any tests in the suite",
        )

    try:
        # Generate helper file
        helper_code = generate_helper_file()
        helper_file_path = os.path.join(temp_dir, "helpers.ts")
        with open(helper_file_path, "w") as f:
            f.write(helper_code)

        # Generate Playwright config
        if not base_url:
            raise Exception("No base URL found for suite")

        config_code = generate_playwright_config(base_url)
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
            "name": f"{suite_slug}-tests",
            "version": "1.0.0",
            "description": f"Playwright tests for {suite.name}",
            "scripts": {"test": "playwright test", "test:ui": "playwright test --ui"},
            "dependencies": {"@playwright/test": "^1.40.0"},
        }
        with open(os.path.join(temp_dir, "package.json"), "w") as f:
            json.dump(package_json, f, indent=2)

        # Generate README.md
        readme = f"""# {suite.name} Test Suite

Automated tests built with Playwright.

## Suite Description
{suite.description or 'A collection of automated browser tests.'}

## Suite Contents
This suite contains {test_count} tests.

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
   export BASE_URL={base_url or 'https://your-site.com'}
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

        # Create the ZIP file
        with zipfile.ZipFile(zip_path, "w") as zipf:
            # Add all files
            for root, _, files in os.walk(temp_dir):
                for file in files:
                    if file.endswith(".zip"):  # Skip the zip file itself
                        continue

                    file_path = os.path.join(root, file)
                    arcname = os.path.relpath(file_path, temp_dir)
                    zipf.write(file_path, arcname)

        # Clean up the temp directory when done
        def cleanup_temp_dir() -> None:
            import shutil

            shutil.rmtree(temp_dir, ignore_errors=True)

        background_tasks.add_task(cleanup_temp_dir)

        return FileResponse(
            zip_path,
            media_type="application/zip",
            filename=f"{suite_slug}_playwright.zip",
            background=background_tasks,
        )

    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to generate Playwright suite download: {str(e)}",
        ) from e

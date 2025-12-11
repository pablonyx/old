from unittest.mock import MagicMock, patch

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.app.features.apikeys.models import ApiKey
from backend.app.features.runs.models import RunTrigger
from backend.app.features.suites.endpoints import create_new_suite_run, router


@pytest.fixture
def app() -> FastAPI:
    app = FastAPI()
    app.include_router(router)
    return app


@pytest.fixture
def client(app: FastAPI) -> TestClient:
    return TestClient(app)


def test_create_suite_run_with_user() -> None:
    # Mock dependencies
    user = MagicMock()
    user.default_org_id = 1
    user.id = 123

    actor = ("user", {"user": user})
    suite_run = MagicMock()
    suite_run.suite_id = 456

    db = MagicMock()
    db.query.return_value.filter.return_value.first.return_value = (
        MagicMock()
    )  # Mock suite

    with patch(
        "backend.app.features.suites.endpoints.create_suite_run",
        return_value=MagicMock(),
    ) as mock_create, patch(
        "backend.app.features.suites.endpoints.celery_app.send_task"
    ):
        create_new_suite_run(456, suite_run, actor, db)

        # Verify create_suite_run was called with user ID
        mock_create.assert_called_once()
        args, kwargs = mock_create.call_args
        # user_id is the third positional argument (index 2)
        assert args[2] == 123


def test_create_suite_run_with_api_key() -> None:
    # Mock dependencies
    api_key = MagicMock(spec=ApiKey)
    api_key.organization_id = 1

    actor = ("key", api_key)
    suite_run = MagicMock()
    suite_run.suite_id = 456

    db = MagicMock()
    db.query.return_value.filter.return_value.first.return_value = (
        MagicMock()
    )  # Mock suite

    with patch(
        "backend.app.features.suites.endpoints.create_suite_run",
        return_value=MagicMock(),
    ) as mock_create, patch(
        "backend.app.features.suites.endpoints.celery_app.send_task"
    ):
        create_new_suite_run(456, suite_run, actor, db)

        # Verify create_suite_run was called with None for user_id
        mock_create.assert_called_once()
        args, kwargs = mock_create.call_args
        # user_id is the third positional argument (index 2)
        assert args[2] is None


def test_create_suite_run_with_ci_meta() -> None:
    # Mock dependencies
    api_key = MagicMock(spec=ApiKey)
    api_key.organization_id = 1

    actor = ("key", api_key)
    suite_run = MagicMock()
    suite_run.suite_id = 456
    suite_run.trigger = RunTrigger.ci_push
    suite_run.ci_meta = {
        "commit": "abc123",
        "branch": "main",
        "run_url": "https://github.com/org/repo/actions/runs/123",
    }

    db = MagicMock()
    db.query.return_value.filter.return_value.first.return_value = (
        MagicMock()
    )  # Mock suite

    with patch(
        "backend.app.features.suites.endpoints.create_suite_run",
        return_value=MagicMock(),
    ) as mock_create, patch(
        "backend.app.features.suites.endpoints.celery_app.send_task"
    ):
        create_new_suite_run(456, suite_run, actor, db)

        # Verify CI metadata was passed through
        mock_create.assert_called_once()
        args, kwargs = mock_create.call_args
        assert mock_create.call_args[0][0] is db
        assert mock_create.call_args[0][1] is suite_run

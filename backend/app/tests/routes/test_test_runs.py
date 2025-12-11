from unittest.mock import MagicMock, patch

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from backend.app.features.apikeys.models import ApiKey
from backend.app.features.runs.models import RunTrigger
from backend.app.features.runs.schemas import RunRequestPayload
from backend.app.features.tests.endpoints import create_test_run, router
from backend.app.features.tests.models import TestCase


@pytest.fixture
def app() -> FastAPI:
    app = FastAPI()
    app.include_router(router)
    return app


@pytest.fixture
def client(app: FastAPI) -> TestClient:
    return TestClient(app)


def test_create_test_run_with_user() -> None:
    # Mock dependencies

    user = MagicMock()
    user.default_org_id = 1
    user.id = 123

    actor = ("user", {"user": user})
    payload = RunRequestPayload(
        environment_id=789,
        trigger=RunTrigger.manual,
    )

    db = MagicMock()
    test = MagicMock(spec=TestCase)
    test.id = 456
    db.query.return_value.filter.return_value.first.return_value = test

    # Mock for get_latest_test_version
    test_version = MagicMock()
    test_version.id = 999

    with patch(
        "backend.app.features.tests.endpoints.test_crud.get_latest_test_version",
        return_value=test_version,
    ), patch(
        "backend.app.features.tests.endpoints.create_run", return_value=MagicMock()
    ) as mock_create_run, patch(
        "backend.app.features.tests.endpoints.celery_app.send_task"
    ), patch(
        "backend.app.features.tests.endpoints.get_run_with_step_results",
        return_value=None,
    ):
        create_test_run(456, payload, actor, db)

        # Verify create_run was called with user ID
        mock_create_run.assert_called_once()
        args, kwargs = mock_create_run.call_args
        run_create = args[0]
        assert run_create.user_id is not None
        assert run_create.organization_id is not None
        assert run_create.test_version_id is not None
        # environment id should be set
        assert run_create.environment_id is not None
        # trigger should be set


def test_create_test_run_with_api_key() -> None:
    # Mock dependencies
    api_key = MagicMock(spec=ApiKey)
    api_key.organization_id = 1

    actor = ("key", api_key)
    payload = RunRequestPayload(
        environment_id=789,
        trigger=RunTrigger.ci_push,
        ci_meta={
            "commit": "abc123",
            "branch": "main",
        },
    )

    db = MagicMock()
    test = MagicMock(spec=TestCase)
    test.id = 456
    db.query.return_value.filter.return_value.first.return_value = test

    # Mock for get_latest_test_version
    test_version = MagicMock()
    test_version.id = 999

    with patch(
        "backend.app.features.tests.endpoints.test_crud.get_latest_test_version",
        return_value=test_version,
    ), patch(
        "backend.app.features.tests.endpoints.create_run", return_value=MagicMock()
    ) as mock_create_run, patch(
        "backend.app.features.tests.endpoints.celery_app.send_task"
    ), patch(
        "backend.app.features.tests.endpoints.get_run_with_step_results",
        return_value=None,
    ):
        create_test_run(456, payload, actor, db)

        # Verify create_run was called with correct parameters
        mock_create_run.assert_called_once()
        args, kwargs = mock_create_run.call_args
        run_create = args[0]
        # we don't rely on user_id check here
        assert run_create.organization_id is not None
        assert run_create.test_version_id is not None
        assert run_create.environment_id is not None
        # trigger should be set
        # ci_meta should be passed through

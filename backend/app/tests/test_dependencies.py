from typing import Tuple
from unittest.mock import MagicMock, patch

import pytest
from fastapi import HTTPException

from backend.app.dependencies import (
    get_actor,
    optional_api_key,
    optional_user,
)
from backend.app.features.users.schemas import (
    SessionMembership,
    SessionOrganization,
    SessionResponse,
    SessionUser,
)


@pytest.fixture
def mock_user() -> SessionResponse:
    # Create a proper SessionResponse object for testing
    return SessionResponse(
        user=SessionUser(
            id=1,
            email="test@example.com",
            first_name="Test",
            last_name="User",
            profile_picture_url=None,
            default_org_id=1,
            role="member",
        ),
        current_org=SessionOrganization(
            id=1, name="Test Org", slug="test-org", logo_url=None, created_at=None
        ),
        memberships=[
            SessionMembership(
                user_id=1,
                organization_id=1,
                organization_name="Test Org",
                role="member",
            )
        ],
    )


@pytest.fixture
def mock_api_key() -> MagicMock:
    api_key = MagicMock()
    return api_key


def test_optional_user_returns_none_on_exception() -> None:
    with patch(
        "backend.app.dependencies.get_current_user",
        side_effect=HTTPException(status_code=401, detail="Unauthorized"),
    ):
        result = optional_user()
        assert result is None


def test_optional_api_key_returns_none_on_exception() -> None:
    with patch(
        "backend.app.dependencies.get_api_key",
        side_effect=HTTPException(status_code=401, detail="Unauthorized"),
    ):
        result = optional_api_key()
        assert result is None


def test_get_actor_with_user(mock_user: SessionResponse) -> Tuple[str, SessionResponse]:
    actor_type, actor_data = get_actor(user=mock_user, api_key=None)
    assert actor_type == "user"
    assert actor_data == mock_user
    return actor_type, actor_data


def test_get_actor_with_api_key(mock_api_key: MagicMock) -> Tuple[str, MagicMock]:
    actor_type, actor_data = get_actor(user=None, api_key=mock_api_key)
    assert actor_type == "key"
    assert actor_data == mock_api_key
    return actor_type, actor_data


def test_get_actor_no_auth() -> None:
    with pytest.raises(HTTPException):
        get_actor(user=None, api_key=None)



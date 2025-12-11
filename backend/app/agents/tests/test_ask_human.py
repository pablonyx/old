"""Tests for the ask_human functionality in the test generator agent."""

import asyncio
import pytest
from unittest.mock import AsyncMock, MagicMock

from backend.app.agents.test_generator import TestGeneratorAgent, ClarificationRequest, ClarificationResponse


@pytest.mark.asyncio
async def test_ask_human_basic() -> None:
    """Test basic ask_human functionality."""
    # Mock WebSocket connections
    runner_ws = AsyncMock()
    ui_ws = AsyncMock()

    # Create agent
    agent = TestGeneratorAgent(
        job_id="test-123",
        goal="Test login functionality",
        base_url="https://example.com",
        runner_ws=runner_ws,
        ui_ws=ui_ws
    )

    # Mock UI WebSocket to return a response
    ui_ws.send_json = AsyncMock()
    ui_ws.receive_json = AsyncMock(return_value={
        "event": "clarification_answer",
        "answer": "Use the primary button"
    })

    # Test clarification request
    request = ClarificationRequest(
        question="Which button should I click?",
        options=["Primary button", "Secondary button", "Cancel button"]
    )

    response = await agent._ask_human(request)

    # Verify the clarification was sent to UI
    ui_ws.send_json.assert_called_once()
    sent_data = ui_ws.send_json.call_args[0][0]
    assert sent_data["event"] == "clarification_needed"
    assert sent_data["question"] == "Which button should I click?"
    assert sent_data["options"] == ["Primary button", "Secondary button", "Cancel button"]

    # Verify response
    assert response.answer == "Use the primary button"


@pytest.mark.asyncio
async def test_ask_human_timeout() -> None:
    """Test ask_human timeout handling."""
    runner_ws = AsyncMock()
    ui_ws = AsyncMock()

    agent = TestGeneratorAgent(
        job_id="test-456",
        goal="Test functionality",
        base_url="https://example.com",
        runner_ws=runner_ws,
        ui_ws=ui_ws
    )

    # Mock UI WebSocket to never respond (timeout)
    ui_ws.send_json = AsyncMock()
    ui_ws.receive_json = AsyncMock(side_effect=asyncio.TimeoutError())

    request = ClarificationRequest(question="Test question?")

    with pytest.raises(Exception, match="Human clarification timed out"):
        await agent._ask_human(request)


@pytest.mark.asyncio
async def test_browser_step_execution() -> None:
    """Test browser step execution."""
    runner_ws = AsyncMock()
    ui_ws = AsyncMock()

    agent = TestGeneratorAgent(
        job_id="test-789",
        goal="Click button",
        base_url="https://example.com",
        runner_ws=runner_ws,
        ui_ws=ui_ws
    )

    # Mock runner WebSocket response
    runner_ws.send_json = AsyncMock()
    runner_ws.receive_json = AsyncMock(return_value={
        "event": "command_status",
        "status": "success",
        "data": {"clicked": True}
    })

    # Execute a browser step
    result = await agent._execute_browser_step(
        "CLICK",
        {"targetDescription": "#submit-button"}
    )

    # Verify the command was sent
    runner_ws.send_json.assert_called_once()
    sent_cmd = runner_ws.send_json.call_args[0][0]
    assert sent_cmd["type"] == "CLICK"
    assert sent_cmd["targetDescription"] == "#submit-button"

    # Verify result
    assert result.success is True
    assert result.data == {"clicked": True}

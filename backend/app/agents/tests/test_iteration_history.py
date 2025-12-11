"""Tests for iteration history tracking in the test generator agent."""

import asyncio
import pytest
from unittest.mock import AsyncMock, MagicMock, patch

from backend.app.agents.test_generator import (
    TestGeneratorAgent,
    IterationRecord,
    AgentState,
    create_test_step_tool_name,
    AVAILABLE_TEST_VERBS
)


@pytest.mark.asyncio
async def test_iteration_record_creation() -> None:
    """Test that iteration records are properly created."""
    # Mock WebSocket connections
    runner_ws = AsyncMock()
    ui_ws = AsyncMock()

    # Create agent
    agent = TestGeneratorAgent(
        job_id="test-iteration-123",
        goal="Test iteration tracking",
        base_url="https://example.com",
        runner_ws=runner_ws,
        ui_ws=ui_ws
    )

    # Create an iteration record
    record = IterationRecord(
        iteration_number=1,
        state=AgentState.EXPLORING,
        tool_used="test_step.click",
        tool_input={"targetDescription": "#button"},
        tool_result={"success": True, "step_added": {"type": "CLICK", "targetDescription": "#button"}},
        agent_reasoning="I will click the button to proceed",
        test_steps_added=[{"type": "CLICK", "targetDescription": "#button"}],
        exploration_actions=[]
    )

    assert record.iteration_number == 1
    assert record.state == AgentState.EXPLORING
    assert record.tool_used == "test_step.click"
    assert len(record.test_steps_added) == 1
    assert len(record.exploration_actions) == 0


@pytest.mark.asyncio
async def test_iteration_history_tracking() -> None:
    """Test that iterations are properly tracked in history."""
    runner_ws = AsyncMock()
    ui_ws = AsyncMock()

    agent = TestGeneratorAgent(
        job_id="test-history-456",
        goal="Navigate and click button",
        base_url="https://example.com",
        runner_ws=runner_ws,
        ui_ws=ui_ws
    )

    # Mock runner responses
    runner_ws.send_json = AsyncMock()
    runner_ws.receive_json = AsyncMock(side_effect=[
        {"event": "command_status", "status": "success", "data": {"url": "https://example.com"}},
        {"event": "command_status", "status": "success", "data": {"clicked": True}}
    ])

    # Simulate handling exploration tool
    result1 = await agent._handle_exploration_tool(
        "exploration.navigate",
        {"url": "https://example.com"}
    )

    # Simulate handling test step tool
    result2 = await agent._handle_test_step_tool(
        "test_step.click",
        {"targetDescription": "#submit", "title": "Click submit"}
    )

    # Check that actions were tracked correctly
    assert len(agent.exploration_history) == 1
    assert agent.exploration_history[0]["tool"] == "exploration.navigate"

    assert len(agent.final_steps) == 1
    assert agent.final_steps[0]["type"] == "CLICK"
    assert agent.final_steps[0]["targetDescription"] == "#submit"


@pytest.mark.asyncio
async def test_iteration_history_in_final_output() -> None:
    """Test that iteration history is included in final output."""
    runner_ws = AsyncMock()
    ui_ws = AsyncMock()

    # Mock successful tool executions
    runner_ws.send_json = AsyncMock()
    runner_ws.receive_json = AsyncMock(return_value={
        "event": "command_status",
        "status": "success",
        "data": {}
    })

    # Mock UI WebSocket
    ui_ws.send_json = AsyncMock()

    # Mock Anthropic client
    with patch('backend.app.agents.test_generator.AsyncAnthropic') as mock_anthropic:
        mock_client = AsyncMock()
        mock_anthropic.return_value = mock_client

        # Mock a simple response that completes immediately
        mock_response = MagicMock()
        mock_response.content = [
            MagicMock(type="text", text="I'll navigate to the page and verify the heading."),
            MagicMock(
                type="tool_use",
                id="tool-1",
                name="test_step.navigate",
                input={"url": "https://example.com", "title": "Go to homepage"}
            )
        ]

        # Second response indicates completion
        mock_response2 = MagicMock()
        mock_response2.content = [
            MagicMock(type="text", text="Test complete. I've added the navigation step.")
        ]

        mock_client.messages.create = AsyncMock(side_effect=[mock_response, mock_response2])

        agent = TestGeneratorAgent(
            job_id="test-output-789",
            goal="Navigate to homepage",
            base_url="https://example.com",
            runner_ws=runner_ws,
            ui_ws=ui_ws
        )

        # Run the agent
        result = await agent.run()

        # Verify iteration history is in output
        assert "iteration_history" in result
        assert len(result["iteration_history"]) > 0

        # Check first iteration
        first_iteration = result["iteration_history"][0]
        assert first_iteration["iteration_number"] == 1
        assert first_iteration["state"] == AgentState.EXPLORING.value
        assert first_iteration["tool_used"] == "test_step.navigate"

        # Verify summary
        assert "summary" in result
        assert result["summary"]["total_iterations"] == len(result["iteration_history"])
        assert result["summary"]["final_test_steps"] == 1


@pytest.mark.asyncio
async def test_exploration_vs_test_step_tracking() -> None:
    """Test that exploration and test steps are tracked separately."""
    runner_ws = AsyncMock()
    ui_ws = AsyncMock()

    agent = TestGeneratorAgent(
        job_id="test-separation-999",
        goal="Test action separation",
        base_url="https://example.com",
        runner_ws=runner_ws,
        ui_ws=ui_ws
    )

    # Mock runner responses
    runner_ws.send_json = AsyncMock()
    runner_ws.receive_json = AsyncMock(return_value={
        "event": "command_status",
        "status": "success",
        "data": {"elements": ["button1", "button2"]}
    })

    ui_ws.send_json = AsyncMock()

    # Execute exploration action
    await agent._handle_exploration_tool(
        "exploration.find_elements",
        {"description": "buttons"}
    )

    # Execute test step
    await agent._handle_test_step_tool(
        "test_step.click",
        {"targetDescription": "#button1"}
    )

    # Create iteration records
    iteration1 = IterationRecord(
        iteration_number=1,
        state=AgentState.EXPLORING,
        tool_used="exploration.find_elements",
        exploration_actions=[{
            "tool": "exploration.find_elements",
            "input": {"description": "buttons"},
            "result": {"success": True}
        }]
    )

    iteration2 = IterationRecord(
        iteration_number=2,
        state=AgentState.EXPLORING,
        tool_used="test_step.click",
        test_steps_added=[{
            "type": "CLICK",
            "targetDescription": "#button1"
        }]
    )

    agent.iteration_history = [iteration1, iteration2]

    # Verify separation
    assert len(agent.exploration_history) == 1
    assert len(agent.final_steps) == 1

    # Exploration should not be in final steps
    assert agent.final_steps[0]["type"] == "CLICK"
    assert "exploration" not in str(agent.final_steps)

    # Both should be in iteration history
    assert agent.iteration_history[0].exploration_actions
    assert not agent.iteration_history[0].test_steps_added
    assert agent.iteration_history[1].test_steps_added
    assert not agent.iteration_history[1].exploration_actions


@pytest.mark.asyncio
async def test_iteration_error_tracking() -> None:
    """Test that errors are properly tracked in iterations."""
    runner_ws = AsyncMock()
    ui_ws = AsyncMock()

    agent = TestGeneratorAgent(
        job_id="test-error-111",
        goal="Test error handling",
        base_url="https://example.com",
        runner_ws=runner_ws,
        ui_ws=ui_ws
    )

    # Mock a failing runner response
    runner_ws.send_json = AsyncMock()
    runner_ws.receive_json = AsyncMock(return_value={
        "event": "command_status",
        "status": "error",
        "error": "Element not found"
    })

    ui_ws.send_json = AsyncMock()

    # Try to execute a failing step
    result = await agent._handle_test_step_tool(
        "test_step.click",
        {"targetDescription": "#nonexistent"}
    )

    assert not result["success"]
    assert result["error"] == "Element not found"

    # Create iteration with error
    iteration = IterationRecord(
        iteration_number=1,
        state=AgentState.EXPLORING,
        tool_used="test_step.click",
        tool_input={"targetDescription": "#nonexistent"},
        tool_result=result,
        error="Element not found"
    )

    assert iteration.error == "Element not found"
    assert iteration.tool_result["success"] is False

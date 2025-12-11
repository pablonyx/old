"""Tests for dual action separation in the test generator agent."""

import asyncio
import pytest
from unittest.mock import AsyncMock, MagicMock, patch

from backend.app.agents.test_generator import (
    TestGeneratorAgent,
    ToolName,
    create_test_step_tool_name,
    AVAILABLE_TEST_VERBS
)


@pytest.mark.asyncio
async def test_exploration_tools_dont_add_to_final_steps() -> None:
    """Test that exploration tools never add steps to final test."""
    runner_ws = AsyncMock()
    ui_ws = AsyncMock()

    agent = TestGeneratorAgent(
        job_id="test-separation-001",
        goal="Test exploration isolation",
        base_url="https://example.com",
        runner_ws=runner_ws,
        ui_ws=ui_ws
    )

    # Mock successful responses
    runner_ws.send_json = AsyncMock()
    runner_ws.receive_json = AsyncMock(return_value={
        "event": "command_status",
        "status": "success",
        "data": {"navigated": True}
    })
    ui_ws.send_json = AsyncMock()

    # Execute various exploration tools
    exploration_tools = [
        (ToolName.EXPLORE_NAVIGATE, {"url": "https://example.com"}),
        (ToolName.EXPLORE_CLICK, {"selector": "#explore-btn"}),
        (ToolName.EXPLORE_GET_PAGE_INFO, {}),
        (ToolName.EXPLORE_FIND_ELEMENTS, {"description": "buttons"}),
        (ToolName.EXPLORE_SCREENSHOT, {})
    ]

    for tool_name, tool_input in exploration_tools:
        await agent._handle_exploration_tool(tool_name, tool_input)

    # Verify no steps were added to final test
    assert len(agent.final_steps) == 0
    assert len(agent.exploration_history) == 5


@pytest.mark.asyncio
async def test_test_step_tools_add_to_final_steps() -> None:
    """Test that test_step tools properly add to final test."""
    runner_ws = AsyncMock()
    ui_ws = AsyncMock()

    agent = TestGeneratorAgent(
        job_id="test-steps-002",
        goal="Test step addition",
        base_url="https://example.com",
        runner_ws=runner_ws,
        ui_ws=ui_ws
    )

    # Mock successful responses
    runner_ws.send_json = AsyncMock()
    runner_ws.receive_json = AsyncMock(return_value={
        "event": "command_status",
        "status": "success",
        "data": {}
    })
    ui_ws.send_json = AsyncMock()

    # Execute test step tools
    test_steps = [
        ("test_step.navigate", {"url": "https://example.com"}),
        ("test_step.click", {"targetDescription": "#button"}),
        ("test_step.type", {"targetDescription": "#input", "value": "test"}),
        ("test_step.ai_assertion", {"assertion": "Page loaded successfully"})
    ]

    for tool_name, tool_input in test_steps:
        await agent._handle_test_step_tool(tool_name, tool_input)

    # Verify steps were added correctly
    assert len(agent.final_steps) == 4
    assert agent.final_steps[0]["type"] == "NAVIGATE"
    assert agent.final_steps[1]["type"] == "CLICK"
    assert agent.final_steps[2]["type"] == "TYPE"
    assert agent.final_steps[3]["type"] == "AI_ASSERTION"

    # Verify no exploration history for test steps
    assert len(agent.exploration_history) == 0


@pytest.mark.asyncio
async def test_tool_name_mapping() -> None:
    """Test that tool names are correctly mapped to verbs."""
    # Test exploration tools
    assert ToolName.EXPLORE_NAVIGATE == "exploration.navigate"
    assert ToolName.EXPLORE_CLICK == "exploration.click"

    # Test dynamic test step tool name creation
    assert create_test_step_tool_name("NAVIGATE") == "test_step.navigate"
    assert create_test_step_tool_name("CLICK") == "test_step.click"
    assert create_test_step_tool_name("AI_ASSERTION") == "test_step.ai_assertion"


@pytest.mark.asyncio
async def test_mixed_exploration_and_test_steps() -> None:
    """Test that mixed exploration and test steps are properly separated."""
    runner_ws = AsyncMock()
    ui_ws = AsyncMock()

    agent = TestGeneratorAgent(
        job_id="test-mixed-003",
        goal="Mixed action test",
        base_url="https://example.com",
        runner_ws=runner_ws,
        ui_ws=ui_ws
    )

    # Mock responses
    runner_ws.send_json = AsyncMock()
    runner_ws.receive_json = AsyncMock(return_value={
        "event": "command_status",
        "status": "success",
        "data": {}
    })
    ui_ws.send_json = AsyncMock()

    # Execute mixed sequence
    sequence = [
        ("exploration.navigate", {"url": "https://example.com"}),
        ("exploration.get_page_info", {}),
        ("test_step.navigate", {"url": "https://example.com"}),
        ("exploration.find_elements", {"description": "forms"}),
        ("test_step.click", {"targetDescription": "#login"}),
        ("exploration.screenshot", {}),
        ("test_step.type", {"targetDescription": "#username", "value": "user"}),
    ]

    for tool_name, tool_input in sequence:
        if tool_name.startswith("exploration."):
            await agent._handle_exploration_tool(tool_name, tool_input)
        else:
            await agent._handle_test_step_tool(tool_name, tool_input)

    # Verify separation
    assert len(agent.final_steps) == 3  # Only test steps
    assert len(agent.exploration_history) == 4  # Only exploration

    # Verify order of test steps
    assert agent.final_steps[0]["type"] == "NAVIGATE"
    assert agent.final_steps[1]["type"] == "CLICK"
    assert agent.final_steps[2]["type"] == "TYPE"


@pytest.mark.asyncio
async def test_tool_definitions_include_all_verbs() -> None:
    """Test that tool definitions are created for all available verbs."""
    runner_ws = AsyncMock()
    ui_ws = AsyncMock()

    agent = TestGeneratorAgent(
        job_id="test-tools-004",
        goal="Test tool definitions",
        base_url="https://example.com",
        runner_ws=runner_ws,
        ui_ws=ui_ws
    )

    # Get tool names from definitions
    tool_names = [tool["name"] for tool in agent.tools]

    # Check exploration tools exist
    assert ToolName.EXPLORE_NAVIGATE in tool_names
    assert ToolName.EXPLORE_CLICK in tool_names
    assert ToolName.EXPLORE_GET_PAGE_INFO in tool_names
    assert ToolName.EXPLORE_FIND_ELEMENTS in tool_names
    assert ToolName.EXPLORE_SCREENSHOT in tool_names

    # Check test step tools exist for common verbs
    common_verbs = ["NAVIGATE", "CLICK", "TYPE", "SELECT", "AI_ASSERTION"]
    for verb in common_verbs:
        if verb in AVAILABLE_TEST_VERBS:
            expected_tool = create_test_step_tool_name(verb)
            assert any(tool["name"] == expected_tool for tool in agent.tools), f"Missing tool for {verb}"

    # Check special tools
    assert ToolName.ASK_HUMAN in tool_names


@pytest.mark.asyncio
async def test_final_output_excludes_exploration() -> None:
    """Test that final output only contains test steps, no exploration."""
    runner_ws = AsyncMock()
    ui_ws = AsyncMock()

    # Mock responses
    runner_ws.send_json = AsyncMock()
    runner_ws.receive_json = AsyncMock(return_value={
        "event": "command_status",
        "status": "success",
        "data": {}
    })
    ui_ws.send_json = AsyncMock()

    with patch('backend.app.agents.test_generator.AsyncAnthropic') as mock_anthropic:
        mock_client = AsyncMock()
        mock_anthropic.return_value = mock_client

        # Mock responses that use both exploration and test tools
        responses = [
            MagicMock(content=[
                MagicMock(type="text", text="Let me explore the page first"),
                MagicMock(
                    type="tool_use",
                    id="1",
                    name="exploration.navigate",
                    input={"url": "https://example.com"}
                )
            ]),
            MagicMock(content=[
                MagicMock(type="text", text="Now I'll check what's on the page"),
                MagicMock(
                    type="tool_use",
                    id="2",
                    name="exploration.get_page_info",
                    input={}
                )
            ]),
            MagicMock(content=[
                MagicMock(type="text", text="I'll add the navigation step to the test"),
                MagicMock(
                    type="tool_use",
                    id="3",
                    name="test_step.navigate",
                    input={"url": "https://example.com", "title": "Go to homepage"}
                )
            ]),
            MagicMock(content=[
                MagicMock(type="text", text="Test complete!")
            ])
        ]

        mock_client.messages.create = AsyncMock(side_effect=responses)

        agent = TestGeneratorAgent(
            job_id="test-final-005",
            goal="Test final output",
            base_url="https://example.com",
            runner_ws=runner_ws,
            ui_ws=ui_ws
        )

        result = await agent.run()

        # Verify final test only has test steps
        assert result["success"]
        assert len(result["test"]["steps"]) == 1
        assert result["test"]["steps"][0]["type"] == "NAVIGATE"

        # Verify exploration is tracked separately
        assert len(result["exploration_history"]) == 2

        # Ensure no exploration tools in final steps
        for step in result["test"]["steps"]:
            assert "exploration" not in str(step).lower()
            assert step["type"] in AVAILABLE_TEST_VERBS

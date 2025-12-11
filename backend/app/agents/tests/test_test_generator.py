"""Tests for the test generator agent."""
from unittest.mock import AsyncMock, MagicMock

import pytest

from backend.app.agents.test_generator import AgentMemory, TestGeneratorAgent
from backend.app.core.schemas import StepType


class TestTestGeneratorAgent:
    """Test the TestGeneratorAgent class."""

    @pytest.fixture
    def mock_anthropic_client(self) -> AsyncMock:
        """Mock Anthropic client."""
        return AsyncMock()

    @pytest.fixture
    def mock_send_step(self) -> AsyncMock:
        """Mock send step callback."""
        return AsyncMock(return_value={"success": True, "status": "passed"})

    @pytest.fixture
    def mock_ask_human(self) -> AsyncMock:
        """Mock ask human callback."""
        return AsyncMock(return_value="Continue with the first option")

    @pytest.fixture
    def mock_stream_event(self) -> AsyncMock:
        """Mock stream event callback."""
        return AsyncMock()

    @pytest.fixture
    def agent(
        self, mock_anthropic_client: AsyncMock, mock_send_step: AsyncMock, mock_ask_human: AsyncMock, mock_stream_event: AsyncMock
    ) -> TestGeneratorAgent:
        """Create a test agent instance."""
        return TestGeneratorAgent(
            anthropic_client=mock_anthropic_client,
            send_step_callback=mock_send_step,
            ask_human_callback=mock_ask_human,
            stream_event_callback=mock_stream_event,
        )

    @pytest.mark.asyncio
    async def test_browser_tool_success(self, agent: TestGeneratorAgent, mock_send_step: AsyncMock) -> None:
        """Test successful browser tool execution."""
        # Initialize memory
        agent.memory = AgentMemory(goal="Test login")

        # Execute browser tool
        result = await agent._browser_tool(
            type=StepType.CLICK,
            targetDescription="button#login",
            title="Click login button",
        )

        # Verify
        assert result["success"] is True
        assert result["status"] == "passed"
        mock_send_step.assert_called_once()
        assert len(agent.memory.steps_taken) == 1
        assert agent.memory.steps_taken[0]["type"] == StepType.CLICK

    @pytest.mark.asyncio
    async def test_browser_tool_failure(self, agent: TestGeneratorAgent, mock_send_step: AsyncMock) -> None:
        """Test browser tool execution with failure."""
        # Initialize memory
        agent.memory = AgentMemory(goal="Test login")

        # Mock failure response
        mock_send_step.return_value = {"success": False, "error": "Element not found"}

        # Execute browser tool
        result = await agent._browser_tool(
            type=StepType.CLICK, targetDescription="button#nonexistent"
        )

        # Verify
        assert result["success"] is False
        assert result["error"] == "Element not found"
        assert len(agent.memory.errors) == 1
        assert len(agent.memory.steps_taken) == 0  # Failed steps not added

    @pytest.mark.asyncio
    async def test_ask_human_tool(self, agent: TestGeneratorAgent, mock_ask_human: AsyncMock, mock_stream_event: AsyncMock) -> None:
        """Test ask human tool."""
        # Initialize memory
        agent.memory = AgentMemory(goal="Test form")

        # Execute ask human tool
        question = "Which submit button should I click?"
        options = ["Submit Order", "Submit Form", "Cancel"]
        answer = await agent._ask_human_tool(question, options)

        # Verify
        assert answer == "Continue with the first option"
        mock_ask_human.assert_called_once_with(question, options)
        mock_stream_event.assert_called()
        assert question in agent.memory.clarifications
        assert agent.memory.clarifications[question] == answer

    def test_build_tools(self, agent: TestGeneratorAgent) -> None:
        """Test tool definitions."""
        tools = agent._build_tools()

        # Verify we have both tools
        assert len(tools) == 2
        tool_names = [t["name"] for t in tools]
        assert "browser" in tool_names
        assert "ask_human" in tool_names

        # Verify browser tool schema
        browser_tool = next(t for t in tools if t["name"] == "browser")
        assert "input_schema" in browser_tool
        assert browser_tool["input_schema"]["properties"]["type"]["enum"] == [
            t.value for t in StepType
        ]

    def test_validate_steps(self, agent: TestGeneratorAgent) -> None:
        """Test step validation."""
        steps = [
            {"type": "NAVIGATE", "url": "https://example.com", "screenshot": "data"},
            {"type": "CLICK", "targetDescription": "button", "error": "internal"},
            {"type": "TYPE", "targetDescription": "input", "value": "test"},
        ]

        validated = agent._validate_steps(steps)

        # Verify internal fields removed
        assert len(validated) == 3
        for step in validated:
            assert "screenshot" not in step
            assert "error" not in step
            assert "type" in step

    @pytest.mark.asyncio
    async def test_generate_test_with_mock_claude(self, agent: TestGeneratorAgent, mock_anthropic_client: AsyncMock) -> None:
        """Test full test generation with mocked Claude responses."""
        # Mock Claude responses
        mock_response = MagicMock()
        mock_response.content = [
            MagicMock(
                type="tool_use",
                name="browser",
                id="tool-1",
                input={"type": "NAVIGATE", "url": "https://example.com"},
            )
        ]
        mock_anthropic_client.messages.create = AsyncMock(return_value=mock_response)

        # Mock completion check
        completion_response = MagicMock()
        completion_response.content = [MagicMock(text="YES")]
        mock_anthropic_client.messages.create.side_effect = [
            mock_response,  # First call - browser action
            completion_response,  # Second call - completion check
        ]

        # Generate test
        steps = await agent.generate_test(
            "Navigate to example.com", "https://example.com"
        )

        # Verify
        assert len(steps) == 1
        assert steps[0]["type"] == "NAVIGATE"
        assert steps[0]["url"] == "https://example.com"

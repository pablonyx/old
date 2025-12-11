"""Real-Time UI Proxy for Natural Language Test Execution.

This module provides a proxy that intercepts agent UI messages and converts them
to NL execution events for real-time streaming via WebSockets.
"""
import asyncio
import time
from datetime import datetime
from typing import Any, Dict, Optional

import structlog

from backend.app.core.events.nl_execution import (
    NLAgentIterationStartEvent,
    NLAgentThinkingEvent,
    NLExecutionEventType,
    NLToolCallEvent,
    NLToolResultEvent,
)
from backend.app.shared.ws_manager import publish_to_run

logger = structlog.get_logger(__name__)


class RealTimeUIProxy:
    """Proxy that converts agent UI messages to NL execution events.

    This proxy intercepts messages from the TestGeneratorAgent and publishes
    them as properly typed NL execution events to the run's WebSocket channel.
    """

    def __init__(self, run_id: str) -> None:
        """Initialize the proxy with a run ID.

        Args:
            run_id: The ID of the test run to publish events for
        """
        self.run_id = run_id
        self.current_iteration = 0
        self.tool_start_times: Dict[str, float] = {}
        self._event_buffer: list[Dict[str, Any]] = []
        self._last_flush = time.time()
        # For NL execution, we use a synthetic step ID
        self.nl_step_id = f"nl-exec-{run_id}"

    async def send_json(self, data: Dict[str, Any]) -> None:
        """Send a message by converting it to an NL execution event.

        This method intercepts agent messages and converts them to strongly-typed
        NL execution events before publishing to the WebSocket channel.

        Args:
            data: The agent message data
        """
        try:
            event = self._convert_to_nl_event(data)
            if event:
                # Buffer reasoning events to prevent flooding
                if event["event"] == NLExecutionEventType.AGENT_THINKING:
                    await self._buffer_event(event)
                else:
                    # Send other events immediately
                    await self._publish_event(event)
        except Exception as e:
            logger.error(
                "Failed to convert/publish agent message",
                error=str(e),
                data=data,
                run_id=self.run_id,
            )

    def _convert_to_nl_event(self, data: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """Convert agent message to NL execution event.

        Args:
            data: The agent message data

        Returns:
            The converted event dict or None if not convertible
        """
        event_type = data.get("event") or data.get("type")

        # Map agent events to NL execution events
        if event_type == "agent_message":
            return self._handle_agent_message(data)
        elif event_type == "tool_call":
            return self._handle_tool_call(data)
        elif event_type == "tool_result":
            return self._handle_tool_result(data)
        elif event_type == "iteration_start":
            return self._handle_iteration_start(data)
        elif event_type == "runner_status":
            # Runner status updates can be converted to tool results
            return self._handle_runner_status(data)

        return None

    def _handle_agent_message(self, data: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """Handle agent_message events."""
        message_data = data.get("data", {})
        message_type = message_data.get("type")
        metadata = message_data.get("metadata", {})

        # Check for reasoning messages - either by type or metadata
        if message_type == "reasoning" or (
            message_type == "text" and metadata.get("is_reasoning", False)
        ):
            # Agent is thinking/reasoning
            reasoning_text = message_data.get("content", "")
            is_planning = (
                "planning" in reasoning_text.lower() or "plan" in reasoning_text.lower()
            )

            # Always send ai_substep event for NL execution
            # Use provided step_id or fallback to nl_step_id
            step_id = metadata.get("step_id", self.nl_step_id)

            # Send ai_substep event for thinking
            ai_substep_event = {
                "type": "ai_substep",  # Frontend expects 'type' not 'event'
                "stepId": step_id,
                "substep": {
                    "id": f"substep-{time.time()}",
                    "stepId": step_id,
                    "type": "thinking",
                    "content": reasoning_text,
                    "timestamp": datetime.utcnow().isoformat(),
                },
            }
            asyncio.create_task(publish_to_run(self.run_id, ai_substep_event))

            # Also send NL thinking event for the NL panel
            event = NLAgentThinkingEvent(
                run_id=self.run_id,
                iteration=self.current_iteration,
                reasoning_text=reasoning_text,
                is_planning=is_planning,
            )
            return event.model_dump()  # type: ignore[no-any-return]  # type: ignore[no-any-return]

        return None

    def _handle_tool_call(self, data: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """Handle tool_call events."""
        tool_data = data.get("data", {})
        tool_name = tool_data.get("tool_name", "")
        tool_input = tool_data.get("tool_input", {})
        step_details = tool_data.get("step_details", {})

        # Store start time for duration calculation
        self.tool_start_times[tool_name] = time.time()

        # Determine tool category
        tool_category = (
            "exploration" if tool_name.startswith("exploration.") else "test_step"
        )

        # Create human-readable description
        description = self._get_tool_description(tool_name, tool_input)

        # Always send ai_substep events for NL execution
        # Use provided step_id or fallback to nl_step_id
        step_id = step_details.get("step_id") if step_details else self.nl_step_id

        # Determine substep type based on tool
        if tool_name == "exploration.get_page_info":
            substep_type = "analyzing"
            content = "Analyzing page and objective..."
        else:
            substep_type = "action"
            # Map tool names to verbs for better display
            verb_mapping = {
                "exploration.click": "CLICK",
                "exploration.type": "TYPE",
                "exploration.screenshot": "SCREENSHOT",
                "exploration.find_elements": "FIND_ELEMENTS",
                "exploration.get_clickable_elements": "GET_CLICKABLE_ELEMENTS",
                "exploration.get_page_text": "GET_PAGE_TEXT",
                "test_step.click": "CLICK",
                "test_step.type": "TYPE",
                "test_step.navigate": "NAVIGATE",
                "test_step.ai_assertion": "AI_ASSERTION",
            }
            verb = verb_mapping.get(tool_name, tool_name.upper().replace(".", "_"))
            target_desc = tool_input.get("targetDescription", "")
            if target_desc:
                content = f"{verb}: {target_desc}"
            else:
                content = f"{verb}: {description}"

        # Send ai_substep event for UI display
        ai_substep_event = {
            "type": "ai_substep",  # Frontend expects 'type' not 'event'
            "stepId": step_id,
            "substep": {
                "id": f"substep-{time.time()}",
                "stepId": step_id,
                "type": substep_type,
                "content": content,
                "timestamp": datetime.utcnow().isoformat(),
            },
        }
        # Publish this separately to ensure it gets to the UI
        asyncio.create_task(publish_to_run(self.run_id, ai_substep_event))

        # Also send NL execution event for the NL panel
        event = NLToolCallEvent(
            run_id=self.run_id,
            tool_name=tool_name,
            tool_category=tool_category,
            tool_input=tool_input,
            description=description,
        )
        return event.model_dump()  # type: ignore[no-any-return]

    def _handle_tool_result(self, data: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """Handle tool_result events."""
        result_data = data.get("data", {})
        tool_name = result_data.get("tool_name", "")
        success = result_data.get("success", False)
        result = result_data.get("result", {})
        error = result_data.get("error")
        metadata = result_data.get("metadata", {})

        # Calculate duration
        start_time = self.tool_start_times.pop(tool_name, time.time())
        duration_ms = int((time.time() - start_time) * 1000)

        # Send ai_substep result event if this is a test step result
        step_id = metadata.get("step_id", self.nl_step_id)
        if success:
            content = "✓ Success"
        else:
            content = f"✗ Failed: {error or 'Unknown error'}"

        ai_substep_event = {
            "type": "ai_substep",
            "stepId": step_id,
            "substep": {
                "id": f"substep-{time.time()}",
                "stepId": step_id,
                "type": "result",
                "content": content,
                "timestamp": datetime.utcnow().isoformat(),
                "success": success,
                "error": error,
            },
        }
        asyncio.create_task(publish_to_run(self.run_id, ai_substep_event))

        event = NLToolResultEvent(
            run_id=self.run_id,
            tool_name=tool_name,
            success=success,
            result=result,
            error=error,
            duration_ms=duration_ms,
        )
        return event.model_dump()  # type: ignore[no-any-return]

    def _handle_iteration_start(self, data: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """Handle iteration_start events."""
        iteration_data = data.get("data", {})
        self.current_iteration = iteration_data.get("iteration", 0)
        max_iterations = iteration_data.get("max_iterations", 10)

        event = NLAgentIterationStartEvent(
            run_id=self.run_id,
            iteration=self.current_iteration,
            max_iterations=max_iterations,
        )
        return event.model_dump()  # type: ignore[no-any-return]

    def _handle_runner_status(self, data: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        """Handle runner_status events (command results)."""
        status_data = data.get("data", {})

        # Extract command info and result
        command_type = status_data.get("command_type", "")
        success = status_data.get("status") == "success"
        error = status_data.get("error")

        # Map to tool result if it's a command response
        if command_type:
            tool_name = f"runner.{command_type.lower()}"
            result = {
                "status": status_data.get("status"),
                "details": status_data.get("details", {}),
            }

            # Calculate duration if available
            duration_ms = status_data.get("duration_ms", 100)

            event = NLToolResultEvent(
                run_id=self.run_id,
                tool_name=tool_name,
                success=success,
                result=result,
                error=error,
                duration_ms=duration_ms,
            )
            return event.model_dump()  # type: ignore[no-any-return]

        return None

    def _get_tool_description(self, tool_name: str, tool_input: Dict[str, Any]) -> str:
        """Generate human-readable description for a tool call."""
        descriptions = {
            "exploration.navigate": f"Navigating to {tool_input.get('url', 'page')}",
            "exploration.click": f"Clicking on {tool_input.get('targetDescription', 'element')}",
            "exploration.type": f"Typing into {tool_input.get('targetDescription', 'field')}",
            "exploration.get_page_info": "Getting page information",
            "exploration.screenshot": "Taking screenshot",
            "exploration.find_elements": f"Finding elements: {tool_input.get('description', 'elements')}",
            "exploration.get_clickable_elements": "Getting clickable elements",
            "test_step.navigate": f"Adding navigation step to {tool_input.get('url', 'page')}",
            "test_step.click": f"Adding click step for {tool_input.get('targetDescription', 'element')}",
            "test_step.type": f"Adding type step for {tool_input.get('targetDescription', 'field')}",
            "test_step.ai_assertion": f"Adding AI assertion: {tool_input.get('assertion', 'check')}",
        }

        return descriptions.get(tool_name, f"Executing {tool_name}")

    async def _buffer_event(self, event: Dict[str, Any]) -> None:
        """Buffer events to prevent flooding (for reasoning events)."""
        self._event_buffer.append(event)

        # Check if enough time has passed since last flush
        current_time = time.time()
        if current_time - self._last_flush >= 0.15:  # 150ms debounce
            # Flush immediately
            await self._flush_buffer()
            self._last_flush = current_time

    async def _flush_buffer(self) -> None:
        """Flush buffered events."""
        if self._event_buffer:
            # Combine multiple reasoning events into one
            if len(self._event_buffer) > 1:
                combined_text = "\n".join(
                    e["reasoning_text"]
                    for e in self._event_buffer
                    if e.get("reasoning_text")
                )

                # Use the last event as base and update text
                combined_event = self._event_buffer[-1].copy()
                combined_event["reasoning_text"] = combined_text

                await self._publish_event(combined_event)
            else:
                # Single event, publish as-is
                await self._publish_event(self._event_buffer[0])

            self._event_buffer.clear()

    async def close(self) -> None:
        """Clean up and flush any remaining buffered events."""
        if self._event_buffer:
            await self._flush_buffer()

    async def _publish_event(self, event: Dict[str, Any]) -> None:
        """Publish event to the run's WebSocket channel."""
        try:
            await publish_to_run(self.run_id, event)
            logger.debug(
                "Published NL execution event",
                event_type=event.get("event"),
                run_id=self.run_id,
            )
        except Exception as e:
            logger.error(
                "Failed to publish event to run channel",
                error=str(e),
                event_type=event.get("event"),
                run_id=self.run_id,
            )

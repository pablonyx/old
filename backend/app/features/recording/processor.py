"""Recording processor for converting browser events to test steps."""

import asyncio
import time
from typing import Any, Callable, Dict, List, Optional

from backend.app.core.category_logger import get_logger

from .schemas import (
    RecordingEvent,
    RecordingEventType,
    RecordingStep,
    RecordingStepStatus,
    RecordingStepType,
)

logger = get_logger(__name__)


class RecordingProcessor:
    """Processes recording events and converts them to test steps."""

    def __init__(self, ws_send: Callable[[Dict[str, Any]], Any]):
        """Initialize the processor.

        Args:
            ws_send: Async function to send WebSocket messages
        """
        self.ws_send = ws_send
        self.pending_steps: Dict[str, RecordingStep] = {}
        self.event_buffer: List[RecordingEvent] = []
        self.confirmation_timers: Dict[str, asyncio.Task[None]] = {}
        self.step_counter = 0

    async def process_event(self, event_data: Dict[str, Any]) -> None:
        """Process a single recording event."""
        try:
            # Validate and create event
            event = RecordingEvent(**event_data)
            event.event_id = f"evt_{event.timestamp}_{event.type}"

            logger.debug(
                "Processing recording event",
                event_type=event.type,
                selector=event.target.selector,
            )

            # Buffer event for potential merging
            self.event_buffer.append(event)

            # Determine action based on event type
            action = self._determine_action(event)

            if action == "create":
                await self._create_step(event)
            elif action == "update":
                await self._update_existing_step(event)
            elif action == "buffer":
                # Just buffer, wait for more events
                pass

        except Exception as e:
            logger.error(f"Error processing recording event: {e}")

    def _determine_action(self, event: RecordingEvent) -> str:
        """Determine what action to take for an event."""
        # Click followed by type pattern
        if event.type == RecordingEventType.CLICK:
            # Check if target is an input field
            if event.target.tagName.lower() in ["input", "textarea"]:
                return "buffer"  # Wait for potential TYPE event
            return "create"

        elif event.type == RecordingEventType.TYPE:
            # Check if we have a recent click on the same element
            recent_click = self._find_recent_click(event.target.selector)
            if recent_click:
                return "update"  # Merge with click
            return "create"

        else:
            return "create"

    def _find_recent_click(
        self, selector: Optional[str], time_window: float = 1.0
    ) -> Optional[RecordingEvent]:
        """Find a recent click event on the same selector."""
        if not selector:
            return None

        now = time.time()
        for event in reversed(self.event_buffer):
            if (
                event.type == RecordingEventType.CLICK
                and event.target.selector == selector
            ):
                if now - event.timestamp < time_window:
                    return event
        return None

    async def _create_step(self, event: RecordingEvent) -> None:
        """Create a new step from an event."""
        step_id = f"recording-{self.step_counter}-{int(time.time() * 1000)}"
        self.step_counter += 1

        # Convert event to step
        step_type, payload = self._event_to_step(event)

        step = RecordingStep(
            id=step_id,
            type=step_type,
            status=RecordingStepStatus.PENDING,
            payload=payload,
            source_events=[event.event_id or ""],
        )

        self.pending_steps[step_id] = step

        # Send create event
        await self._send_step_event(
            {
                "type": "recording.step.create",
                "data": {"step": step.dict(), "tempId": step_id},
            }
        )

        # Start confirmation timer
        await self._start_confirmation_timer(step_id)

    async def _update_existing_step(self, event: RecordingEvent) -> None:
        """Update an existing step (e.g., streaming TYPE updates)."""
        # Find the most recent TYPE step for this element
        target_step = None
        for _step_id, step in self.pending_steps.items():
            if (
                step.type == RecordingStepType.TYPE
                and step.payload.get("targetDescription") == event.target.selector
            ):
                target_step = step
                break

        if not target_step:
            # No existing step, create new one
            await self._create_step(event)
            return

        # Update the step's value
        target_step.payload["value"] = event.data.get("value", "") if event.data else ""
        target_step.status = RecordingStepStatus.STREAMING

        # Send update event
        await self._send_step_event(
            {
                "type": "recording.step.update",
                "data": {
                    "tempId": target_step.id,
                    "updates": {
                        "payload": target_step.payload,
                        "status": target_step.status.value,
                    },
                },
            }
        )

        # Reset confirmation timer
        await self._reset_confirmation_timer(target_step.id)

    def _event_to_step(
        self, event: RecordingEvent
    ) -> tuple[RecordingStepType, Dict[str, Any]]:
        """Convert a recording event to a step type and payload."""
        base_payload = {
            "targetDescription": event.target.selector or event.target.description,
            "title": self._generate_title(event),
        }

        if event.type == RecordingEventType.CLICK:
            return RecordingStepType.CLICK, {
                **base_payload,
                "pressEnter": False,
                "selectorMode": "direct",
            }

        elif event.type == RecordingEventType.TYPE:
            return RecordingStepType.TYPE, {
                **base_payload,
                "value": event.data.get("value", "") if event.data else "",
                "delay": "",
                "replaceContent": True,
                "pressEnter": False,
                "selectorMode": "direct",
            }

        elif event.type == RecordingEventType.SELECT:
            return RecordingStepType.SELECT, {
                **base_payload,
                "selectionMethod": "value",
                "optionValue": event.data.get("value", "") if event.data else "",
                "waitForChange": True,
                "selectorMode": "direct",
            }

        elif event.type == RecordingEventType.NAVIGATION:
            return RecordingStepType.NAVIGATE, {
                "url": event.data.get("url", "") if event.data else "",
                "title": f"Navigate to {event.data.get('url', 'page') if event.data else 'page'}",
            }

        else:
            # Default to CLICK for unknown types
            return RecordingStepType.CLICK, base_payload

    def _generate_title(self, event: RecordingEvent) -> str:
        """Generate a human-readable title for a step."""
        target = event.target

        # Use text content if available
        if target.text:
            text = target.text.strip()[:50]
            if event.type == RecordingEventType.CLICK:
                return f'Click "{text}"'
            elif event.type == RecordingEventType.TYPE:
                return f"Type in {text} field"

        # Use common attributes
        if target.attributes.get("placeholder"):
            placeholder = target.attributes["placeholder"]
            if event.type == RecordingEventType.TYPE:
                return f'Type in "{placeholder}" field'

        if target.attributes.get("aria-label"):
            label = target.attributes["aria-label"]
            return f"{event.type.capitalize()} {label}"

        # Default titles
        if event.type == RecordingEventType.CLICK:
            return f"Click {target.tagName.lower()} element"
        elif event.type == RecordingEventType.TYPE:
            return f"Type in {target.tagName.lower()} field"
        elif event.type == RecordingEventType.SELECT:
            return "Select option"

        return f"{event.type.capitalize()} action"

    async def _start_confirmation_timer(self, step_id: str, delay: float = 1.5) -> None:
        """Start a timer to confirm a step after a delay."""
        # Cancel existing timer if any
        await self._cancel_confirmation_timer(step_id)

        async def confirm_step() -> None:
            await asyncio.sleep(delay)
            if step_id in self.pending_steps:
                step = self.pending_steps[step_id]
                step.status = RecordingStepStatus.CONFIRMED

                # Send status change event
                await self._send_step_event(
                    {
                        "type": "recording.step.status",
                        "data": {
                            "tempId": step_id,
                            "status": RecordingStepStatus.CONFIRMED.value,
                        },
                    }
                )

                # Remove from pending
                del self.pending_steps[step_id]

        # Create and store the timer task
        self.confirmation_timers[step_id] = asyncio.create_task(confirm_step())

    async def _reset_confirmation_timer(self, step_id: str) -> None:
        """Reset the confirmation timer for a step."""
        await self._start_confirmation_timer(
            step_id, delay=2.0
        )  # Longer delay for TYPE steps

    async def _cancel_confirmation_timer(self, step_id: str) -> None:
        """Cancel a confirmation timer."""
        if step_id in self.confirmation_timers:
            self.confirmation_timers[step_id].cancel()
            del self.confirmation_timers[step_id]

    async def _send_step_event(self, event: Dict[str, Any]) -> None:
        """Send a step event via WebSocket."""
        try:
            await self.ws_send(event)
        except Exception as e:
            logger.error(f"Error sending step event: {e}")

    def clear(self) -> None:
        """Clear all pending steps and timers."""
        # Cancel all timers
        for task in self.confirmation_timers.values():
            task.cancel()

        self.pending_steps.clear()
        self.event_buffer.clear()
        self.confirmation_timers.clear()
        self.step_counter = 0

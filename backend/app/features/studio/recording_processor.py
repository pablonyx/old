import asyncio
import json
import time
from dataclasses import dataclass, field
from enum import Enum
from typing import Any, Awaitable, Callable, Dict, List, Optional

from backend.app.core.category_logger import LogCategory, get_logger

logger = get_logger(__name__)


class RecordingStepStatus(str, Enum):
    PENDING = "pending"
    STREAMING = "streaming"
    CONFIRMING = "confirming"
    CONFIRMED = "confirmed"
    MERGED = "merged"


@dataclass
class RecordedEvent:
    type: str
    timestamp: float
    target: Dict[str, Any]
    data: Optional[Dict[str, Any]] = None
    event_id: Optional[str] = None
    copyMethod: Optional[str] = None  # For copy events: 'element', 'selection', 'all'


@dataclass
class RecordingStep:
    id: str
    type: str
    payload: Dict[str, Any]
    recording_status: RecordingStepStatus
    recording_metadata: Dict[str, Any] = field(default_factory=dict)


@dataclass
class RecordingAction:
    type: str  # "create_step", "update_step", "merge_steps", "skip"
    step_id: Optional[str] = None
    merge_from: Optional[str] = None
    merge_into: Optional[str] = None
    wait_for_merge: bool = False


@dataclass
class TypeStepState:
    step_id: str
    current_value: str
    last_update: float
    selector: str


@dataclass
class PendingClickMerge:
    """Tracks click events on input elements that might be merged with subsequent type events"""

    event: RecordedEvent
    selector: str
    timestamp: float
    timer: Optional[asyncio.Task[None]] = None


class RecordingProcessor:
    """Processes recording events and converts them to step events"""

    def __init__(self, ws_send_func: Callable[[str], Awaitable[None]]):
        self.event_buffer: List[RecordedEvent] = []
        self.pending_steps: Dict[str, RecordingStep] = {}
        self.ws_send = ws_send_func
        self.confirmation_timers: Dict[str, asyncio.Task[None]] = {}
        self.active_type_steps: Dict[str, TypeStepState] = {}
        self.pending_click_merges: Dict[
            str, PendingClickMerge
        ] = {}  # Track clicks that might be merged
        self.pending_enter_keys: List[RecordedEvent] = []  # Track Enter key events
        self.confirmation_delay = 1.0  # seconds to wait before confirming
        self.click_merge_window = (
            2.0  # seconds to wait for type event after click on input
        )
        self.step_counter = 0

    async def process_event(self, event: RecordedEvent) -> None:
        """Process a single recording event"""
        event_id = f"evt_{event.timestamp}_{event.type}"
        event.event_id = event_id

        # Add to buffer for pattern matching
        self.event_buffer.append(event)

        # Keep buffer size reasonable (last 100 events)
        if len(self.event_buffer) > 100:
            self.event_buffer = self.event_buffer[-100:]

        # Collect Enter key events for later merging
        if (
            event.type == "keypress"
            and event.data
            and event.data.get("key") == "Enter"
            and event.data.get("afterTyping")
        ):
            self.pending_enter_keys.append(event)

        # Determine action based on event type and context
        action = self._determine_action(event)

        if action.type == "create_step":
            await self._create_pending_step(event, event_id)
        elif action.type == "update_step" and action.step_id:
            await self._update_streaming_step(action.step_id, event)
        elif action.type == "merge_steps" and action.merge_from and action.merge_into:
            await self._merge_steps(action.merge_from, action.merge_into)
        elif action.type == "skip":
            pass

    def _determine_action(self, event: RecordedEvent) -> RecordingAction:
        """Smart logic to determine what to do with an event"""

        # Check for click on input element
        if event.type == "click" and self._is_input_element(event.target):
            # If clicking on a different input than what we're tracking,
            # we should finalize any existing TYPE steps for other fields
            clicked_selector = event.target.get("selector", "")

            # Clean up TYPE steps for other selectors
            for selector in list(self.active_type_steps.keys()):
                if selector != clicked_selector:
                    # Remove from tracking so it won't get more updates
                    del self.active_type_steps[selector]

            # Clean up any pending click merges for other selectors
            for selector in list(self.pending_click_merges.keys()):
                if selector != clicked_selector:
                    # Cancel the timer and create the click step
                    pending_merge = self.pending_click_merges[selector]
                    if pending_merge.timer:
                        pending_merge.timer.cancel()
                    # Create the click step that wasn't merged
                    asyncio.create_task(
                        self._create_click_from_pending_merge(pending_merge)
                    )
                    del self.pending_click_merges[selector]

            # Store this click event as pending merge
            self.pending_click_merges[clicked_selector] = PendingClickMerge(
                event=event, selector=clicked_selector, timestamp=time.time()
            )

            # Start a timer to create the click step if no type event arrives
            async def create_click_after_timeout() -> None:
                await asyncio.sleep(self.click_merge_window)
                if clicked_selector in self.pending_click_merges:
                    pending_merge = self.pending_click_merges.pop(clicked_selector)
                    await self._create_click_from_pending_merge(pending_merge)

            timer = asyncio.create_task(create_click_after_timeout())
            self.pending_click_merges[clicked_selector].timer = timer

            # Skip creating the click step for now
            return RecordingAction(type="skip", wait_for_merge=True)

        # Check for type events
        if event.type == "type":
            selector = event.target.get("selector", "")

            # Check if there's a pending click merge for this selector
            if selector in self.pending_click_merges:
                # Cancel the timer and remove the pending click
                pending_merge = self.pending_click_merges.pop(selector)
                if pending_merge.timer:
                    pending_merge.timer.cancel()

                # The click is now merged into this type event
                # Just create the type step with both event IDs
                # Continue to create the type step normally

            # Check for streaming updates
            if selector in self.active_type_steps:
                return RecordingAction(
                    type="update_step", step_id=self.active_type_steps[selector].step_id
                )

            # Also check if we have a confirmed TYPE step for this selector
            # This handles the case where typing continues after confirmation
            for step_id, step in self.pending_steps.items():
                if (
                    step.type == "TYPE"
                    and step.payload.get("targetDescription") == selector
                    and step.recording_status == RecordingStepStatus.CONFIRMED
                ):
                    # Re-activate tracking for this selector
                    self.active_type_steps[selector] = TypeStepState(
                        step_id=step_id,
                        current_value=event.data.get("value", "") if event.data else "",
                        last_update=time.time(),
                        selector=selector,
                    )
                    return RecordingAction(type="update_step", step_id=step_id)

        # Check for select change events
        if event.type == "select":
            return RecordingAction(type="create_step")

        # Check for keypress events (Enter key after typing)
        if event.type == "keypress":
            # Skip keypress events - they'll be merged with TYPE steps during processing
            return RecordingAction(type="skip")

        # Default: create new step
        return RecordingAction(type="create_step")

    def _is_input_element(self, target: Dict[str, Any]) -> bool:
        """Check if target is an input element that would have typing"""
        tag = target.get("tagName", "").upper()
        input_type = target.get("type", "")

        if tag in ["INPUT", "TEXTAREA"]:
            # Exclude non-text input types
            return input_type not in ["checkbox", "radio", "submit", "button"]
        return False

    async def _create_click_from_pending_merge(
        self, pending_merge: PendingClickMerge
    ) -> None:
        """Create a click step from a pending merge that didn't get merged with a type event"""
        await self._create_pending_step(
            pending_merge.event,
            pending_merge.event.event_id or f"evt_{pending_merge.timestamp}_click",
        )

    async def _create_pending_step(self, event: RecordedEvent, event_id: str) -> None:
        """Create a new pending step from an event"""
        step_id = f"rec_step_{self.step_counter}"
        self.step_counter += 1

        # Check if this is a TYPE event that had a click merged into it
        if event.type == "type":
            selector = event.target.get("selector", "")
            # We already removed it from pending_click_merges in _determine_action
            # But we can add a note in the metadata

        # Convert event to step
        step = self._event_to_step(event, step_id)
        if not step:
            return

        # Store in pending steps
        self.pending_steps[step_id] = step

        # Track TYPE steps for streaming
        if step.type == "TYPE":
            selector = event.target.get("selector", "")
            self.active_type_steps[selector] = TypeStepState(
                step_id=step_id,
                current_value=event.data.get("value", "") if event.data else "",
                last_update=time.time(),
                selector=selector,
            )

        # Send create event
        step_event = {
            "type": "recording.step.create",
            "data": {"step": self._step_to_dict(step), "tempId": step_id},
        }
        await self._send_step_event(step_event)

        # Start confirmation timer
        await self._start_confirmation_timer(step_id)

    def _event_to_step(
        self, event: RecordedEvent, step_id: str
    ) -> Optional[RecordingStep]:
        """Convert a recording event to a step"""
        step_type = None
        payload = {}

        if event.type == "click":
            step_type = "CLICK"
            selector = event.target.get("selector", "")
            payload = {
                "targetDescription": selector,
                "waitForUrl": None,
                "continueOnFail": False,
                # Add playwright field for compatibility with run executor
                "playwright": {"locator": selector, "options": {}},
            }
            # Add cache if we have element info
            if selector:
                payload["cache"] = self._create_cache_from_target(event.target)
        elif event.type == "type":
            step_type = "TYPE"
            selector = event.target.get("selector", "")

            # Check if there's an Enter key event for this element
            press_enter = False

            for enter_event in self.pending_enter_keys:
                enter_selector = enter_event.target.get("selector")

                if (
                    enter_selector == selector
                    and enter_event.timestamp > event.timestamp
                    and enter_event.timestamp - event.timestamp < 2.0
                ):  # Within 2 seconds
                    press_enter = True
                    break
                else:
                    pass

            payload = {
                "targetDescription": selector,
                "value": event.data.get("value", "") if event.data else "",
                "clearFirst": False,
                "pressEnter": press_enter,
                "replaceContent": False,
                # Add playwright field for compatibility with run executor
                "playwright": {
                    "locator": selector,
                    "options": {
                        "text": event.data.get("value", "") if event.data else "",
                        "delay": None,
                        "replaceContent": False,
                        "pressEnter": press_enter,
                    },
                },
            }
            # Add cache if we have element info
            if selector:
                payload["cache"] = self._create_cache_from_target(event.target)
        elif event.type == "select":
            step_type = "SELECT"
            selector = event.target.get("selector", "")
            payload = {
                "targetDescription": selector,
                "selectionMethod": "value",
                "optionValue": event.data.get("value", "") if event.data else "",
                # Add playwright field for compatibility with run executor
                "playwright": {"locator": selector, "options": {}},
            }
            # Add cache if we have element info
            if selector:
                payload["cache"] = self._create_cache_from_target(event.target)
        elif event.type == "navigate":
            step_type = "NAVIGATE"
            payload = {"url": event.data.get("url", "") if event.data else ""}
        elif event.type == "reload":
            step_type = "RELOAD"
            payload = {
                "hardReload": event.data.get("hardReload", False)
                if event.data
                else False,
                "waitUntil": "domcontentloaded",
                "timeout": "30000",
            }
        elif event.type == "copy":
            step_type = "COPY"
            copy_method = event.copyMethod or "element"
            payload = {
                "copyMethod": copy_method,
                "storeAs": "",
            }
            if copy_method == "element" and event.target:
                selector = event.target.get("selector", "")
                payload["targetDescription"] = selector
                # Add playwright field for element-based copy
                payload["playwright"] = {"locator": selector, "options": {}}
                # Add cache for element-based copy
                if selector:
                    payload["cache"] = self._create_cache_from_target(event.target)
        elif event.type == "paste":
            step_type = "PASTE"
            selector = event.target.get("selector", "")
            payload = {
                "targetDescription": selector,
                "pasteMethod": "keyboard",
                "clearFirst": False,
                "fromVariable": "",
                # Add playwright field for compatibility with run executor
                "playwright": {"locator": selector, "options": {}},
            }
            # Add cache if we have element info
            if selector:
                payload["cache"] = self._create_cache_from_target(event.target)

        if not step_type:
            return None

        return RecordingStep(
            id=step_id,
            type=step_type,
            payload=payload,
            recording_status=RecordingStepStatus.PENDING,
            recording_metadata={
                "createdAt": int(time.time() * 1000),
                "lastUpdatedAt": int(time.time() * 1000),
                "sourceEventIds": [event.event_id] if event.event_id else [],
            },
        )

    async def _update_streaming_step(self, step_id: str, event: RecordedEvent) -> None:
        """Update a step that's actively streaming (e.g., typing)"""
        step = self.pending_steps.get(step_id)
        if not step:
            return

        # Update step payload
        if step.type == "TYPE" and event.type == "type":
            new_value = event.data.get("value", "") if event.data else ""

            # Send update event
            await self._send_step_event(
                {
                    "type": "recording.step.update",
                    "data": {
                        "stepId": step_id,
                        "updates": [
                            {
                                "field": "payload.value",
                                "value": new_value,
                                "operation": "set",
                            }
                        ],
                        "metadata": {
                            "lastEventId": event.event_id,
                            "timestamp": int(time.time() * 1000),
                        },
                    },
                }
            )

            # Update local state
            step.payload["value"] = new_value
            step.recording_metadata["lastUpdatedAt"] = int(time.time() * 1000)
            step.recording_metadata["sourceEventIds"].append(event.event_id)

            # Update TYPE step state
            selector = event.target.get("selector", "")
            if selector in self.active_type_steps:
                self.active_type_steps[selector].current_value = new_value
                self.active_type_steps[selector].last_update = time.time()

            # Change status to streaming if not already (or if it was confirmed)
            if step.recording_status in [
                RecordingStepStatus.PENDING,
                RecordingStepStatus.CONFIRMED,
            ]:
                old_status = step.recording_status
                step.recording_status = RecordingStepStatus.STREAMING
                await self._send_step_event(
                    {
                        "type": "recording.step.status",
                        "data": {
                            "stepId": step_id,
                            "oldStatus": old_status,
                            "newStatus": RecordingStepStatus.STREAMING,
                            "reason": "Active typing",
                        },
                    }
                )

            # Reset confirmation timer
            await self._start_confirmation_timer(step_id)

    async def _merge_steps(self, from_id: str, into_id: str) -> None:
        """Merge one step into another"""
        from_step = self.pending_steps.get(from_id)
        into_step = self.pending_steps.get(into_id)

        if not from_step or not into_step:
            return

        # Send merge event
        await self._send_step_event(
            {
                "type": "recording.step.merge",
                "data": {
                    "fromId": from_id,
                    "intoId": into_id,
                    "mergedFields": ["targetDescription"],
                },
            }
        )

        # Update step status
        from_step.recording_status = RecordingStepStatus.MERGED
        from_step.recording_metadata["mergedIntoId"] = into_id

        # Merge source event IDs
        into_step.recording_metadata["sourceEventIds"].extend(
            from_step.recording_metadata["sourceEventIds"]
        )

    async def _start_confirmation_timer(self, step_id: str) -> None:
        """Start or reset confirmation timer for a step"""
        # Cancel existing timer
        if step_id in self.confirmation_timers:
            self.confirmation_timers[step_id].cancel()

        # Create new timer
        async def confirm_step() -> None:
            await asyncio.sleep(self.confirmation_delay)
            step = self.pending_steps.get(step_id)
            if step and step.recording_status in [
                RecordingStepStatus.PENDING,
                RecordingStepStatus.STREAMING,
            ]:
                step.recording_status = RecordingStepStatus.CONFIRMED

                # Don't clean up TYPE step tracking here - keep it active
                # so subsequent typing in the same field updates this step
                # We'll clean it up when recording stops or a different field is typed

                await self._send_step_event(
                    {
                        "type": "recording.step.status",
                        "data": {
                            "stepId": step_id,
                            "oldStatus": RecordingStepStatus.STREAMING,
                            "newStatus": RecordingStepStatus.CONFIRMED,
                            "reason": "Confirmation timer elapsed",
                        },
                    }
                )

        self.confirmation_timers[step_id] = asyncio.create_task(confirm_step())

    async def _send_step_event(self, event: Dict[str, Any]) -> None:
        """Send a step event via WebSocket"""
        try:
            await self.ws_send(json.dumps(event))
        except Exception as e:
            logger.error(
                "Error sending step event", category=LogCategory.API, error=str(e)
            )

    def _step_to_dict(self, step: RecordingStep) -> Dict[str, Any]:
        """Convert RecordingStep to dictionary for JSON serialization"""
        return {
            "id": step.id,
            "type": step.type,
            "payload": step.payload,
            "recordingStatus": step.recording_status.value,
            "recordingMetadata": step.recording_metadata,
        }

    async def process_event_batch(self, events: List[Dict[str, Any]]) -> None:
        """Process a batch of events"""
        for event_data in events:
            event = RecordedEvent(
                type=event_data.get("type", ""),
                timestamp=event_data.get("timestamp", time.time()),
                target=event_data.get("target", {}),
                data=event_data.get("data"),
            )
            await self.process_event(event)

    def get_confirmed_steps(self) -> List[RecordingStep]:
        """Get all confirmed steps in order"""
        return [
            step
            for step in self.pending_steps.values()
            if step.recording_status == RecordingStepStatus.CONFIRMED
        ]

    async def flush_pending_merges(self) -> None:
        """Flush all pending click merges immediately"""
        # Process all pending click merges
        for selector in list(self.pending_click_merges.keys()):
            pending_merge = self.pending_click_merges.pop(selector)
            if pending_merge.timer:
                pending_merge.timer.cancel()
            # Create the click step that wasn't merged
            await self._create_click_from_pending_merge(pending_merge)

    def clear(self) -> None:
        """Clear all state"""
        self.event_buffer.clear()
        self.pending_steps.clear()
        self.active_type_steps.clear()
        self.pending_enter_keys.clear()

        # Cancel all confirmation timers
        for timer in self.confirmation_timers.values():
            timer.cancel()
        self.confirmation_timers.clear()

        # Cancel all pending click merge timers
        for pending_merge in self.pending_click_merges.values():
            if pending_merge.timer:
                pending_merge.timer.cancel()
        self.pending_click_merges.clear()

        self.step_counter = 0

    def _create_cache_from_target(self, target: Dict[str, Any]) -> Dict[str, Any]:
        """Create cache object from recording target data"""
        return {
            "selector": target.get("selector", ""),
            "tagName": target.get("tagName", ""),
            "text": target.get("text", target.get("textContent", "")),
            "attributes": target.get("attributes", {}),
            "visible": True,  # Element was visible when recorded
            "enabled": True,  # Element was enabled when recorded
            # Note: boundingBox would need coordinates from data field
            "alternativeSelectors": [],  # Could be generated here if needed
        }

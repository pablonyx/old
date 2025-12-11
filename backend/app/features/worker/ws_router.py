"""WebSocket Message Router for cross-process communication.

This module provides message routing capabilities for WebSocket connections
distributed across multiple processes, using Redis Pub/Sub.

Key Features:
- Reliable message delivery with retries
- Circuit breaker for fault tolerance
- Message prioritization
- Delivery tracking and metrics
"""

import asyncio
import json
import time
import uuid
from dataclasses import dataclass, field
from datetime import datetime
from enum import Enum
from typing import Any, Callable, Dict, List, Optional

import structlog

from backend.app.features.worker.pubsub_manager import pubsub_manager
from backend.app.features.worker.types import ConnectionType
from backend.app.features.worker.ws_registry import registry
from backend.app.redis_client import get_redis
from backend.app.shared.ws_types import (
    RouterDirectMessage,
    WebSocketMetrics,
)

# Redis client will be initialized on first use
_redis_client = None


async def _get_redis() -> Any:
    """Get or create Redis client."""
    global _redis_client
    if _redis_client is None:
        _redis_client = await get_redis()
    return _redis_client


logger = structlog.get_logger(__name__)

# Redis channels
ROUTER_CHANNEL_PREFIX = "ws:router:"
BROADCAST_CHANNEL = "ws:broadcast"
DIRECT_MESSAGE_CHANNEL_PREFIX = "ws:direct:"

# Circuit breaker settings
CIRCUIT_BREAKER_THRESHOLD = 5  # failures before opening
CIRCUIT_BREAKER_TIMEOUT = 30  # seconds before retrying

# Subscription limits
MAX_SUBSCRIPTIONS = 1000  # Maximum number of channel subscriptions
MAX_HANDLERS_PER_SESSION = 10  # Maximum handlers per session


class MessagePriority(Enum):
    """Message priority levels."""

    HIGH = 1
    NORMAL = 2
    LOW = 3


class DeliveryStatus(Enum):
    """Message delivery status."""

    PENDING = "pending"
    DELIVERED = "delivered"
    FAILED = "failed"
    RETRY = "retry"


@dataclass
class Message:
    """Message to be routed."""

    id: str = field(default_factory=lambda: str(uuid.uuid4()))
    session_id: str = ""
    connection_type: ConnectionType = ConnectionType.STEPS
    payload: Dict[str, Any] = field(default_factory=dict)
    priority: MessagePriority = MessagePriority.NORMAL
    created_at: datetime = field(default_factory=datetime.utcnow)
    retry_count: int = 0
    max_retries: int = 3
    metadata: Dict[str, Any] = field(default_factory=dict)


@dataclass
class CircuitBreaker:
    """Circuit breaker for fault tolerance."""

    failure_count: int = 0
    last_failure_time: Optional[float] = None
    is_open: bool = False
    threshold: int = CIRCUIT_BREAKER_THRESHOLD
    timeout: int = CIRCUIT_BREAKER_TIMEOUT

    def record_success(self) -> None:
        """Record a successful operation."""
        self.failure_count = 0
        self.is_open = False

    def record_failure(self) -> None:
        """Record a failed operation."""
        self.failure_count += 1
        self.last_failure_time = time.time()

        if self.failure_count >= self.threshold:
            self.is_open = True
            logger.warning(
                f"Circuit breaker opened after {self.failure_count} failures"
            )

    def can_proceed(self) -> bool:
        """Check if operation can proceed."""
        if not self.is_open:
            return True

        # Check if timeout has passed
        if self.last_failure_time and (
            time.time() - self.last_failure_time > self.timeout
        ):
            self.is_open = False
            self.failure_count = 0
            logger.info("Circuit breaker reset after timeout")
            return True

        return False


class WebSocketRouter:
    """Routes messages between WebSocket connections across processes."""

    def __init__(self) -> None:
        """Initialize the router."""
        self.process_id = registry.process_id
        self._subscribed_channels: set[str] = set()  # Track subscribed channels
        self._local_handlers: Dict[str, List[Callable[..., Any]]] = {}
        self._circuit_breakers: Dict[str, CircuitBreaker] = {}
        self._router_task: Optional[asyncio.Task[None]] = None
        self._delivery_tracking: Dict[str, DeliveryStatus] = {}
        self._session_mappings: Dict[str, str] = {}  # old_session -> new_session
        self._pending_messages: Optional[asyncio.Queue[Message]] = None
        self._started = False

    async def register_session_mapping(
        self, old_session_id: str, new_session_id: str
    ) -> None:
        """Register a session mapping for warm pool transitions.

        Args:
            old_session_id: The original session ID (e.g., warm-xxx)
            new_session_id: The new session ID to map to
        """
        logger.info(
            f"DEBUG_RUNNER: [ROUTER_SESSION_MAPPING_REGISTERED] old_session={old_session_id} new_session={new_session_id} total_mappings={len(self._session_mappings) + 1}"
        )
        # logger.info(
        #     f"Registering session mapping: {old_session_id} -> {new_session_id}"
        # )
        self._session_mappings[old_session_id] = new_session_id

        # SIMPLIFIED: Also register with the registry for consistency
        await registry.register_session_mapping(old_session_id, new_session_id)

        # MULTI-SERVER: Store in Redis for cross-process access
        # mapping_key = f"session_mapping:{old_session_id}"
        # redis = await _get_redis()
        # await redis.setex(mapping_key, 600, new_session_id)
        #
        # # Store reverse mapping for cleanup only (not for resolution)
        # reverse_key = f"session_mapping_reverse:{new_session_id}"
        # redis = await _get_redis()
        # await redis.sadd(reverse_key, old_session_id)
        # await redis.expire(reverse_key, 600)

    async def unregister_session_mapping(self, old_session_id: str) -> None:
        """Remove a session mapping.

        Args:
            old_session_id: The original session ID to unmap
        """
        if old_session_id in self._session_mappings:
            new_session_id = self._session_mappings[old_session_id]
            logger.info(
                f"DEBUG_RUNNER: [ROUTER_SESSION_MAPPING_UNREGISTERED] old_session={old_session_id} was_mapped_to={new_session_id}"
            )
            del self._session_mappings[old_session_id]

            # SIMPLIFIED: Also unregister from the registry
            await registry.unregister_session_mapping(old_session_id)

            # MULTI-SERVER: Remove from Redis
            # redis = await _get_redis()
            # await redis.delete(f"session_mapping:{old_session_id}")
            # await redis.srem(
            #     f"session_mapping_reverse:{new_session_id}", old_session_id
            # )

            logger.info(f"Unregistered session mapping: {old_session_id}")
        else:
            logger.info(
                f"DEBUG_RUNNER: [ROUTER_SESSION_MAPPING_NOT_FOUND] old_session={old_session_id} not_in_mappings=true"
            )

    async def _resolve_session_id(self, session_id: str) -> str:
        """Resolve a session ID through mappings.

        Args:
            session_id: The session ID to resolve

        Returns:
            The mapped session ID if a mapping exists, otherwise the original
        """
        # Check local cache first
        if session_id in self._session_mappings:
            return self._session_mappings[session_id]

        # SIMPLIFIED: Check registry for mapping (which uses in-memory storage)
        mapped_id = await registry.get_session_mapping(session_id)
        if mapped_id is not None:
            # Cache locally
            self._session_mappings[session_id] = mapped_id
            logger.debug(f"Resolved {session_id} -> {mapped_id}")
            return str(mapped_id)

        # MULTI-SERVER: Check Redis for cross-process mappings
        # mapping_key = f"session_mapping:{session_id}"
        # redis = await _get_redis()
        # mapped_id = await redis.get(mapping_key)
        # if mapped_id:
        #     # Cache locally
        #     self._session_mappings[session_id] = mapped_id
        #     logger.debug(f"Resolved {session_id} -> {mapped_id}")
        #     return str(mapped_id)

        return session_id

    async def start(self) -> None:
        """Start the router."""
        logger.info(f"Starting WebSocket router for process {self.process_id}")
        # Create queue here
        self._pending_messages = asyncio.Queue()
        self._started = True
        self._router_task = asyncio.create_task(self._process_messages())

        # Start the pubsub manager
        await pubsub_manager.start()

        # Subscribe to broadcast channel
        await self._subscribe_to_channel(BROADCAST_CHANNEL)

        # Subscribe to direct messages for this process
        direct_channel = f"{DIRECT_MESSAGE_CHANNEL_PREFIX}{self.process_id}"
        await self._subscribe_to_channel(direct_channel)

        # Start cleanup task
        self._cleanup_task = asyncio.create_task(self._periodic_cleanup())

    async def stop(self) -> None:
        """Stop the router."""
        logger.info(f"Stopping WebSocket router for process {self.process_id}")

        self._started = False

        if self._router_task:
            self._router_task.cancel()
            try:
                await self._router_task
            except asyncio.CancelledError:
                pass

        # Stop cleanup task
        if hasattr(self, "_cleanup_task") and self._cleanup_task:
            self._cleanup_task.cancel()
            try:
                await self._cleanup_task
            except asyncio.CancelledError:
                pass

        # Unsubscribe from all channels
        for channel in list(self._subscribed_channels):
            await self._unsubscribe_from_channel(channel)

        # Stop the pubsub manager
        await pubsub_manager.stop()

        # Clear subscribed channels
        self._subscribed_channels.clear()

    async def register_handler(
        self,
        session_id: str,
        connection_type: ConnectionType,
        handler: Callable[
            [Dict[str, Any]], None
        ],  # Handler still takes dict for flexibility
    ) -> None:
        """Register a local handler for messages.

        Args:
            session_id: The session ID
            connection_type: Type of connection
            handler: Callback function for messages
        """
        # Use enum value for consistent key format
        key = f"{session_id}:{connection_type.value}"
        if key not in self._local_handlers:
            self._local_handlers[key] = []

        # Check handler limit
        if len(self._local_handlers[key]) >= MAX_HANDLERS_PER_SESSION:
            logger.warning(
                f"[ROUTER] Handler limit reached for {key}. Removing oldest handler."
            )
            self._local_handlers[key].pop(0)

        self._local_handlers[key].append(handler)

        # Subscribe to session channel (will skip if already subscribed)
        channel = f"{ROUTER_CHANNEL_PREFIX}{session_id}"
        await self._subscribe_to_channel(channel)

        # WARM POOL DEBUG LOGGING
        is_warm_pool = session_id.startswith("warm-")
        logger.info(
            f"[WARM_POOL_DEBUG] ROUTER_REGISTER_HANDLER: session_id={session_id}, "
            f"connection_type={connection_type.value}, key={key}, "
            f"is_warm_pool={is_warm_pool}, handlers_for_key={len(self._local_handlers[key])}, "
            f"total_handler_keys={len(self._local_handlers)}, subscribed_channel={channel}"
        )

        # logger.info(f"[ROUTER] Registered handler for {key}")
        # logger.info(f"[ROUTER_DEBUG] Handler registration details: session_id={session_id}, connection_type={connection_type.value}, total_handlers_for_key={len(self._local_handlers[key])}, all_registered_keys={list(self._local_handlers.keys())}")

        # ──────────────────────────────────────────────────────────
        # If this session was *already* mapped to another id
        # (warm-runner <-> consumer session), also register the same
        # handler under the alias so that look-ups using either id work.
        # This avoids one-way routing issues where frames never reach
        # Studio because it queries with the consumer id.
        # ──────────────────────────────────────────────────────────
        from .ws_registry import registry  # local import to avoid cycle

        mapped_ids = registry.get_aliases(session_id)
        # if mapped_ids:
        #     logger.info(f"[ROUTER] Found aliases for {session_id}: {list(mapped_ids)}")

        for alias_id in mapped_ids:
            alias_key = f"{alias_id}:{connection_type.value}"
            if alias_key not in self._local_handlers:
                self._local_handlers[alias_key] = []
            if handler not in self._local_handlers[alias_key]:
                self._local_handlers[alias_key].append(handler)
                logger.info(f"[ROUTER] Added alias handler: {key} -> {alias_key}")
                # Also subscribe to the aliased channel
                alias_channel = f"{ROUTER_CHANNEL_PREFIX}{alias_id}"
                await self._subscribe_to_channel(alias_channel)

    async def unregister_handler(
        self,
        session_id: str,
        connection_type: ConnectionType,
        handler: Callable[[Dict[str, Any]], None],
    ) -> None:
        """Unregister a local handler.

        Args:
            session_id: The session ID
            connection_type: Type of connection
            handler: Callback function to remove
        """
        # Use enum value for consistent key format
        key = f"{session_id}:{connection_type.value}"

        # WARM POOL DEBUG LOGGING
        is_warm_pool = session_id.startswith("warm-")
        handlers_before = len(self._local_handlers.get(key, []))

        if key in self._local_handlers:
            try:
                self._local_handlers[key].remove(handler)
                if not self._local_handlers[key]:
                    del self._local_handlers[key]
            except ValueError:
                pass

        handlers_after = len(self._local_handlers.get(key, []))

        logger.info(
            f"[WARM_POOL_DEBUG] ROUTER_UNREGISTER_HANDLER: session_id={session_id}, "
            f"connection_type={connection_type.value}, key={key}, "
            f"is_warm_pool={is_warm_pool}, handlers_before={handlers_before}, "
            f"handlers_after={handlers_after}, key_deleted={key not in self._local_handlers}"
        )

        # Check if we should unsubscribe from the channel
        # Only unsubscribe if no handlers left for this session
        should_unsubscribe = True
        for handler_key in self._local_handlers:
            if handler_key.startswith(f"{session_id}:"):
                should_unsubscribe = False
                break

        if should_unsubscribe:
            channel = f"{ROUTER_CHANNEL_PREFIX}{session_id}"
            logger.info(
                f"[WARM_POOL_DEBUG] ROUTER_UNSUBSCRIBE: session_id={session_id}, "
                f"channel={channel}, is_warm_pool={is_warm_pool}"
            )
            await self._unsubscribe_from_channel(channel)

    async def send_message(
        self,
        session_id: str,
        connection_type: ConnectionType,
        payload: Dict[str, Any],
        priority: MessagePriority = MessagePriority.NORMAL,
    ) -> str:
        """Send a message to a connection.

        Args:
            session_id: The session ID
            connection_type: Type of connection
            payload: Message payload
            priority: Message priority

        Returns:
            Message ID for tracking
        """
        # logger.info(
        #     f"[ROUTER ENTRY] ============ SEND_MESSAGE CALLED ============"
        # )
        # logger.info(
        #     f"DEBUG_RUNNER: [ROUTER_SEND_MESSAGE] session_id={session_id} type={connection_type.value} payload_type={payload.get('type', 'unknown')}"
        # )
        # logger.info(
        #     f"[ROUTER] send_message called for {session_id}:{connection_type.value}"
        # )

        # Special logging for command_status messages
        # if payload.get("event") == "command_status" or payload.get("type") == "command_status":
        #     logger.info(
        #         f"[ROUTER DEBUG] Processing command_status message: session_id={session_id}, msg_id={payload.get('id')}, verb={payload.get('verb')}, status={payload.get('status')}"
        #     )
        #     logger.info(
        #         f"[ROUTER DEBUG] Full payload keys: {list(payload.keys())}"
        #     )
        #     logger.info(
        #         f"[ROUTER DEBUG] Handler keys available: {list(self._local_handlers.keys())}"
        #     )

        # Resolve session ID through mappings
        resolved_session_id = await self._resolve_session_id(session_id)

        # If the session was mapped, log it for debugging
        # if resolved_session_id != session_id:
        #     logger.info(
        #         f"DEBUG_RUNNER: [ROUTER_SESSION_RESOLVED] original={session_id} resolved={resolved_session_id}"
        #     )
        #     logger.info(
        #         f"[ROUTER] 🔄 Resolved session mapping: {session_id} -> {resolved_session_id}"
        #     )
        # else:
        #     logger.info(
        #         f"[ROUTER] No session mapping found for {session_id}, using original"
        #     )

        message = Message(
            session_id=resolved_session_id,
            connection_type=connection_type,
            payload=payload,
            priority=priority,
        )

        # Check if connection is local
        is_local = await registry.is_connection_local(
            resolved_session_id, connection_type
        )
        # logger.info(
        #     f"[ROUTER] Connection check for {resolved_session_id}:{connection_type.value} - is_local: {is_local}"
        # )

        if is_local:
            # CRITICAL FIX: Check if we need to route to a warm runner handler
            # Even if we have a local connection registered, the handler might be on the warm ID
            warm_sessions = registry._reverse_mappings.get(session_id, set())

            if warm_sessions:
                # logger.info(
                #     f"DEBUG_RUNNER: [ROUTER_REVERSE_MAPPING_FOUND] session_id={session_id} warm_sessions={list(warm_sessions)}"
                # )
                # logger.info(
                #     f"[ROUTER] Found reverse mappings for {session_id}: {list(warm_sessions)}"
                # )
                # Try to deliver to warm runner first
                for warm_id in warm_sessions:
                    if warm_id and warm_id.startswith("warm-"):
                        # Check if warm runner has a handler (not just connection)
                        warm_key = f"{warm_id}:{connection_type.value}"
                        if warm_key in self._local_handlers:
                            logger.info(
                                f"DEBUG_RUNNER: [ROUTER_WARM_HANDLER_FOUND] session_id={session_id} warm_id={warm_id} handler_key={warm_key}"
                            )
                            logger.info(
                                f"[ROUTER] Routing to warm runner handler: {session_id} -> {warm_id}"
                            )
                            # Update message to use warm ID for handler delivery
                            message.session_id = warm_id
                            await self._deliver_locally(message)
                            return message.id
                        else:
                            logger.info(
                                f"[ROUTER] Warm runner {warm_id} has no handler registered"
                            )

            # If no warm runner handler found, deliver to original session
            await self._deliver_locally(message)
            # logger.info(
            #     f"DEBUG_RUNNER: [ROUTER_LOCAL_DELIVERY] session_id={message.session_id} original_session={session_id}"
            # )
        else:
            # For warm pool, we need to check if the ORIGINAL session has a local handler
            # This happens when we resolve a real session ID but the handler is under warm ID
            if session_id != resolved_session_id:
                # Check reverse - maybe we need to send to warm runner instead
                # SIMPLIFIED: Use registry's in-memory reverse mappings
                warm_sessions = registry._reverse_mappings.get(session_id, set())

                # MULTI-SERVER: Would check Redis
                # reverse_key = f"session_mapping_reverse:{session_id}"
                # redis = await _get_redis()
                # warm_sessions = await redis.smembers(reverse_key)

                logger.info(
                    f"DEBUG_RUNNER: [ROUTER_CHECKING_REVERSE] session_id={session_id} warm_sessions={list(warm_sessions) if warm_sessions else []}"
                )
                logger.info(
                    f"[ROUTER] Checking reverse mapping for {session_id}: {list(warm_sessions) if warm_sessions else []}"
                )

                for warm_id in warm_sessions:
                    if warm_id and warm_id.startswith("warm-"):
                        # Check if warm runner is local
                        warm_is_local = await registry.is_connection_local(
                            warm_id, connection_type
                        )
                        if warm_is_local:
                            logger.info(
                                f"[ROUTER] Found local warm runner {warm_id} for {session_id}"
                            )
                            # Update message to use warm ID
                            message.session_id = warm_id
                            await self._deliver_locally(message)
                            return message.id

            await self._route_message(message)

        return message.id

    async def broadcast_message(
        self,
        payload: Dict[str, Any],
        filter_fn: Optional[Callable[[str, ConnectionType], bool]] = None,
    ) -> int:
        """Broadcast a message to multiple connections.

        Args:
            payload: Message payload
            filter_fn: Optional filter function for connections

        Returns:
            Number of connections targeted
        """
        # Get all connections
        pattern = "ws:registry:*"
        redis = await _get_redis()
        connection_keys = await redis.keys(pattern)
        count = 0

        for key in connection_keys:
            parts = key.split(":")
            if len(parts) >= 4:
                session_id = parts[2]
                connection_type = ConnectionType(parts[3])

                if filter_fn and not filter_fn(session_id, connection_type):
                    continue

                await self.send_message(session_id, connection_type, payload)
                count += 1

        return count

    async def get_delivery_status(self, message_id: str) -> Optional[DeliveryStatus]:
        """Get delivery status of a message.

        Args:
            message_id: The message ID

        Returns:
            Delivery status if tracked
        """
        return self._delivery_tracking.get(message_id)

    # Private methods

    async def _subscribe_to_channel(self, channel: str) -> None:
        """Subscribe to a Redis channel."""
        # Check if already subscribed to prevent duplicate subscriptions
        if channel in self._subscribed_channels:
            logger.debug(f"[ROUTER] Already subscribed to channel: {channel}")
            return

        # Check subscription limit
        if len(self._subscribed_channels) >= MAX_SUBSCRIPTIONS:
            logger.error(
                f"[ROUTER] Subscription limit reached ({MAX_SUBSCRIPTIONS}). Cannot subscribe to {channel}"
            )
            # Clean up old warm pool subscriptions
            await self._emergency_cleanup()
            # If still over limit, reject
            if len(self._subscribed_channels) >= MAX_SUBSCRIPTIONS:
                raise RuntimeError(
                    f"Maximum subscription limit ({MAX_SUBSCRIPTIONS}) reached"
                )

        logger.info(f"[ROUTER] Attempting to subscribe to channel: {channel}")
        try:
            # Subscribe using the shared pubsub manager
            await pubsub_manager.subscribe(channel, self._handle_channel_message)
            self._subscribed_channels.add(channel)
            logger.info(f"[ROUTER] Subscribed to Redis channel: {channel}")
        except Exception as e:
            logger.error(
                f"[ROUTER] Failed to subscribe to {channel}: {e}", exc_info=True
            )
            raise

    # Removed _listen_to_channel method as it's now handled by pubsub_manager

    async def _handle_channel_message(self, channel: str, data: Any) -> None:
        """Handle a message from a channel."""
        # logger.info(
        #     "[ROUTER] Received message on channel",
        #     channel=channel,
        #     process_id=self.process_id,
        # )
        # logger.info(data)

        try:
            if isinstance(data, bytes):
                data = data.decode("utf-8")

            message_data = json.loads(data)

            # Convert connection_type string to enum if needed
            if isinstance(message_data.get("connection_type"), str):
                message_data["connection_type"] = ConnectionType(
                    message_data["connection_type"]
                )

            # Convert priority string to enum if needed
            if isinstance(message_data.get("priority"), (str, int)):
                if isinstance(message_data["priority"], str):
                    # Find the enum by value
                    for p in MessagePriority:
                        if p.value == int(message_data["priority"]):
                            message_data["priority"] = p
                            break
                else:
                    # It's already an int
                    for p in MessagePriority:
                        if p.value == message_data["priority"]:
                            message_data["priority"] = p
                            break

            # Convert created_at string to datetime if needed
            if isinstance(message_data.get("created_at"), str):
                message_data["created_at"] = datetime.fromisoformat(
                    message_data["created_at"]
                )

            message = Message(**message_data)

            # NEW: Handle reverse routing for warm pool messages
            if (
                message.session_id.startswith("warm-")
                and message.session_id in self._session_mappings
            ):
                mapped_id = self._session_mappings[message.session_id]
                target_channel = f"{ROUTER_CHANNEL_PREFIX}{mapped_id}"
                await pubsub_manager.publish_json(target_channel, message_data)
                logger.info(
                    f"[ROUTER] Reverse routed message from {message.session_id} to {mapped_id}"
                )

            # Use enum value for consistent key format
            conn_type_str = (
                message.connection_type.value
                if isinstance(message.connection_type, ConnectionType)
                else message.connection_type
            )
            key = f"{message.session_id}:{conn_type_str}"

            # Check for handlers under the direct session ID
            has_direct_handlers = key in self._local_handlers

            # Also check if there's a warm runner mapping
            # Look for any warm-* session that maps to this session ID
            warm_handler_key = None

            # First check local cache
            for mapping_from, mapping_to in self._session_mappings.items():
                if mapping_to == message.session_id and mapping_from.startswith(
                    "warm-"
                ):
                    warm_handler_key = f"{mapping_from}:{conn_type_str}"
                    break

            # If not found locally, check Redis for reverse mapping
            if not warm_handler_key:
                # SIMPLIFIED: Use registry's in-memory reverse mappings
                warm_sessions = registry._reverse_mappings.get(
                    message.session_id, set()
                )

                # MULTI-SERVER: Would check Redis
                # reverse_key = f"session_mapping_reverse:{message.session_id}"
                # redis = await _get_redis()
                # warm_sessions = await redis.smembers(reverse_key)

                logger.info(
                    f"[ROUTER] Checking reverse mapping for {message.session_id}",
                    warm_sessions=list(warm_sessions) if warm_sessions else [],
                )
                for warm_session in warm_sessions:
                    if warm_session and warm_session.startswith("warm-"):
                        # Verify the mapping is still valid
                        # SIMPLIFIED: Check registry mapping
                        mapped_to = await registry.get_session_mapping(warm_session)

                        # MULTI-SERVER: Would check Redis
                        # mapping_key = f"session_mapping:{warm_session}"
                        # redis = await _get_redis()
                        # mapped_to = await redis.get(mapping_key)
                        logger.info(
                            f"[ROUTER] Verifying mapping {warm_session} -> {mapped_to}"
                        )
                        if mapped_to and mapped_to == message.session_id:
                            warm_handler_key = f"{warm_session}:{conn_type_str}"
                            # Cache it locally
                            self._session_mappings[warm_session] = message.session_id
                            break

            # Log all available handlers for debugging
            # logger.info(
            #     "[ROUTER] Handler check",
            #     message_session=message.session_id,
            #     direct_key=key,
            #     has_direct_handlers=has_direct_handlers,
            #     warm_handler_key=warm_handler_key,
            #     has_warm_handlers=warm_handler_key in self._local_handlers
            #     if warm_handler_key
            #     else False,
            #     all_handler_keys=list(self._local_handlers.keys()),
            #     local_mappings=self._session_mappings,
            # )

            # Try direct handlers first
            if has_direct_handlers:
                logger.info(f"[ROUTER] Using direct handler for {key}")
                await self._deliver_locally(message)
            elif warm_handler_key and warm_handler_key in self._local_handlers:
                # Deliver to warm runner's handler
                logger.info(
                    f"[ROUTER] Using warm pool handler: {message.session_id} -> {warm_handler_key}"
                )
                # Store original session ID for response routing
                message.metadata["original_session_id"] = message.session_id
                message.session_id = warm_handler_key.split(":")[
                    0
                ]  # Use warm session ID
                await self._deliver_locally(message)
            else:
                # Queue for routing if not local
                logger.warning(
                    f"[ROUTER] No handlers found for {message.session_id}, queueing for routing"
                )
                if self._started and self._pending_messages is not None:
                    await self._pending_messages.put(message)
                else:
                    logger.error(
                        f"[ROUTER] Router not started yet, cannot queue message for {message.session_id}. "
                        "Ensure router.start() is called before processing messages."
                    )

        except Exception as e:
            logger.error(f"Error handling channel message: {e}")

    async def _deliver_locally(self, message: Message) -> None:
        """Deliver a message to local handlers."""
        # logger.info(
        #     f"[ROUTER DEBUG] _deliver_locally called: session_id={message.session_id}, connection_type={message.connection_type}, payload_type={message.payload.get('type') or message.payload.get('event')}"
        # )

        # Use enum value for consistent key format
        conn_type_str = (
            message.connection_type.value
            if isinstance(message.connection_type, ConnectionType)
            else message.connection_type
        )
        key = f"{message.session_id}:{conn_type_str}"
        handlers = self._local_handlers.get(key, [])

        # logger.info(
        #     f"[ROUTER] Looking for handlers with key {key}, found {len(handlers)} handlers"
        # )

        # Debug logging if no handlers found
        if len(handlers) == 0:
            logger.warning(
                f"[ROUTER DEBUG] No handlers found for key={key}. Available handler keys: {list(self._local_handlers.keys())}"
            )

        delivered = False

        # Direct delivery to handlers
        if handlers:
            # logger.info(
            #     f"[ROUTER] Delivering message to {len(handlers)} handler(s) for {key}"
            # )
            # Use a copy of the list so we can modify during iteration
            handlers_copy = handlers.copy()
            for _idx, handler in enumerate(handlers_copy):
                try:
                    # logger.info(f"[ROUTER_DEBUG] Calling handler {idx+1}/{len(handlers_copy)} for key={key}, payload_type={message.payload.get('type') or message.payload.get('event')}, payload_keys={list(message.payload.keys())[:10]}")
                    await handler(message.payload)
                    delivered = True
                    # logger.info(f"[ROUTER_DEBUG] Handler {idx+1} completed successfully for key={key}")
                except Exception:
                    # logger.error(f"Error in message handler: {e}")
                    # logger.error(f"[ROUTER_DEBUG] Handler {idx+1} failed for key={key}, error={str(e)}, error_type={type(e).__name__}")
                    # Remove dead handler
                    if handler in handlers:
                        handlers.remove(handler)
                        logger.warning(f"[ROUTER] Removed dead handler for {key}")

        # NEW: Fan-out from warm-id to real-ids
        if not delivered and message.session_id.startswith("warm-"):
            # Ask the registry for every "real" id this warm runner is mapped to
            real_ids = registry._forward_mappings.get(message.session_id, set())
            if real_ids:
                logger.info(
                    f"[ROUTER] Fan-out {message.session_id} → {list(real_ids)} (conn={message.connection_type})"
                )
                for real_id in real_ids:
                    real_key = f"{real_id}:{conn_type_str}"
                    real_handlers = self._local_handlers.get(real_key, [])
                    if real_handlers:
                        logger.info(
                            f"[ROUTER] Delivering to {len(real_handlers)} handler(s) for mapped ID {real_id}"
                        )
                        # Use a copy of the list so we can modify during iteration
                        real_handlers_copy = real_handlers.copy()
                        for handler in real_handlers_copy:
                            try:
                                await handler(message.payload)
                                delivered = True
                            except Exception as e:
                                logger.error(
                                    f"Error in message handler for {real_id}: {e}"
                                )
                                # Remove dead handler
                                if handler in real_handlers:
                                    real_handlers.remove(handler)
                                    logger.warning(
                                        f"[ROUTER] Removed dead handler for {real_key}"
                                    )

        # WARM POOL FIX: If still no handlers, check for warm pool mapping (reverse direction)
        if not delivered and not message.session_id.startswith("warm-"):
            logger.info(
                f"[ROUTER] No direct handlers for {key}, checking warm pool mappings"
            )
            # Check reverse mapping to find warm runner handlers
            # SIMPLIFIED: Use registry's in-memory reverse mappings
            warm_sessions = registry._reverse_mappings.get(message.session_id, set())

            # MULTI-SERVER: Would check Redis
            # reverse_key = f"session_mapping_reverse:{message.session_id}"
            # redis = await _get_redis()
            # warm_sessions = await redis.smembers(reverse_key)

            logger.info(f"[ROUTER] Found warm sessions: {list(warm_sessions)}")

            for warm_id in warm_sessions:
                if warm_id and warm_id.startswith("warm-"):
                    warm_key = f"{warm_id}:{conn_type_str}"
                    warm_handlers = self._local_handlers.get(warm_key, [])
                    if warm_handlers:
                        logger.info(
                            f"[ROUTER] Using warm pool handlers: {message.session_id} -> {warm_key} ({len(warm_handlers)} handlers)"
                        )
                        for handler in warm_handlers:
                            try:
                                await handler(message.payload)
                                delivered = True
                            except Exception as e:
                                logger.error(f"Error in warm pool handler: {e}")
                        break
                    else:
                        logger.info(
                            f"[ROUTER] No handlers found for warm key {warm_key}"
                        )

        if not delivered:
            logger.warning(f"[ROUTER] No local handlers found for {key}")
            self._delivery_tracking[message.id] = DeliveryStatus.FAILED
        else:
            self._delivery_tracking[message.id] = DeliveryStatus.DELIVERED

    async def _route_message(self, message: Message) -> None:
        """Route a message to the appropriate process."""
        logger.info(
            f"DEBUG_RUNNER: [ROUTER_MESSAGE_ROUTING] message_id={message.id} session_id={message.session_id} type={message.connection_type} payload_type={message.payload.get('type', 'unknown')}"
        )
        # Add debug logging
        # Handle both enum and string for connection_type
        (
            message.connection_type.value
            if isinstance(message.connection_type, ConnectionType)
            else message.connection_type
        )

        # logger.info(
        #     "[ROUTER] Routing message",
        #     message_id=message.id,
        #     session_id=message.session_id,
        #     connection_type=conn_type_value,
        #     from_process=self.process_id,
        # )

        # Get connection info
        conn_info = await registry.get_connection_info(
            message.session_id, message.connection_type
        )

        if not conn_info:
            logger.warning(  # Change to warning for visibility
                f"[ROUTER] No connection found for {message.session_id}:{message.connection_type}"
            )
            self._delivery_tracking[message.id] = DeliveryStatus.FAILED
            return

        # logger.info(
        #     "[ROUTER] Found connection",
        #     target_process=conn_info.process_id,
        #     connection_state=conn_info.state,
        # )

        # Check circuit breaker
        breaker_key = conn_info.process_id
        breaker = self._circuit_breakers.setdefault(breaker_key, CircuitBreaker())

        if not breaker.can_proceed():
            logger.warning(f"Circuit breaker open for process {conn_info.process_id}")
            await registry.queue_message(
                message.session_id, message.connection_type, message.payload
            )
            self._delivery_tracking[message.id] = DeliveryStatus.RETRY
            return

        try:
            # Send to target process via direct channel
            target_channel = f"{DIRECT_MESSAGE_CHANNEL_PREFIX}{conn_info.process_id}"

            # logger.info(
            #     "[ROUTER] Publishing to channel",
            #     channel=target_channel,
            #     message_id=message.id,
            # )

            message_data: RouterDirectMessage = {
                "id": message.id,
                "session_id": message.session_id,
                "connection_type": (
                    message.connection_type.value
                    if isinstance(message.connection_type, ConnectionType)
                    else message.connection_type
                ),
                "payload": message.payload,
                "priority": message.priority.value,
                "created_at": message.created_at.isoformat(),
                "retry_count": message.retry_count,
                "metadata": message.metadata,
            }

            redis = await _get_redis()
            await redis.publish(target_channel, json.dumps(message_data))
            breaker.record_success()
            self._delivery_tracking[message.id] = DeliveryStatus.DELIVERED

        except Exception as e:
            logger.error(f"Error routing message: {e}")
            breaker.record_failure()

            # Retry or queue
            if message.retry_count < message.max_retries:
                message.retry_count += 1
                if self._started and self._pending_messages is not None:
                    await self._pending_messages.put(message)
                self._delivery_tracking[message.id] = DeliveryStatus.RETRY
            else:
                # Max retries reached, queue for later delivery
                await registry.queue_message(
                    message.session_id, message.connection_type, message.payload
                )
                self._delivery_tracking[message.id] = DeliveryStatus.FAILED

    async def _process_messages(self) -> None:
        """Process pending messages."""
        if not self._pending_messages:
            logger.error("[ROUTER] _process_messages called but queue not initialized")
            return

        while True:
            try:
                # Get message with priority
                message = await self._pending_messages.get()

                # Route based on priority
                if message.priority == MessagePriority.HIGH:
                    await self._route_message(message)
                else:
                    # Add small delay for lower priority
                    await asyncio.sleep(0.1)
                    await self._route_message(message)

            except asyncio.CancelledError:
                break
            except Exception as e:
                import traceback

                logger.error(f"Error processing messages: {e}")
                traceback.print_exc()

    async def _unsubscribe_from_channel(self, channel: str) -> None:
        """Unsubscribe from a Redis channel and clean up resources."""
        if channel not in self._subscribed_channels:
            return

        logger.info(f"[ROUTER] Unsubscribing from channel: {channel}")

        try:
            await pubsub_manager.unsubscribe(channel, self._handle_channel_message)
            self._subscribed_channels.discard(channel)
        except Exception as e:
            logger.error(f"Error unsubscribing from {channel}: {e}")

    async def _periodic_cleanup(self) -> None:
        """Periodically clean up stale subscriptions and handlers."""
        while self._started:
            try:
                await asyncio.sleep(300)  # Run every 5 minutes

                # Clean up warm pool subscriptions that have no handlers
                channels_to_clean = []
                for channel in list(self._subscribed_channels):
                    if channel.startswith(f"{ROUTER_CHANNEL_PREFIX}warm-"):
                        # Extract session ID from channel
                        session_id = channel.replace(ROUTER_CHANNEL_PREFIX, "")

                        # Check if any handlers exist for this session
                        has_handlers = any(
                            key.startswith(f"{session_id}:")
                            for key in self._local_handlers
                        )

                        if not has_handlers:
                            channels_to_clean.append(channel)

                # Clean up identified channels
                for channel in channels_to_clean:
                    logger.info(f"[ROUTER] Cleaning up stale subscription: {channel}")
                    await self._unsubscribe_from_channel(channel)

                if channels_to_clean:
                    logger.info(
                        f"[ROUTER] Cleaned up {len(channels_to_clean)} stale subscriptions"
                    )

            except asyncio.CancelledError:
                break
            except Exception as e:
                logger.error(f"Error in periodic cleanup: {e}")

    async def _emergency_cleanup(self) -> None:
        """Emergency cleanup when hitting subscription limits."""
        logger.warning("[ROUTER] Performing emergency cleanup of subscriptions")

        # Target warm pool subscriptions first
        warm_channels = [
            ch
            for ch in self._subscribed_channels
            if ch.startswith(f"{ROUTER_CHANNEL_PREFIX}warm-")
        ]

        # Sort by age (assuming older warm sessions are less likely to be used)
        # For now, just take the first half
        channels_to_remove = warm_channels[: len(warm_channels) // 2]

        for channel in channels_to_remove:
            await self._unsubscribe_from_channel(channel)

        logger.info(
            f"[ROUTER] Emergency cleanup removed {len(channels_to_remove)} subscriptions"
        )

    async def get_metrics(self) -> WebSocketMetrics:
        """Get router metrics."""
        total_connections = len(self._local_handlers)
        connections_by_type: Dict[str, int] = {}

        # Count connections by type
        for key in self._local_handlers:
            _, conn_type = key.rsplit(":", 1)
            connections_by_type[conn_type] = connections_by_type.get(conn_type, 0) + 1

        metrics: WebSocketMetrics = {
            "total_connections": total_connections,
            "connections_by_type": connections_by_type,
            "messages_sent": len(
                [
                    s
                    for s in self._delivery_tracking.values()
                    if s == DeliveryStatus.DELIVERED
                ]
            ),
            "messages_received": len(self._delivery_tracking),
            "errors": len(
                [
                    s
                    for s in self._delivery_tracking.values()
                    if s == DeliveryStatus.FAILED
                ]
            ),
            "latency_ms": 0.0,  # Would need to track timing for actual latency
        }

        return metrics


# Global router instance
router = WebSocketRouter()

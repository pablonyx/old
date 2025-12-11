"""WebSocket Registry for horizontal scaling.

This module provides a Redis-backed registry for WebSocket connections,
enabling horizontal scaling of WebSocket servers across multiple processes.

Key Features:
- Connection tracking across processes
- Health monitoring with automatic cleanup
- Message routing between processes
- Connection state recovery
- Metrics and monitoring support

SIMPLIFIED VERSION: Currently using in-memory storage for single-server deployments.
To enable multi-server support, uncomment the Redis-based implementation sections.
"""

import asyncio
import os
from datetime import datetime
from enum import Enum
from typing import Any, Dict, List, Optional, Set

import structlog
from pydantic import BaseModel

from backend.app.core.config import settings
from backend.app.features.worker.runner_logger import runner_logger
from backend.app.features.worker.types import ConnectionType
from backend.app.redis_client import get_redis
from backend.app.shared.ws_types import (
    ConnectionStatusInfo,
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

# Redis key prefixes
WS_REGISTRY_PREFIX = "ws:registry:"
WS_PROCESS_PREFIX = "ws:process:"
WS_HEALTH_PREFIX = "ws:health:"
WS_METRICS_PREFIX = "ws:metrics:"
WS_MESSAGE_QUEUE_PREFIX = "ws:queue:"

# Timeouts and intervals
CONNECTION_TTL = (
    900  # 15 minutes (increased from 5 minutes to prevent warm pool disconnections)
)
HEALTH_CHECK_INTERVAL = 30  # 30 seconds
MESSAGE_QUEUE_TTL = 60  # 1 minute
PROCESS_HEARTBEAT_TTL = 60  # 1 minute


class ConnectionState(str, Enum):
    """Connection states for monitoring."""

    CONNECTED = "connected"
    DISCONNECTED = "disconnected"
    UNHEALTHY = "unhealthy"


class ConnectionInfo(BaseModel):
    """Information about a WebSocket connection."""

    session_id: str
    connection_type: ConnectionType
    process_id: str
    connected_at: datetime
    last_heartbeat: datetime
    state: ConnectionState
    metadata: Dict[str, Any] = {}


class ProcessInfo(BaseModel):
    """Information about a process hosting WebSockets."""

    process_id: str
    hostname: str
    started_at: datetime
    last_heartbeat: datetime
    connection_count: int
    memory_usage: Optional[float] = None
    cpu_usage: Optional[float] = None


class WebSocketRegistry:
    """Registry for managing WebSocket connections across processes."""

    def __init__(self) -> None:
        """Initialize the registry."""
        self.process_id = f"{os.getpid()}@{os.uname().nodename}"
        self.process_start_time = datetime.utcnow()
        self._health_check_task: Optional[asyncio.Task[None]] = None
        self._local_connections: Set[str] = set()

        # Check if we're in multi-server mode (ECS)
        self.use_redis = settings.CONTAINER_MODE == "ecs"

        # SIMPLIFIED: In-memory storage for single-server deployments
        # These replace Redis-based storage
        self._connections: Dict[str, ConnectionInfo] = {}
        self._session_mappings: Dict[str, str] = {}  # warm_id -> real_session_id
        self._reverse_mappings: Dict[
            str, Set[str]
        ] = {}  # real_session_id -> {warm_ids}

        # ACTUAL WebSocket objects for real connection checking
        self._websockets: Dict[str, Any] = {}  # key -> actual WebSocket object

    async def start(self) -> None:
        """Start the registry background tasks."""
        logger.info(f"Starting WebSocket registry for process {self.process_id}")
        # SIMPLIFIED: Disabled health checks for single-server mode
        # self._health_check_task = asyncio.create_task(self._health_check_loop())
        # await self._register_process()

    async def stop(self) -> None:
        """Stop the registry and clean up."""
        logger.info(f"Stopping WebSocket registry for process {self.process_id}")

        # WARM POOL DEBUG LOGGING - Log state before clearing
        [key for key in self._connections.keys() if key.startswith("ws:registry:warm-")]
        # logger.info(
        #     f"[WS_REGISTRY_DEBUG] STOP_REGISTRY: process_id={self.process_id}, "
        #     f"total_connections_before_clear={len(self._connections)}, "
        #     f"warm_pool_connections={len(warm_connections)}, "
        #     f"warm_pool_keys={warm_connections[:10]}, "  # First 10 warm pool keys
        #     f"session_mappings={len(self._session_mappings)}, "
        #     f"reverse_mappings={len(self._reverse_mappings)}"
        # )

        # SIMPLIFIED: No health check task to cancel
        # if self._health_check_task:
        #     self._health_check_task.cancel()
        #     try:
        #         await self._health_check_task
        #     except asyncio.CancelledError:
        #         pass

        # SIMPLIFIED: Just clear in-memory state
        self._connections.clear()
        self._local_connections.clear()
        self._session_mappings.clear()
        self._reverse_mappings.clear()

        # MULTI-SERVER: Would clean up Redis state
        # await self._cleanup_process_connections()
        # await self._unregister_process()

    async def register_connection(
        self,
        session_id: str,
        connection_type: ConnectionType,
        metadata: Optional[Dict[str, Any]] = None,
    ) -> None:
        """Register a new WebSocket connection.

        Args:
            session_id: The session ID
            connection_type: Type of connection (control/steps)
            metadata: Optional metadata about the connection
        """
        logger.info(
            f"[WARM_POOL] CONNECTION.REGISTER | "
            f"session_id={session_id} | "
            f"type={connection_type.value} | "
            f"is_warm={session_id.startswith('warm-')} | "
            f"metadata={metadata}"
        )

        # Add DEBUG_RUNNER log for connection registration
        runner_logger.ws_connected(
            session_id, connection_type.value, f"{self.process_id}:{id(self)}"
        )

        key = self._connection_key(session_id, connection_type)
        self._local_connections.add(key)

        info = ConnectionInfo(
            session_id=session_id,
            connection_type=connection_type,
            process_id=self.process_id,
            connected_at=datetime.utcnow(),
            last_heartbeat=datetime.utcnow(),
            state=ConnectionState.CONNECTED,
            metadata=metadata or {},
        )

        if self.use_redis:
            # MULTI-SERVER: Store in Redis with TTL
            redis_client = await _get_redis()
            await redis_client.set(key, info.model_dump_json(), ex=CONNECTION_TTL)

            # Add to process connection set
            process_key = f"{WS_PROCESS_PREFIX}{self.process_id}:connections"
            await redis_client.sadd(process_key, key)
            await redis_client.expire(process_key, PROCESS_HEARTBEAT_TTL * 2)

            # Update metrics
            await self._increment_metric("connections_registered")
        else:
            # SIMPLIFIED: Store in memory for single-server
            self._connections[key] = info

        # WARM POOL DEBUG LOGGING
        is_warm_pool = session_id.startswith("warm-")
        logger.info(
            f"[WS_REGISTRY_DEBUG] REGISTER_CONNECTION: session_id={session_id}, "
            f"connection_type={connection_type.value}, key={key}, "
            f"is_warm_pool={is_warm_pool}, process_id={self.process_id}, "
            f"use_redis={self.use_redis}, CONNECTION_TTL={CONNECTION_TTL}s, "
            f"metadata={metadata}, total_connections={len(self._connections)}, "
            f"local_connections={len(self._local_connections)}"
        )

        # logger.info(
        #     f"Registered {connection_type} connection for session {session_id} on process {self.process_id}"
        # )

    async def unregister_connection(
        self, session_id: str, connection_type: ConnectionType
    ) -> None:
        """Unregister a WebSocket connection.

        Args:
            session_id: The session ID
            connection_type: Type of connection
        """
        logger.info(
            f"[WARM_POOL] CONNECTION.UNREGISTER | "
            f"session_id={session_id} | "
            f"type={connection_type.value} | "
            f"is_warm={session_id.startswith('warm-')}"
        )

        # Add DEBUG_RUNNER log for connection disconnection
        runner_logger.ws_disconnected(
            session_id, connection_type.value, "unregister_called"
        )

        key = self._connection_key(session_id, connection_type)

        # WARM POOL DEBUG LOGGING - Log BEFORE removing
        is_warm_pool = session_id.startswith("warm-")
        was_in_local = key in self._local_connections
        was_in_connections = key in self._connections

        logger.info(
            f"[WS_REGISTRY_DEBUG] UNREGISTER_CONNECTION_START: session_id={session_id}, "
            f"connection_type={connection_type.value}, key={key}, "
            f"is_warm_pool={is_warm_pool}, was_in_local_connections={was_in_local}, "
            f"was_in_connections={was_in_connections}, "
            f"use_redis={self.use_redis}, "
            f"total_connections_before={len(self._connections)}, "
            f"local_connections_before={len(self._local_connections)}"
        )

        self._local_connections.discard(key)

        if self.use_redis:
            # MULTI-SERVER: Remove from Redis
            redis_client = await _get_redis()
            await redis_client.delete(key)

            # Remove from process connection set
            process_key = f"{WS_PROCESS_PREFIX}{self.process_id}:connections"
            await redis_client.srem(process_key, key)

            # Clear any queued messages
            queue_key = f"{WS_MESSAGE_QUEUE_PREFIX}{session_id}:{connection_type}"
            await redis_client.delete(queue_key)

            # Update metrics
            await self._increment_metric("connections_unregistered")
        else:
            # SIMPLIFIED: Remove from memory for single-server
            self._connections.pop(key, None)

        # logger.info(
        #     f"[WS_REGISTRY_DEBUG] UNREGISTER_CONNECTION_COMPLETE: session_id={session_id}, "
        #     f"connection_type={connection_type.value}, "
        #     f"total_connections_after={len(self._connections)}, "
        #     f"local_connections_after={len(self._local_connections)}"
        # )

        # logger.info(
        #     f"Unregistered {connection_type} connection for session {session_id}"
        # )

    async def get_connection_info(
        self, session_id: str, connection_type: ConnectionType
    ) -> Optional[ConnectionInfo]:
        """Get information about a connection.

        Args:
            session_id: The session ID
            connection_type: Type of connection

        Returns:
            Connection info if found, None otherwise
        """
        key = self._connection_key(session_id, connection_type)

        if self.use_redis:
            # MULTI-SERVER: Get from Redis
            redis_client = await _get_redis()
            data = await redis_client.get(key)
            if not data:
                return None
            return ConnectionInfo.model_validate_json(data)
        else:
            # SIMPLIFIED: Get from memory for single-server
            info = self._connections.get(key)

            # WARM POOL DEBUG LOGGING for lookups
            is_warm_pool = session_id.startswith("warm-")
            if is_warm_pool or connection_type == ConnectionType.CONTROL:
                # If not found, log what keys exist for this session
                if not info:
                    [k for k in self._connections.keys() if session_id in k]
                    # Add DEBUG_RUNNER log for connection not found
                    runner_logger.connection_not_found(
                        session_id, connection_type.value
                    )

            return info

    async def get_connection_status(
        self, session_id: str, connection_type: ConnectionType
    ) -> ConnectionStatusInfo:
        """Get connection status information.

        Args:
            session_id: The session ID
            connection_type: Type of connection

        Returns:
            Connection status info
        """
        info = await self.get_connection_info(session_id, connection_type)

        status: ConnectionStatusInfo = {
            "session_id": session_id,
            "connection_type": connection_type,
            "connected": info is not None and info.state == ConnectionState.CONNECTED,
            "last_heartbeat": info.last_heartbeat if info else None,
            "process_id": info.process_id if info else None,
        }

        return status

    async def get_session_connections(self, session_id: str) -> List[ConnectionInfo]:
        """Get all connections for a session.

        Args:
            session_id: The session ID

        Returns:
            List of connection info
        """
        connections = []
        for conn_type in ConnectionType:
            info = await self.get_connection_info(session_id, conn_type)
            if info:
                connections.append(info)
        return connections

    async def get_process_connections(
        self, process_id: Optional[str] = None
    ) -> List[str]:
        """Get all connection keys for a process.

        Args:
            process_id: Process ID (defaults to current process)

        Returns:
            List of connection keys
        """
        # SIMPLIFIED: Return local connections (single process)
        return list(self._local_connections)

        # MULTI-SERVER: Would get from Redis
        # pid = process_id or self.process_id
        # process_key = f"{WS_PROCESS_PREFIX}{pid}:connections"
        # redis_client = await _get_redis()
        # connections = await redis_client.smembers(process_key)
        # return [c for c in connections if c]

    async def is_connection_local(
        self, session_id: str, connection_type: ConnectionType
    ) -> bool:
        """Check if a connection is on this process.

        Args:
            session_id: The session ID
            connection_type: Type of connection

        Returns:
            True if connection is local
        """
        info = await self.get_connection_info(session_id, connection_type)
        if info is not None and info.process_id == self.process_id:
            return True

        # WARM POOL FIX: Also check if this is a mapped session
        # Check reverse mapping to see if a warm runner handles this session

        # SIMPLIFIED: Use in-memory reverse mappings
        warm_sessions = self._reverse_mappings.get(session_id, set())

        # MULTI-SERVER: Would check Redis
        # reverse_key = f"session_mapping_reverse:{session_id}"
        # redis_client = await _get_redis()
        # warm_sessions = await redis_client.smembers(reverse_key)

        for warm_id in warm_sessions:
            if warm_id and warm_id.startswith("warm-"):
                warm_info = await self.get_connection_info(warm_id, connection_type)
                if warm_info is not None and warm_info.process_id == self.process_id:
                    return True

        return False

    async def has_connection(
        self, session_id: str, connection_type: ConnectionType
    ) -> bool:
        """Check if a connection exists for a session, including warm pool mappings.

        This is similar to is_connection_local but doesn't check process_id.
        Used by cleanup to determine if a runner has any active connection.

        Args:
            session_id: The session ID to check
            connection_type: Type of connection

        Returns:
            True if connection exists (direct or via warm pool mapping)
        """
        # Check direct connection
        info = await self.get_connection_info(session_id, connection_type)
        if info is not None:
            return True

        # Check warm pool reverse mappings
        warm_sessions = self._reverse_mappings.get(session_id, set())

        for warm_id in warm_sessions:
            if warm_id and warm_id.startswith("warm-"):
                warm_info = await self.get_connection_info(warm_id, connection_type)
                if warm_info is not None:
                    return True

        return False

    async def heartbeat_connection(
        self, session_id: str, connection_type: ConnectionType
    ) -> None:
        """Update connection heartbeat.

        Args:
            session_id: The session ID
            connection_type: Type of connection
        """
        info = await self.get_connection_info(session_id, connection_type)
        if info and info.process_id == self.process_id:
            info.last_heartbeat = datetime.utcnow()
            info.state = ConnectionState.CONNECTED

            # SIMPLIFIED: Update in memory
            key = self._connection_key(session_id, connection_type)
            self._connections[key] = info

            # MULTI-SERVER: Update in Redis to refresh TTL
            if self.use_redis:
                redis_client = await _get_redis()
                await redis_client.set(key, info.model_dump_json(), ex=CONNECTION_TTL)

    async def get_healthy_processes(self) -> List[ProcessInfo]:
        """Get list of healthy processes.

        Returns:
            List of healthy process info
        """
        # SIMPLIFIED: Return only current process for single-server
        return [
            ProcessInfo(
                process_id=self.process_id,
                hostname=os.uname().nodename,
                started_at=self.process_start_time,
                last_heartbeat=datetime.utcnow(),
                connection_count=len(self._local_connections),
            )
        ]

        # MULTI-SERVER: Would scan Redis for all processes
        # pattern = f"{WS_PROCESS_PREFIX}*:info"
        # redis_client = await _get_redis()
        # process_keys = await redis_client.keys(pattern)
        # processes = []
        #
        # for key in process_keys:
        #     data = await redis_client.get(key)
        #     if data:
        #         try:
        #             info = ProcessInfo.model_validate_json(data)
        #             # Check if process is healthy (heartbeat within last minute)
        #             if (
        #                 datetime.utcnow() - info.last_heartbeat
        #             ).total_seconds() < PROCESS_HEARTBEAT_TTL:
        #                 processes.append(info)
        #         except Exception as e:
        #             logger.error(f"Error parsing process info: {e}")
        #
        # return processes

    async def queue_message(
        self,
        session_id: str,
        connection_type: ConnectionType,
        message: Dict[str, Any],
    ) -> None:
        """Queue a message for a connection.

        Used when the connection is on another process.

        Args:
            session_id: The session ID
            connection_type: Type of connection
            message: Message to queue
        """
        # SIMPLIFIED: No-op for single server (all connections are local)
        logger.debug(f"Message queuing disabled in single-server mode for {session_id}")

        # MULTI-SERVER: Would queue in Redis
        # queue_key = f"{WS_MESSAGE_QUEUE_PREFIX}{session_id}:{connection_type}"
        # redis_client = await _get_redis()
        # await redis_client.rpush(queue_key, json.dumps(message))
        # await redis_client.expire(queue_key, MESSAGE_QUEUE_TTL)
        # await self._increment_metric("messages_queued")

    async def get_queued_messages(
        self, session_id: str, connection_type: ConnectionType
    ) -> List[Dict[str, Any]]:
        """Get and clear queued messages for a connection.

        Args:
            session_id: The session ID
            connection_type: Type of connection

        Returns:
            List of queued messages
        """
        # SIMPLIFIED: No queuing in single-server mode
        return []

        # MULTI-SERVER: Would get from Redis queue
        # queue_key = f"{WS_MESSAGE_QUEUE_PREFIX}{session_id}:{connection_type}"
        # messages = []
        #
        # # Get all messages atomically
        # redis_client = await _get_redis()
        # while True:
        #     msg = await redis_client.lpop(queue_key)
        #     if not msg:
        #         break
        #     try:
        #         messages.append(json.loads(msg))
        #     except json.JSONDecodeError:
        #         logger.error(f"Invalid message in queue: {msg}")
        #
        # if messages:
        #     await self._increment_metric("messages_dequeued", len(messages))
        #
        # return messages

    async def get_metrics(self) -> WebSocketMetrics:
        """Get registry metrics.

        Returns:
            WebSocket metrics
        """
        # SIMPLIFIED: Basic in-memory metrics
        connections_by_type = {}
        for conn_type in ConnectionType:
            count = sum(
                1
                for info in self._connections.values()
                if info.connection_type == conn_type
            )
            connections_by_type[conn_type.value] = count

        metrics: WebSocketMetrics = {
            "total_connections": len(self._connections),
            "connections_by_type": connections_by_type,
            "messages_sent": 0,  # Not tracked in simplified mode
            "messages_received": 0,
            "errors": 0,
            "latency_ms": 0.0,
        }

        return metrics

        # MULTI-SERVER: Would aggregate from Redis
        # redis_client = await _get_redis()
        #
        # # Get connection counts by type
        # connections_by_type = {}
        # for conn_type in ConnectionType:
        #     pattern = f"{WS_REGISTRY_PREFIX}*:{conn_type}"
        #     keys = await redis_client.keys(pattern)
        #     connections_by_type[conn_type.value] = len(keys)
        #
        # # Get healthy processes
        # processes = await self.get_healthy_processes()
        # total_connections = sum(p.connection_count for p in processes)
        #
        # # Get message metrics
        # messages_sent = await redis_client.get(f"{WS_METRICS_PREFIX}messages_sent") or 0
        # messages_received = (
        #     await redis_client.get(f"{WS_METRICS_PREFIX}messages_received") or 0
        # )
        # errors = await redis_client.get(f"{WS_METRICS_PREFIX}errors") or 0
        #
        # metrics: WebSocketMetrics = {
        #     "total_connections": total_connections,
        #     "connections_by_type": connections_by_type,
        #     "messages_sent": int(messages_sent),
        #     "messages_received": int(messages_received),
        #     "errors": int(errors),
        #     "latency_ms": 0.0,  # Would need timing implementation
        # }
        #
        # return metrics

    # Warm pool session mapping methods (used by router)
    async def register_session_mapping(
        self, old_session_id: str, new_session_id: str
    ) -> None:
        """Register a session mapping for warm pool transitions.

        Args:
            old_session_id: The original session ID (e.g., warm-xxx)
            new_session_id: The new session ID to map to
        """
        if self.use_redis:
            # MULTI-SERVER: Store in Redis
            mapping_key = f"session_mapping:{old_session_id}"
            redis = await _get_redis()
            await redis.setex(mapping_key, 600, new_session_id)

            # Store reverse mapping for cleanup
            reverse_key = f"session_mapping_reverse:{new_session_id}"
            await redis.sadd(reverse_key, old_session_id)
            await redis.expire(reverse_key, 600)
        else:
            # SIMPLIFIED: Store in memory for single-server
            self._session_mappings[old_session_id] = new_session_id

            # Update reverse mapping
            if new_session_id not in self._reverse_mappings:
                self._reverse_mappings[new_session_id] = set()
            self._reverse_mappings[new_session_id].add(old_session_id)

        # WARM POOL DEBUG LOGGING
        old_session_id.startswith("warm-")
        # logger.info(
        #     f"[WS_REGISTRY_DEBUG] REGISTER_SESSION_MAPPING: old_session_id={old_session_id}, "
        #     f"new_session_id={new_session_id}, is_warm_pool={is_warm_pool}, "
        #     f"total_session_mappings={len(self._session_mappings)}, "
        #     f"total_reverse_mappings={len(self._reverse_mappings)}, "
        #     f"reverse_mapping_size={len(self._reverse_mappings.get(new_session_id, set()))}"
        # )

        # logger.info(f"Registered session mapping: {old_session_id} -> {new_session_id}")

        # ──────────────────────────────────────────────────────────
        # Update existing handlers to be accessible under both IDs
        # ──────────────────────────────────────────────────────────
        from .ws_router import (
            ROUTER_CHANNEL_PREFIX,  # Import the constant
            router,  # local import to avoid cycle
        )

        # Copy handlers from old session to new session
        for conn_type in ConnectionType:
            old_key = f"{old_session_id}:{conn_type.value}"
            new_key = f"{new_session_id}:{conn_type.value}"

            if old_key in router._local_handlers:
                if new_key not in router._local_handlers:
                    router._local_handlers[new_key] = []

                # Copy all handlers from old to new
                handler_count = 0
                for handler in router._local_handlers[old_key]:
                    if handler not in router._local_handlers[new_key]:
                        router._local_handlers[new_key].append(handler)
                        handler_count += 1

                if handler_count > 0:
                    logger.info(
                        f"[WS_REGISTRY] Copied {handler_count} handlers from {old_key} to {new_key}"
                    )

                # Subscribe to the new channel
                new_channel = f"{ROUTER_CHANNEL_PREFIX}{new_session_id}"
                await router._subscribe_to_channel(new_channel)
                logger.info(f"[WS_REGISTRY] Subscribed to channel {new_channel}")
            else:
                logger.info(f"[WS_REGISTRY] No handlers found for {old_key} to copy")

        # MULTI-SERVER: Would also store in Redis
        # mapping_key = f"session_mapping:{old_session_id}"
        # redis = await _get_redis()
        # await redis.setex(mapping_key, 600, new_session_id)
        #
        # # Store reverse mapping for cleanup
        # reverse_key = f"session_mapping_reverse:{new_session_id}"
        # await redis.sadd(reverse_key, old_session_id)
        # await redis.expire(reverse_key, 600)

    async def unregister_session_mapping(self, old_session_id: str) -> None:
        """Remove a session mapping.

        Args:
            old_session_id: The original session ID to unmap
        """
        if self.use_redis:
            # MULTI-SERVER: Remove from Redis
            redis = await _get_redis()

            # Get the mapped ID first
            mapping_key = f"session_mapping:{old_session_id}"
            new_session_id = await redis.get(mapping_key)

            # Delete the mapping
            await redis.delete(mapping_key)

            # Remove from reverse mapping if we found the mapped ID
            if new_session_id:
                await redis.srem(
                    f"session_mapping_reverse:{new_session_id}", old_session_id
                )
        else:
            # SIMPLIFIED: Remove from memory for single-server
            if old_session_id in self._session_mappings:
                new_session_id = self._session_mappings[old_session_id]
                del self._session_mappings[old_session_id]

                # Remove from reverse mapping
                if new_session_id in self._reverse_mappings:
                    self._reverse_mappings[new_session_id].discard(old_session_id)
                    if not self._reverse_mappings[new_session_id]:
                        del self._reverse_mappings[new_session_id]

        logger.info(f"Unregistered session mapping: {old_session_id}")

    async def get_session_mapping(self, session_id: str) -> Optional[str]:
        """Get the mapped session ID if one exists.

        Args:
            session_id: The session ID to look up

        Returns:
            The mapped session ID if found, None otherwise
        """
        if self.use_redis:
            # MULTI-SERVER: Check Redis
            mapping_key = f"session_mapping:{session_id}"
            redis = await _get_redis()
            mapped_id = await redis.get(mapping_key)
            return mapped_id.decode() if isinstance(mapped_id, bytes) else mapped_id
        else:
            # SIMPLIFIED: Get from memory for single-server
            return self._session_mappings.get(session_id)

    def get_aliases(self, session_id: str) -> Set[str]:
        """Get all session IDs that are aliases of the given session ID.

        This includes both forward mappings (warm -> real) and reverse mappings (real -> warm).

        Args:
            session_id: The session ID to find aliases for

        Returns:
            Set of aliased session IDs (does not include the input session_id)
        """
        aliases = set()

        # Check if this is a warm session that maps to a real session
        if session_id in self._session_mappings:
            real_id = self._session_mappings[session_id]
            aliases.add(real_id)

        # Check if this is a real session that has warm sessions mapped to it
        if session_id in self._reverse_mappings:
            aliases.update(self._reverse_mappings[session_id])

        # Also check if this session_id appears in any reverse mappings
        # (in case it's a warm session referenced by a real session)
        for real_id, warm_ids in self._reverse_mappings.items():
            if session_id in warm_ids and real_id != session_id:
                aliases.add(real_id)

        return aliases

    # Private methods

    def _connection_key(self, session_id: str, connection_type: ConnectionType) -> str:
        """Generate Redis key for a connection."""
        return f"{WS_REGISTRY_PREFIX}{session_id}:{connection_type}"

    async def _increment_metric(self, metric: str, count: int = 1) -> None:
        """Increment a metric counter."""
        if self.use_redis:
            key = f"{WS_METRICS_PREFIX}{metric}"
            redis_client = await _get_redis()
            await redis_client.incrby(key, count)
            await redis_client.expire(key, 3600)  # 1 hour TTL


# Global registry instance
registry = WebSocketRegistry()

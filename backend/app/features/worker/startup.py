"""Startup initialization for WebSocket registry and router.

This module handles the initialization and shutdown of the WebSocket
registry and router components for horizontal scaling.
"""

import asyncio
from contextlib import asynccontextmanager
from typing import Any, AsyncGenerator

import structlog

from backend.app.features.worker.service_handlers import (
    handle_control_websocket,
    handle_steps_websocket,
)
from backend.app.features.worker.ws_registry import registry
from backend.app.features.worker.ws_router import router

logger = structlog.get_logger(__name__)


@asynccontextmanager
async def worker_lifespan(app: Any) -> AsyncGenerator[None, None]:
    """
    Lifespan context manager for worker components.

    This should be included in the FastAPI app lifespan.
    """
    logger.info("Starting worker components...")

    # Start registry
    await registry.start()
    logger.info("WebSocket registry started")

    # Start router
    await router.start()
    logger.info("WebSocket router started")

    # Start periodic health check
    health_check_task = asyncio.create_task(periodic_health_check())

    try:
        yield
    finally:
        logger.info("Shutting down worker components...")

        # Cancel health check
        health_check_task.cancel()
        try:
            await health_check_task
        except asyncio.CancelledError:
            pass

        # Stop router
        await router.stop()
        logger.info("WebSocket router stopped")

        # Stop registry
        await registry.stop()
        logger.info("WebSocket registry stopped")


async def periodic_health_check() -> None:
    """
    Periodic health check for worker components.
    """
    while True:
        try:
            await asyncio.sleep(60)  # Check every minute

            # Get metrics
            registry_metrics = await registry.get_metrics()
            router_metrics = await router.get_metrics()

            # WARM POOL DEBUG LOGGING - Check warm pool connections
            warm_pool_connections = []
            for _key, info in registry._connections.items():
                if info.session_id.startswith("warm-"):
                    warm_pool_connections.append(
                        {
                            "session_id": info.session_id,
                            "connection_type": info.connection_type.value,
                            "state": info.state.value,
                            "connected_at": info.connected_at.isoformat(),
                            "last_heartbeat": info.last_heartbeat.isoformat(),
                        }
                    )

            warm_pool_handlers = []
            for key in router._local_handlers.keys():
                if key.startswith("warm-"):
                    session_id, conn_type = key.split(":", 1)
                    warm_pool_handlers.append(
                        {
                            "key": key,
                            "session_id": session_id,
                            "connection_type": conn_type,
                            "handler_count": len(router._local_handlers[key]),
                        }
                    )

            logger.info(
                f"[WARM_POOL_DEBUG] PERIODIC_HEALTH_CHECK: "
                f"warm_pool_connections={len(warm_pool_connections)}, "
                f"warm_pool_handlers={len(warm_pool_handlers)}, "
                f"connections_detail={warm_pool_connections[:5]}, "  # First 5
                f"handlers_detail={warm_pool_handlers[:5]}"  # First 5
            )

            logger.info(
                "Worker health check",
                registry_metrics=registry_metrics,
                router_metrics=router_metrics,
            )

        except asyncio.CancelledError:
            break
        except Exception as e:
            logger.error(f"Error in health check: {e}")


# Re-export the WebSocket handlers

__all__ = [
    "worker_lifespan",
    "handle_control_websocket",
    "handle_steps_websocket",
]

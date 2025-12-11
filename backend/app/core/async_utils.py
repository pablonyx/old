"""Async utilities for handling event loops in threaded contexts."""
import asyncio
from typing import Any, Coroutine, Optional, TypeVar

T = TypeVar("T")


def get_or_create_event_loop() -> asyncio.AbstractEventLoop:
    """
    Get the current event loop or create a new one if none exists.

    This is useful in threaded contexts (like Celery workers) where
    there might not be an event loop in the current thread.

    Returns:
        The event loop for the current thread
    """
    try:
        loop = asyncio.get_event_loop()
        if loop.is_closed():
            raise RuntimeError("Event loop is closed")
        return loop
    except RuntimeError:
        # No event loop in thread, create a new one
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        return loop


def run_async_in_sync(coro: Coroutine[Any, Any, T]) -> T:
    """
    Run an async coroutine in a sync context safely.

    This handles the event loop creation and cleanup properly.

    Args:
        coro: The coroutine to run

    Returns:
        The result of the coroutine
    """
    try:
        # Try to get the current event loop
        loop = asyncio.get_event_loop()
        if loop.is_running():
            # If there's already a running loop, we can't use run_until_complete
            # This happens in some Celery worker contexts
            # Create a new event loop in a thread
            import threading

            result: Optional[T] = None
            exception: Optional[Exception] = None

            def run_in_thread() -> None:
                nonlocal result, exception
                try:
                    # Create a new event loop for this thread
                    new_loop = asyncio.new_event_loop()
                    asyncio.set_event_loop(new_loop)
                    try:
                        result = new_loop.run_until_complete(coro)
                    finally:
                        new_loop.close()
                except Exception as e:
                    exception = e

            thread = threading.Thread(target=run_in_thread)
            thread.start()
            thread.join()

            if exception:
                raise exception
            assert result is not None  # result will be set if no exception occurred
            return result
        else:
            # No running loop, we can use it directly
            return loop.run_until_complete(coro)
    except RuntimeError:
        # No event loop exists, create a new one
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        try:
            return loop.run_until_complete(coro)
        finally:
            # Don't close the loop if it might be used by Celery
            pass

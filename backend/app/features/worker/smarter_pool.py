"""
Smarter warm pool management that maintains exact idle count.
"""
import uuid


async def smart_ensure_idle(target: int = 3) -> None:
    """
    Smarter logic that considers in-use runners when deciding to create new ones.

    The goal is to maintain 'target' idle runners at all times, but not create
    unnecessary runners that will just be cleaned up later.
    """
    from .service import _start_warm_runner, pool_status

    status = await pool_status()
    status["idle"]
    status["in_use"]
    current_total = status["total"]

    # Calculate what the idle count will be when all in-use runners return
    future_idle = current_total  # All runners will eventually be idle

    # Only create new runners if we won't have enough when they all return
    if future_idle < target:
        needed = target - future_idle

        for _i in range(needed):
            session_id = f"warm-{uuid.uuid4()}"
            try:
                await _start_warm_runner(session_id)
            except Exception:
                pass
    else:
        pass


async def cleanup_excess_idle(target: int = 3) -> int:
    """
    Remove excess idle runners beyond the target.
    Should be called periodically or after sessions return to pool.
    """

    from backend.app.features.worker import pool_service

    from .service import pool_status, stop_runner

    status = await pool_status()
    if status["idle"] <= target:
        return 0

    excess = status["idle"] - target

    removed = 0

    for _ in range(excess):
        task = await pool_service.lease()
        if task:
            try:
                await stop_runner(task)
                removed += 1
            except Exception:
                # Don't need to put it back since it would be stopped anyway
                pass

    return removed

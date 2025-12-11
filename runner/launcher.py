import asyncio
import json
import os
from contextlib import asynccontextmanager
from typing import Any, AsyncIterator, Dict, List, Optional

import docker

RUNNER_IMAGE = os.getenv("RUNNER_IMAGE", "runner:latest")


@asynccontextmanager
async def launch(
    run_id: str,
    cmds: List[Dict[str, Any]],
    env: Optional[Dict[str, str]] = None,
    files_dir: Optional[str] = None,
    base_url: Optional[str] = None,
) -> AsyncIterator[AsyncIterator[Dict[str, Any]]]:
    """Launch the Node runner container, feed commands, yield NDJSON events.

    This is a *minimal* implementation good enough for `run_executor`.
    It assumes the container prints NDJSON lines to stdout.
    """
    import logging

    logger = logging.getLogger("runner_launcher")

    client = docker.from_env()
    # Use the run_id as session_id so artifacts are uploaded to the correct S3 path
    session_id = run_id

    environment = {
        "SESSION_ID": session_id,
        "HEADLESS_MODE": "true",
        "BASE_URL": base_url,
        **(env or {}),
    }

    # Ensure START_URL is set for initial navigation
    if base_url and "START_URL" not in environment:
        environment["START_URL"] = base_url

    logger.info("Run %s: launching container with image %s", run_id, RUNNER_IMAGE)
    logger.info(
        "Run %s: environment vars: %s",
        run_id,
        {k: v for k, v in environment.items() if "SECRET" not in k.upper()},
    )
    logger.info("Run %s: files_dir: %s", run_id, files_dir)

    # Add volume mount for test files if provided
    volumes = {}
    if files_dir:
        volumes[files_dir] = {"bind": "/test-files", "mode": "ro"}
        logger.info("Run %s: mounting %s to /test-files", run_id, files_dir)

    try:
        container = client.containers.run(
            RUNNER_IMAGE,
            detach=True,
            stdin_open=True,
            tty=False,
            environment=environment,
            volumes=volumes,
        )
        logger.info("Run %s: container %s started", run_id, container.id[:12])
    except Exception as e:
        logger.error("Run %s: failed to start container: %s", run_id, e)
        raise

    try:
        # Check container status immediately
        container.reload()
        logger.info("Run %s: container status: %s", run_id, container.status)

        # Get container logs to see if there are any startup errors
        startup_logs = container.logs(stdout=True, stderr=True, timestamps=True).decode(
            "utf-8", errors="ignore"
        )
        if startup_logs:
            logger.info("Run %s: container startup logs:\n%s", run_id, startup_logs)

        # Open attach sockets
        logger.info("Run %s: attaching to container streams", run_id)
        sock = container.attach_socket(params={"stdin": 1, "stream": 1})
        stream = container.attach(
            stream=True, stdout=True, stderr=True, logs=True, demux=True
        )

        # Safe wrapper to prevent StopIteration from bubbling up to asyncio
        def _safe_next(stream_iter):
            """Safely get next item from stream, returning None on StopIteration."""
            try:
                return next(stream_iter)
            except StopIteration:
                logger.debug("Run %s: stream ended (StopIteration)", run_id)
                return None
            except Exception as e:
                logger.error("Run %s: error reading from stream: %s", run_id, e)
                return None

        # Wait until the runner prints its bootstrap line so we don't
        # lose commands sent before agent.js starts listening to stdin.
        # We consider the container "ready" once we see a JSON line that
        # contains an "event" key (url/log/etc) **or** a plain string that
        # includes "Browser ready".

        ready_future: asyncio.Future[None] = asyncio.get_event_loop().create_future()

        async def _pump_ready():
            buf = b""
            loop = asyncio.get_event_loop()
            ready_timeout = 30  # 30 second timeout for readiness
            start_time = asyncio.get_event_loop().time()

            logger.info("Run %s: waiting for container readiness signal", run_id)

            while not ready_future.done():
                current_time = loop.time()
                if current_time - start_time > ready_timeout:
                    logger.error(
                        "Run %s: timeout waiting for container readiness after %ds",
                        run_id,
                        ready_timeout,
                    )
                    # Check container status again
                    container.reload()
                    logger.error(
                        "Run %s: container status at timeout: %s",
                        run_id,
                        container.status,
                    )
                    # Get recent logs
                    recent_logs = container.logs(
                        tail=50, stdout=True, stderr=True, timestamps=True
                    ).decode("utf-8", errors="ignore")
                    logger.error(
                        "Run %s: recent container logs:\n%s", run_id, recent_logs
                    )
                    ready_future.set_result(None)
                    return

                raw = await loop.run_in_executor(None, _safe_next, stream)
                if raw is None:
                    # Stream ended before ready signal - container may have failed
                    logger.error("Run %s: stream ended before ready signal", run_id)
                    container.reload()
                    logger.error(
                        "Run %s: container status when stream ended: %s",
                        run_id,
                        container.status,
                    )
                    # Get final logs
                    final_logs = container.logs(
                        stdout=True, stderr=True, timestamps=True
                    ).decode("utf-8", errors="ignore")
                    logger.error(
                        "Run %s: final container logs:\n%s", run_id, final_logs
                    )
                    ready_future.set_result(None)
                    return

                chunk = raw[0] or raw[1] or b""
                if not chunk:
                    continue

                buf += chunk
                logger.debug(
                    "Run %s: received chunk: %s", run_id, chunk[:100]
                )  # Log first 100 bytes

                while b"\n" in buf:
                    line, buf = buf.split(b"\n", 1)
                    txt = line.decode(errors="ignore")
                    logger.debug(
                        "Run %s: checking line for readiness: %s", run_id, txt[:100]
                    )

                    if '"event"' in txt or "Browser ready" in txt:
                        logger.info(
                            "Run %s: container ready signal received: %s",
                            run_id,
                            txt[:100],
                        )
                        ready_future.set_result(None)
                        return

        # Launch waiter concurrently and feed commands after readiness
        logger.info("Run %s: starting readiness check", run_id)
        asyncio.get_event_loop().create_task(_pump_ready())
        await ready_future
        logger.info(
            "Run %s: container is ready, sending %d commands", run_id, len(cmds)
        )

        # Send commands to container
        for i, cmd in enumerate(cmds):
            try:
                cmd_json = json.dumps(cmd) + "\n"
                logger.debug(
                    "Run %s: sending command %d: %s", run_id, i, cmd_json[:100]
                )
                sock._sock.sendall(cmd_json.encode())  # type: ignore[attr-defined]
            except Exception as e:
                logger.error("Run %s: failed to send command %d: %s", run_id, i, e)

        logger.info("Run %s: all commands sent, starting event stream", run_id)

        async def _iter_stream() -> AsyncIterator[Dict[str, Any]]:
            buffer = b""
            loop = asyncio.get_event_loop()
            event_count = 0
            last_event_time = loop.time()

            logger.info("Run %s: starting event iteration", run_id)

            while True:
                current_time = loop.time()
                # If no events for 60 seconds, check container status
                if current_time - last_event_time > 60:
                    container.reload()
                    logger.warning(
                        "Run %s: no events for 60s, container status: %s",
                        run_id,
                        container.status,
                    )
                    if container.status in ["exited", "dead"]:
                        logger.error(
                            "Run %s: container has exited, breaking event loop", run_id
                        )
                        break
                    last_event_time = current_time

                raw = await loop.run_in_executor(None, _safe_next, stream)
                if raw is None:
                    # Stream ended normally
                    logger.info(
                        "Run %s: event stream ended after %d events",
                        run_id,
                        event_count,
                    )
                    container.reload()
                    logger.info(
                        "Run %s: final container status: %s", run_id, container.status
                    )
                    break

                chunk = raw[0] or raw[1] or b""
                if not chunk:
                    continue

                buffer += chunk
                while b"\n" in buffer:
                    line, buffer = buffer.split(b"\n", 1)
                    logger.debug("RAW STDOUT LINE: %s", line[:200])
                    try:
                        event = json.loads(line.decode())
                        event_count += 1
                        last_event_time = current_time
                        logger.debug(
                            "Run %s: yielding event %d: %s",
                            run_id,
                            event_count,
                            str(event)[:100],
                        )
                        yield event
                    except json.JSONDecodeError:
                        # logger.warning(
                        #     "Run %s: failed to parse JSON line: %s (error: %s)",
                        #     run_id,
                        #     line[:100],
                        #     e,
                        # )
                        continue
                    except Exception as e:
                        logger.error(
                            "Run %s: unexpected error processing line: %s", run_id, e
                        )
                        continue

        yield _iter_stream()

    except Exception as e:
        logger.error("Run %s: error in launcher: %s", run_id, e)
        raise
    finally:
        # best-effort cleanup
        logger.info("Run %s: cleaning up container %s", run_id, container.id[:12])
        try:
            container.reload()
            if container.status == "running":
                logger.info("Run %s: stopping running container", run_id)
                container.stop(timeout=5)
        except Exception as e:
            logger.warning("Run %s: error stopping container: %s", run_id, e)
        try:
            container.remove(force=True)
            logger.info("Run %s: container removed", run_id)
        except Exception as e:
            logger.warning("Run %s: error removing container: %s", run_id, e)

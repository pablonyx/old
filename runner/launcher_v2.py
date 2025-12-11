import asyncio
import json
import os
from contextlib import asynccontextmanager
from typing import Any, AsyncIterator, Dict, List, Optional

import docker

# Support both v1 and v2 runner images
RUNNER_IMAGE = os.getenv("RUNNER_IMAGE", "runner:latest")
RUNNER_VERSION = os.getenv("RUNNER_VERSION", "v1")  # "v1" or "v2"


@asynccontextmanager
async def launch(
    run_id: str,
    cmds: List[Dict[str, Any]],
    env: Optional[Dict[str, str]] = None,
    files_dir: Optional[str] = None,
    base_url: Optional[str] = None,
) -> AsyncIterator[AsyncIterator[Dict[str, Any]]]:
    """Launch the runner container (v1 or v2), feed commands, yield events.

    For v2: Connects via WebSocket and uses the new protocol.
    For v1: Uses stdin/stdout NDJSON as before.
    """
    import logging

    logger = logging.getLogger("runner_launcher")
    logger.info(
        f"=== LAUNCHER CALLED === run_id={run_id}, cmds={len(cmds)}, env_keys={list(env.keys()) if env else []}"
    )

    client = docker.from_env()
    session_id = run_id

    # Assemble env (merge user-supplied AFTER our defaults)
    environment = {
        "SESSION_ID": session_id,
        "HEADLESS_MODE": "true",
        "BASE_URL": base_url or "",
        "RUN_ID": run_id,
        "AWS_ACCESS_KEY_ID": os.getenv("AWS_ACCESS_KEY_ID"),
        "AWS_SECRET_ACCESS_KEY": os.getenv("AWS_SECRET_ACCESS_KEY"),
        "AWS_REGION": "us-west-1",
        "S3_BUCKET": "keystone-runs-dev-west1",
        # os.getenv("S3_BUCKET"),
        **(env or {}),  # <- user-supplied comes first
    }

    # ALWAYS override after that merge so nothing can clobber it
    environment[
        "CONTROL_WS"
    ] = f"ws://host.docker.internal:8000/api/v1/ws/control/{session_id}"
    environment["BACKEND_URL"] = "http://host.docker.internal:8000"  # Add this line!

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
        # Also set FILES_DIR environment variable for the runner
        environment["FILES_DIR"] = "/test-files"

    # No port bindings needed for runner-v2 in client mode
    port_bindings = {}

    try:
        logger.info(f"Run {run_id}: Creating container with image {RUNNER_IMAGE}")
        container = client.containers.run(
            RUNNER_IMAGE,
            detach=True,
            stdin_open=(RUNNER_VERSION == "v1"),  # Only v1 needs stdin
            tty=False,
            environment=environment,
            volumes=volumes,
            ports=port_bindings,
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

        # For runner-v2 in client mode, we connect to the steps WebSocket
        # The runner connects to control channel, we connect to steps channel
        # The backend routes messages between them
        async with _connect_to_steps_channel(
            container, run_id, cmds, logger
        ) as event_stream:
            yield event_stream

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


async def _run_v1(
    container, run_id: str, cmds: List[Dict[str, Any]], logger
) -> AsyncIterator[Dict[str, Any]]:
    """Original v1 implementation using stdin/stdout."""
    # Get attach sockets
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

    # Wait until the runner prints its bootstrap line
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
                ready_future.set_result(None)
                return

            raw = await loop.run_in_executor(None, _safe_next, stream)
            if raw is None:
                logger.error("Run %s: stream ended before ready signal", run_id)
                ready_future.set_result(None)
                return

            chunk = raw[0] or raw[1] or b""
            if not chunk:
                continue

            buf += chunk

            while b"\n" in buf:
                line, buf = buf.split(b"\n", 1)
                txt = line.decode(errors="ignore")

                if (
                    '"event"' in txt
                    or "Control client connected" in txt
                    or "Runner v2 is ready" in txt
                ):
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
    logger.info("Run %s: container is ready, sending %d commands", run_id, len(cmds))

    # Send commands to container
    for i, cmd in enumerate(cmds):
        try:
            cmd_json = json.dumps(cmd) + "\n"
            logger.debug("Run %s: sending command %d: %s", run_id, i, cmd_json[:100])
            sock._sock.sendall(cmd_json.encode())  # type: ignore[attr-defined]
        except Exception as e:
            logger.error("Run %s: failed to send command %d: %s", run_id, i, e)

    logger.info("Run %s: all commands sent, starting event stream", run_id)

    async def _iter_stream() -> AsyncIterator[Dict[str, Any]]:
        buffer = b""
        loop = asyncio.get_event_loop()
        event_count = 0

        logger.info("Run %s: starting event iteration", run_id)

        while True:
            raw = await loop.run_in_executor(None, _safe_next, stream)
            if raw is None:
                logger.info(
                    "Run %s: event stream ended after %d events",
                    run_id,
                    event_count,
                )
                break

            chunk = raw[0] or raw[1] or b""
            if not chunk:
                continue

            buffer += chunk
            while b"\n" in buffer:
                line, buffer = buffer.split(b"\n", 1)
                try:
                    event = json.loads(line.decode())
                    event_count += 1
                    # Convert v2 WebSocket event to v1 format for backend compatibility
                    if event.get("event") == "command_status":
                        # Convert to v1 format that backend expects
                        v1_event = {
                            "cmd": event.get("id", ""),
                            "verb": event.get("verb", ""),
                            "status": event.get("status", ""),
                            "store": event.get("store", {}),
                        }

                    # Include error if present
                    if event.get("error"):
                        v1_event["error"] = event["error"]

                    # Include any additional fields from the original event
                    if event.get("errorDetails"):
                        v1_event["errorDetails"] = event["errorDetails"]

                        # Check for timing data
                        store_data = v1_event.get("store", {})
                        timing_info = None
                        if "__timing" in store_data:
                            timing_info = store_data["__timing"]

                        logger.info(
                            "Run %s: Converted v2 event to v1 format: %s",
                            run_id,
                            {
                                "original_event_type": event.get("event"),
                                "cmd": v1_event["cmd"],
                                "verb": v1_event["verb"],
                                "status": v1_event["status"],
                                "has_store": bool(v1_event.get("store")),
                                "store_keys": list(v1_event.get("store", {}).keys()),
                                "has_timing": "__timing" in store_data,
                                "timing_data": timing_info,
                            },
                        )

                        yield v1_event
                    else:
                        # For non-command_status events, yield as-is
                        yield event
                except json.JSONDecodeError:
                    continue
                except Exception as e:
                    logger.error(
                        "Run %s: unexpected error processing line: %s", run_id, e
                    )
                    continue

    return _iter_stream()


@asynccontextmanager
async def _connect_to_steps_channel(
    container, run_id: str, cmds: List[Dict[str, Any]], logger
) -> AsyncIterator[AsyncIterator[Dict[str, Any]]]:
    """Connect to the steps WebSocket channel for runner-v2 in client mode."""
    import aiohttp

    # Monitor container logs to ensure it's started
    stream = container.attach(
        stream=True, stdout=True, stderr=True, logs=True, demux=True
    )

    def _safe_next(stream_iter):
        try:
            return next(stream_iter)
        except StopIteration:
            return None
        except Exception:
            return None

    # Wait for runner to connect to control channel
    ready_timeout = 10
    start_time = asyncio.get_event_loop().time()
    loop = asyncio.get_event_loop()
    connected = False

    logger.info("Run %s: waiting for runner to connect to control channel", run_id)

    while not connected:
        if loop.time() - start_time > ready_timeout:
            logger.error("Run %s: timeout waiting for runner connection", run_id)
            # Get latest logs
            try:
                latest_logs = container.logs(tail=50).decode("utf-8", errors="ignore")
                logger.error("Run %s: Container logs:\n%s", run_id, latest_logs)
            except Exception:
                pass
            raise RuntimeError(f"Runner failed to connect within {ready_timeout}s")

        raw = await loop.run_in_executor(None, _safe_next, stream)
        if raw is None:
            await asyncio.sleep(0.1)
            continue

        chunk = raw[0] or raw[1] or b""
        if not chunk:
            continue

        lines = chunk.decode(errors="ignore").split("\n")
        for line in lines:
            if (
                "Control client connected successfully" in line
                or "Connected to control channel" in line
            ):
                logger.info("Run %s: runner connected to control channel", run_id)
                connected = True
                break

    # Now connect to the steps WebSocket
    steps_ws_url = f"ws://localhost:8000/api/v1/ws/steps/{run_id}"
    logger.info("Run %s: connecting to steps WebSocket: %s", run_id, steps_ws_url)

    # Initialize resources for proper cleanup
    connector = None
    session = None
    ws = None

    async def _iter_events(session_end_id, command_ids):
        """Inner generator that yields events from WebSocket."""
        event_count = 0
        total_commands = len(command_ids)
        yielded_commands = set()

        # Start periodic ping to keep connection alive
        async def keep_alive():
            try:
                while not ws.closed:
                    await asyncio.sleep(30)  # Ping every 30 seconds
                    if not ws.closed:
                        await ws.ping()
            except Exception:
                pass  # Ignore errors in keep-alive task

        keep_alive_task = asyncio.create_task(keep_alive())

        try:
            while True:
                # Get event from queue
                event = await event_queue.get()

                # None signals end of stream
                if event is None:
                    logger.info(
                        "Run %s: Event stream ended after %d events",
                        run_id,
                        event_count,
                    )
                    break

                event_count += 1

                # Track command acknowledgments for logging
                if event.get("event") == "command_status" and event.get("id"):
                    cmd_id = event.get("id")
                    if cmd_id in command_ids:
                        yielded_commands.add(cmd_id)
                        logger.info(
                            "Run %s: Event %d - Type: %s",
                            run_id,
                            event_count,
                            event.get("event", "unknown"),
                        )

                    # Check if this is the SESSION_END response
                    if (
                        session_end_id
                        and event.get("id") == session_end_id
                        and event.get("event") == "command_status"
                    ):
                        logger.info("Run %s: SESSION_END response received", run_id)

                # Convert v2 WebSocket event to v1 format for backend compatibility
                if event.get("event") == "command_status":
                    # Convert to v1 format that backend expects
                    v1_event = {
                        "event": "command_status",
                        "cmd": event.get("id", ""),
                        "verb": event.get("verb", ""),
                        "status": event.get("status", ""),
                        "store": event.get("store", {}),
                        "actionId": event.get("id", ""),
                    }

                    # Include error if present
                    if event.get("error"):
                        v1_event["error"] = event["error"]

                    # Include any additional fields from the original event
                    if event.get("errorDetails"):
                        v1_event["errorDetails"] = event["errorDetails"]

                        # Check for timing data
                        store_data = v1_event.get("store", {})
                        timing_info = None
                        if "__timing" in store_data:
                            timing_info = store_data["__timing"]

                        logger.info(
                            "Run %s: Converted v2 event to v1 format: %s",
                            run_id,
                            {
                                "original_event_type": event.get("event"),
                                "cmd": v1_event["cmd"],
                                "verb": v1_event["verb"],
                                "status": v1_event["status"],
                                "has_store": bool(v1_event.get("store")),
                                "store_keys": list(v1_event.get("store", {}).keys()),
                                "has_timing": "__timing" in store_data,
                                "timing_data": timing_info,
                            },
                        )

                    yield v1_event
                else:
                    # For non-command_status events, yield as-is
                    yield event

                # Don't stop after all commands acknowledged - keep yielding events
                # The stream will end when we get None from the queue
        except asyncio.CancelledError:
            logger.info("Run %s: Event iteration cancelled", run_id)
            raise
        except Exception as e:
            logger.error("Run %s: WebSocket error: %s", run_id, e)
        finally:
            logger.debug("Run %s: Event iteration ending", run_id)

            # Cancel keep-alive task
            if "keep_alive_task" in locals():
                keep_alive_task.cancel()
                try:
                    await keep_alive_task
                except asyncio.CancelledError:
                    pass

            # Log event processing summary
            if len(yielded_commands) < total_commands:
                missing = command_ids - yielded_commands
                logger.warning(
                    "Run %s: Not all commands yielded. Missing %d/%d: %s",
                    run_id,
                    len(missing),
                    total_commands,
                    list(missing),
                )

    try:
        # Create connector and session
        connector = aiohttp.TCPConnector(force_close=True)
        session = aiohttp.ClientSession(connector=connector)
        ws = await session.ws_connect(steps_ws_url)
        logger.info("Run %s: connected to steps WebSocket", run_id)

        # Create event queue for real-time processing
        event_queue = asyncio.Queue()

        # Store command acknowledgments
        commands_to_send = []

        # Prepare all commands first
        for i, cmd in enumerate(cmds):
            # Convert backend command format to runner-v2 protocol
            # Check if command already has 'verb' field (already in v2 format)
            if cmd.get("verb"):
                # Command is already in v2 format, just wrap it
                control_msg = {
                    "type": "execute",
                    "payload": cmd,
                }
            elif cmd.get("type") == "SESSION_END":
                # Special handling for SESSION_END
                control_msg = {
                    "type": "execute",
                    "payload": {"verb": "SESSION_END", "id": cmd.get("id"), "args": {}},
                }
            else:
                # Extract verb from type (convert to uppercase)
                cmd_type = cmd.get("type", "")

                # Map backend command types to runner-v2 verbs
                verb_mapping = {
                    "goto": "GOTO",  # backend uses 'goto', runner expects 'GOTO'
                    "navigate": "NAVIGATE",
                    "click": "CLICK",
                    "type": "TYPE",
                    "wait": "WAIT",
                    "wait_for_url": "WAIT_FOR_URL",
                    "element_check": "ELEMENT_CHECK",
                    "page_check": "PAGE_CHECK",
                    "js_assert": "JS_ASSERT",
                    "ai_assert": "AI_ASSERTION",
                    "store": "STORE",
                    "file_upload": "FILE_UPLOAD",
                    "wait_for_email": "WAIT_FOR_EMAIL",
                    "email_extract": "EMAIL_EXTRACT",
                    "email_create_inbox": "EMAIL_CREATE_INBOX",
                    "scroll": "SCROLL",
                }

                verb = verb_mapping.get(cmd_type, cmd_type.upper())
                cmd_id = cmd.get("id")

                # Move all properties except type, id, and internal fields to args
                args = {}
                for key, value in cmd.items():
                    if key not in ["type", "id", "_step_id", "_step_idx"]:
                        args[key] = value

                # Create control message in runner-v2 format
                control_msg = {
                    "type": "execute",
                    "payload": {"verb": verb, "id": cmd_id, "args": args},
                }

            commands_to_send.append((i, control_msg))

        # Track all command IDs and collect acked commands
        command_ids = set()
        session_end_id = None
        acked_commands = set()

        for _, control_msg in commands_to_send:
            cmd_id = control_msg["payload"]["id"]
            command_ids.add(cmd_id)
            if control_msg["payload"]["verb"] == "SESSION_END":
                session_end_id = cmd_id

        # Background task to read WebSocket messages and populate queue
        async def message_reader():
            """Read messages from WebSocket and put them in the event queue."""
            try:
                while True:
                    msg = await ws.receive()

                    # Handle ping/pong for keeping connection alive
                    if msg.type == aiohttp.WSMsgType.PING:
                        await ws.pong(msg.data)
                        continue
                    elif msg.type == aiohttp.WSMsgType.PONG:
                        continue

                    if msg.type == aiohttp.WSMsgType.TEXT:
                        event = json.loads(msg.data)
                        # Put event in queue for processing
                        await event_queue.put(event)

                        # Track acknowledgments for command flow control
                        if event.get("event") == "command_status" and event.get("id"):
                            cmd_id = event.get("id")
                            if cmd_id in command_ids:
                                acked_commands.add(cmd_id)

                    elif msg.type in (
                        aiohttp.WSMsgType.CLOSE,
                        aiohttp.WSMsgType.CLOSING,
                        aiohttp.WSMsgType.CLOSED,
                        aiohttp.WSMsgType.ERROR,
                    ):
                        # Signal end of stream
                        await event_queue.put(None)
                        break
                    else:
                        logger.error(
                            "Run %s: Received unexpected message type: %s",
                            run_id,
                            msg.type,
                        )
            except Exception as e:
                logger.error("Run %s: Error in message reader: %s", run_id, e)
                # Signal end of stream on error
                await event_queue.put(None)

        # Start the message reader task
        reader_task = asyncio.create_task(message_reader())

        # Send commands sequentially, waiting for each to complete
        for i, control_msg in commands_to_send:
            cmd_id = control_msg["payload"]["id"]
            verb = control_msg["payload"]["verb"]

            # Send the command
            await ws.send_json(control_msg)
            logger.info(
                "Run %s: sent command %d: verb=%s id=%s",
                run_id,
                i,
                verb,
                cmd_id,
            )

            # Wait for command acknowledgment before sending next (except SESSION_END)
            if verb != "SESSION_END":
                # AI commands need longer timeout
                if verb in ["AI_ASSERT", "AI_NL", "WAIT"]:
                    timeout = 120  # 2 minute timeout for AI/wait commands
                else:
                    timeout = 30  # 30 second timeout for regular commands
                start_time = asyncio.get_event_loop().time()

                while cmd_id not in acked_commands:
                    if asyncio.get_event_loop().time() - start_time > timeout:
                        logger.error(
                            "Run %s: timeout waiting for command %s acknowledgment",
                            run_id,
                            cmd_id,
                        )
                        break

                    # Just wait for acknowledgment - events are being queued by message_reader
                    await asyncio.sleep(0.01)  # Small sleep to avoid busy waiting

                # Log when acknowledged
                if cmd_id in acked_commands:
                    logger.info(
                        "Run %s: command %s acknowledged with status passed",
                        run_id,
                        cmd_id,
                    )
            elif verb == "SESSION_END":
                # Add small delay before SESSION_END to ensure previous commands complete
                await asyncio.sleep(0.5)
                logger.info("Run %s: sent SESSION_END command (delayed)", run_id)

        # Yield the async generator itself
        yield _iter_events(session_end_id, command_ids)

    except Exception as e:
        logger.error("Run %s: error in steps channel: %s", run_id, e)
        raise
    finally:
        # Stop the message reader task
        if "reader_task" in locals():
            reader_task.cancel()
            try:
                await reader_task
            except asyncio.CancelledError:
                pass
        # Ensure proper cleanup
        logger.info("Run %s: cleaning up WebSocket and session", run_id)
        cleanup_errors = []

        # Close WebSocket first
        if ws and not ws.closed:
            try:
                await ws.close()
                logger.debug("Run %s: WebSocket closed successfully", run_id)
            except Exception as e:
                cleanup_errors.append(f"WebSocket close error: {e}")

        # Close session
        if session and not session.closed:
            try:
                await session.close()
                logger.debug("Run %s: Session closed successfully", run_id)
            except Exception as e:
                cleanup_errors.append(f"Session close error: {e}")

        # Close connector
        if connector:
            try:
                await connector.close()
                logger.debug("Run %s: Connector closed successfully", run_id)
            except Exception as e:
                cleanup_errors.append(f"Connector close error: {e}")

        # Give event loop time to clean up
        await asyncio.sleep(0.1)

        if cleanup_errors:
            logger.warning(
                "Run %s: Cleanup errors: %s", run_id, "; ".join(cleanup_errors)
            )
        else:
            logger.info("Run %s: All resources cleaned up successfully", run_id)

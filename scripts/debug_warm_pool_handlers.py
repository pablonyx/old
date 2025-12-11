#!/usr/bin/env python3
"""Debug warm pool handler registration issues."""

import json
import sys

import redis

# Connect to Redis
r = redis.Redis(host="localhost", port=6379, decode_responses=True)


def check_warm_pool_status():
    """Check warm pool and handler status."""
    print("=== WARM POOL STATUS ===\n")

    # Check idle runners
    idle_runners = r.lrange("warm_pool:idle", 0, -1)
    print(f"Idle runners: {len(idle_runners)}")
    for runner_json in idle_runners:
        runner = json.loads(runner_json)
        print(f"  - {runner.get('sessionId', 'unknown')}")

    # Check in-use runners
    in_use_runners = r.smembers("warm_pool:in_use")
    print(f"\nIn-use runners: {len(in_use_runners)}")
    for runner_json in in_use_runners:
        runner = json.loads(runner_json)
        print(f"  - {runner.get('sessionId', 'unknown')}")

    print("\n=== SESSION MAPPINGS ===\n")

    # Check all session mappings
    mapping_keys = r.keys("session_mapping:*")
    for key in mapping_keys:
        if not key.startswith("session_mapping_reverse:"):
            warm_id = key.replace("session_mapping:", "")
            real_id = r.get(key)
            print(f"{warm_id} -> {real_id}")

            # Check reverse mapping
            reverse_key = f"session_mapping_reverse:{real_id}"
            reverse_mappings = r.smembers(reverse_key)
            print(f"  Reverse mappings: {list(reverse_mappings)}")

    print("\n=== WEBSOCKET CONNECTIONS ===\n")

    # Check WebSocket registry
    registry_keys = r.keys("ws:registry:*")
    control_connections = {}
    steps_connections = {}

    for key in registry_keys:
        parts = key.split(":")
        if len(parts) >= 4:
            session_id = parts[2]
            conn_type = parts[3]
            conn_info = r.get(key)
            if conn_info:
                info = json.loads(conn_info)
                process_id = info.get("process_id", "unknown")
                if conn_type == "control":
                    control_connections[session_id] = process_id
                elif conn_type == "steps":
                    steps_connections[session_id] = process_id

    print("Control connections:")
    for session_id, process_id in control_connections.items():
        print(f"  {session_id} -> {process_id}")

    print("\nSteps connections:")
    for session_id, process_id in steps_connections.items():
        print(f"  {session_id} -> {process_id}")

    print("\n=== RUNNER HEARTBEATS ===\n")

    # Check runner heartbeats
    heartbeat_keys = r.keys("runner:heartbeat:*")
    for key in heartbeat_keys:
        session_id = key.replace("runner:heartbeat:", "")
        r.get(key)
        ttl = r.ttl(key)
        print(f"  {session_id} - TTL: {ttl}s")


def check_specific_session(session_id):
    """Check details for a specific session."""
    print(f"\n=== SESSION DETAILS: {session_id} ===\n")

    # Check if it's mapped
    reverse_key = f"session_mapping_reverse:{session_id}"
    warm_sessions = r.smembers(reverse_key)
    if warm_sessions:
        print(f"Mapped from warm sessions: {list(warm_sessions)}")
        for warm_id in warm_sessions:
            mapping_key = f"session_mapping:{warm_id}"
            mapped_to = r.get(mapping_key)
            print(f"  {warm_id} -> {mapped_to}")

    # Check connections
    control_key = f"ws:registry:{session_id}:control"
    steps_key = f"ws:registry:{session_id}:steps"

    control_info = r.get(control_key)
    if control_info:
        info = json.loads(control_info)
        print(f"\nControl connection: {info.get('process_id', 'unknown')}")
        print(f"  State: {info.get('state', 'unknown')}")
        print(f"  Connected at: {info.get('connected_at', 'unknown')}")
    else:
        print("\nNo control connection found")

    steps_info = r.get(steps_key)
    if steps_info:
        info = json.loads(steps_info)
        print(f"\nSteps connection: {info.get('process_id', 'unknown')}")
    else:
        print("\nNo steps connection found")

    # Check session metadata
    session_meta = r.get(f"session:{session_id}")
    if session_meta:
        meta = json.loads(session_meta)
        print("\nSession metadata:")
        print(f"  Container ID: {meta.get('container_id', 'unknown')}")
        print(f"  CDP URL: {meta.get('cdp_url', 'unknown')}")


if __name__ == "__main__":
    check_warm_pool_status()

    if len(sys.argv) > 1:
        session_id = sys.argv[1]
        check_specific_session(session_id)

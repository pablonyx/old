#!/bin/bash

# Clean up orphaned or unhealthy runner containers
# This script helps maintain a clean Docker environment

echo "🧹 Runner Container Cleanup Script"
echo "=================================="
echo "Started at $(date)"
echo ""

# Color codes
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Counters
TOTAL=0
HEALTHY=0
REMOVED=0
ERRORS=0

# Function to check container health
check_container_health() {
    local container_id=$1
    local container_name=$2

    # Get container state
    local state=$(docker inspect "$container_id" --format '{{.State.Status}}' 2>/dev/null)
    local exit_code=$(docker inspect "$container_id" --format '{{.State.ExitCode}}' 2>/dev/null)

    # Get container age
    local started_at=$(docker inspect "$container_id" --format '{{.State.StartedAt}}' 2>/dev/null)
    local finished_at=$(docker inspect "$container_id" --format '{{.State.FinishedAt}}' 2>/dev/null)

    echo -n "  Container $container_name: "

    case "$state" in
        "running")
            # Check if container has been running for more than 30 seconds
            if [ -n "$started_at" ]; then
                local start_epoch=$(date -d "$started_at" +%s 2>/dev/null || date -j -f "%Y-%m-%dT%H:%M:%S" "$started_at" +%s 2>/dev/null || echo 0)
                local current_epoch=$(date +%s)
                local uptime=$((current_epoch - start_epoch))

                if [ $uptime -lt 30 ]; then
                    echo -e "${BLUE}[STARTING]${NC} - Up for ${uptime}s"
                    return 0
                fi

                # Check for recent logs (activity in last 2 minutes)
                local recent_logs=$(docker logs "$container_id" --since "2m" 2>&1 | wc -l)
                if [ $recent_logs -gt 0 ]; then
                    echo -e "${GREEN}[HEALTHY]${NC} - Running for $(($uptime/60))m"
                    return 0
                else
                    echo -e "${YELLOW}[STALE]${NC} - No activity for >2m"
                    return 1
                fi
            else
                echo -e "${GREEN}[RUNNING]${NC}"
                return 0
            fi
            ;;
        "exited")
            echo -e "${RED}[EXITED]${NC} - Exit code: $exit_code"
            return 1
            ;;
        "dead"|"removing")
            echo -e "${RED}[DEAD]${NC}"
            return 1
            ;;
        "created")
            echo -e "${YELLOW}[CREATED]${NC} - Never started"
            return 1
            ;;
        *)
            echo -e "${YELLOW}[UNKNOWN: $state]${NC}"
            return 1
            ;;
    esac
}

# Function to remove container
remove_container() {
    local container_id=$1
    local container_name=$2

    echo -n "    Removing $container_name... "
    if docker rm -f "$container_id" >/dev/null 2>&1; then
        echo -e "${GREEN}✓${NC}"
        ((REMOVED++))
    else
        echo -e "${RED}✗${NC}"
        ((ERRORS++))
    fi
}

echo "Scanning for runner containers..."
echo ""

# Find all runner containers (both v1 and v2)
echo "Runner v2 containers:"
echo "--------------------"
RUNNER_V2=$(docker ps -a --filter "ancestor=runner-v2:latest" --format "{{.ID}}:{{.Names}}")

if [ -z "$RUNNER_V2" ]; then
    echo "  No runner-v2 containers found"
else
    while IFS=':' read -r id name; do
        ((TOTAL++))
        if check_container_health "$id" "$name"; then
            ((HEALTHY++))
        else
            remove_container "$id" "$name"
        fi
    done <<< "$RUNNER_V2"
fi

echo ""
echo "Runner v1 containers:"
echo "--------------------"
RUNNER_V1=$(docker ps -a --filter "ancestor=runner:latest" --format "{{.ID}}:{{.Names}}")

if [ -z "$RUNNER_V1" ]; then
    echo "  No runner v1 containers found"
else
    while IFS=':' read -r id name; do
        ((TOTAL++))
        if check_container_health "$id" "$name"; then
            ((HEALTHY++))
        else
            remove_container "$id" "$name"
        fi
    done <<< "$RUNNER_V1"
fi

# Summary
echo ""
echo "=================================="
echo "Summary:"
echo "  Total containers found: $TOTAL"
echo -e "  Healthy containers:     ${GREEN}$HEALTHY${NC}"
echo -e "  Removed containers:     ${YELLOW}$REMOVED${NC}"
if [ $ERRORS -gt 0 ]; then
    echo -e "  Errors:                ${RED}$ERRORS${NC}"
fi
echo ""
echo "Completed at $(date)"

# Optional: Clean images if requested
if [ "$1" = "--clean-images" ]; then
    echo ""
    echo "Cleaning up unused runner images..."

    # Remove dangling images
    docker image prune -f >/dev/null 2>&1

    # List old runner images
    OLD_IMAGES=$(docker images | grep -E "runner(-v2)?:.*" | grep -v "latest" | awk '{print $1":"$2}')
    if [ -n "$OLD_IMAGES" ]; then
        echo "Found old runner images to remove:"
        echo "$OLD_IMAGES"
        echo "$OLD_IMAGES" | xargs -r docker rmi 2>/dev/null || true
    fi

    echo "Image cleanup complete"
fi

exit 0

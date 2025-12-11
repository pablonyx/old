#!/bin/bash
# docker-platform-manager.sh - Flexible Docker platform management script

set -e

# Configuration
PROJECT_NAME="platform"
DEFAULT_SERVICES=("api" "redis")
AWS_ACCESS_KEY_ID="${AWS_ACCESS_KEY_ID}"
AWS_SECRET_ACCESS_KEY="${AWS_SECRET_ACCESS_KEY}"
AWS_REGION="${AWS_REGION:-us-west-2}"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Helper functions
log_info() {
    echo -e "${BLUE}[INFO]${NC} $1"
}

log_success() {
    echo -e "${GREEN}[SUCCESS]${NC} $1"
}

log_warning() {
    echo -e "${YELLOW}[WARNING]${NC} $1"
}

log_error() {
    echo -e "${RED}[ERROR]${NC} $1"
}

# Function to show current status
show_status() {
    log_info "Current Docker containers:"
    docker ps -a
    echo
    log_info "Current volumes:"
    docker volume ls | grep "${PROJECT_NAME}_" || log_warning "No platform volumes found"
}

# Function to stop and remove containers
stop_and_remove_containers() {
    local services=("$@")
    if [ ${#services[@]} -eq 0 ]; then
        services=("${DEFAULT_SERVICES[@]}")
    fi

    log_info "Stopping and removing containers for services: ${services[*]}"

    for service in "${services[@]}"; do
        container_name="${PROJECT_NAME}-${service}-1"

        # Get container ID if running
        container_id=$(docker ps -aq -f name="^${container_name}$" 2>/dev/null || true)

        if [ -n "$container_id" ]; then
            log_info "Stopping container: $container_name ($container_id)"
            docker stop "$container_id" || log_warning "Failed to stop $container_name"

            log_info "Removing container: $container_name ($container_id)"
            docker rm "$container_id" || log_warning "Failed to remove $container_name"

            log_success "Container $container_name processed"
        else
            log_warning "Container $container_name not found"
        fi
    done
}

# Function to remove volumes
remove_volumes() {
    local services=("$@")
    if [ ${#services[@]} -eq 0 ]; then
        services=("${DEFAULT_SERVICES[@]}")
    fi

    log_info "Removing volumes for services: ${services[*]}"

    for service in "${services[@]}"; do
        volume_name="${PROJECT_NAME}_${service}_data"

        if docker volume ls -q | grep -q "^${volume_name}$"; then
            log_info "Removing volume: $volume_name"
            docker volume rm "$volume_name" || log_warning "Failed to remove volume $volume_name"
            log_success "Volume $volume_name removed"
        else
            log_warning "Volume $volume_name not found"
        fi
    done
}

# Function to build services
build_services() {
    local services=("$@")
    local no_cache=${NO_CACHE:-false}

    if [ ${#services[@]} -eq 0 ]; then
        services=("${DEFAULT_SERVICES[@]}")
    fi

    log_info "Building services: ${services[*]}"

    for service in "${services[@]}"; do
        case $service in
            "api")
                log_info "Building API service..."
                local build_cmd="docker-compose -f docker-compose-api.yml build"
                if [ "$no_cache" = true ]; then
                    build_cmd="$build_cmd --no-cache"
                fi
                build_cmd="$build_cmd api"

                eval "$build_cmd" || log_error "Failed to build API"
                log_success "API service built"
                ;;
            "redis")
                log_info "Redis uses pre-built image, skipping build"
                ;;
            *)
                log_info "Building $service with default compose file..."
                local build_cmd="docker-compose build"
                if [ "$no_cache" = true ]; then
                    build_cmd="$build_cmd --no-cache"
                fi
                build_cmd="$build_cmd $service"

                eval "$build_cmd" || log_error "Failed to build $service"
                log_success "$service service built"
                ;;
        esac
    done
}

# Function to start services
start_services() {
    local services=("$@")
    if [ ${#services[@]} -eq 0 ]; then
        services=("${DEFAULT_SERVICES[@]}")
    fi

    log_info "Starting services: ${services[*]}"

    for service in "${services[@]}"; do
        case $service in
            "api")
                log_info "Starting API service with AWS credentials..."
                sudo AWS_ACCESS_KEY_ID="$AWS_ACCESS_KEY_ID" \
                     AWS_SECRET_ACCESS_KEY="$AWS_SECRET_ACCESS_KEY" \
                     AWS_REGION="$AWS_REGION" \
                     docker-compose -f docker-compose-api.yml up -d || log_error "Failed to start API"
                log_success "API service started"
                ;;
            "redis")
                log_info "Starting Redis service..."
                docker-compose up redis -d || log_error "Failed to start Redis"
                log_success "Redis service started"
                ;;
            *)
                log_info "Starting $service with default compose file..."
                docker-compose up "$service" -d || log_error "Failed to start $service"
                log_success "$service service started"
                ;;
        esac
    done
}

# Function to do complete refresh (stop, remove, build, start)
refresh_services() {
    local services=("$@")
    if [ ${#services[@]} -eq 0 ]; then
        services=("${DEFAULT_SERVICES[@]}")
    fi

    log_info "Performing complete refresh for services: ${services[*]}"

    stop_and_remove_containers "${services[@]}"
    remove_volumes "${services[@]}"
    build_services "${services[@]}"
    start_services "${services[@]}"

    log_success "Complete refresh finished for: ${services[*]}"
}

# Usage function
usage() {
    cat << EOF
Usage: $0 [COMMAND] [OPTIONS] [SERVICES...]

COMMANDS:
    status              Show current container and volume status
    stop               Stop and remove containers
    remove-volumes     Remove volumes
    build              Build services
    start              Start services
    refresh            Complete refresh (stop, remove volumes, build, start)

OPTIONS:
    --no-cache         Use --no-cache when building (only for build/refresh)
    --help             Show this help message

SERVICES:
    If no services specified, defaults to: ${DEFAULT_SERVICES[*]}
    Available services: api, redis, db, caddy, etc.

EXAMPLES:
    $0 status
    $0 refresh                    # Refresh default services (api, redis)
    $0 refresh api                # Refresh only API
    $0 build --no-cache api       # Build API with no cache
    $0 stop api redis             # Stop API and Redis
    $0 start redis                # Start only Redis

ENVIRONMENT VARIABLES:
    AWS_ACCESS_KEY_ID      (required - no default)
    AWS_SECRET_ACCESS_KEY  (required - no default)
    AWS_REGION             (default: us-west-2)
    NO_CACHE               (set to true to use --no-cache for builds)
EOF
}

# Main script logic
main() {
    if [ $# -eq 0 ]; then
        usage
        exit 1
    fi

    local command="$1"
    shift

    # Parse options
    local services=()
    while [[ $# -gt 0 ]]; do
        case $1 in
            --no-cache)
                export NO_CACHE=true
                shift
                ;;
            --help)
                usage
                exit 0
                ;;
            -*)
                log_error "Unknown option: $1"
                usage
                exit 1
                ;;
            *)
                services+=("$1")
                shift
                ;;
        esac
    done

    # Execute command
    case $command in
        status)
            show_status
            ;;
        stop)
            stop_and_remove_containers "${services[@]}"
            ;;
        remove-volumes)
            remove_volumes "${services[@]}"
            ;;
        build)
            build_services "${services[@]}"
            ;;
        start)
            start_services "${services[@]}"
            ;;
        refresh)
            refresh_services "${services[@]}"
            ;;
        *)
            log_error "Unknown command: $command"
            usage
            exit 1
            ;;
    esac
}

# Run main function
main "$@"

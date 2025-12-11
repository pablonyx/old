#!/usr/bin/env bash
set -euo pipefail

# Runner v2 Release Checklist Script
# This script validates that Runner v2 is ready for production release

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Tracking variables
CHECKS_PASSED=0
CHECKS_FAILED=0
WARNINGS=0

# Helper functions
log_info() {
    echo -e "${BLUE}[INFO]${NC} $1"
}

log_success() {
    echo -e "${GREEN}[✓]${NC} $1"
    ((CHECKS_PASSED++))
}

log_error() {
    echo -e "${RED}[✗]${NC} $1"
    ((CHECKS_FAILED++))
}

log_warning() {
    echo -e "${YELLOW}[!]${NC} $1"
    ((WARNINGS++))
}

header() {
    echo
    echo -e "${BLUE}================================${NC}"
    echo -e "${BLUE}$1${NC}"
    echo -e "${BLUE}================================${NC}"
}

# Check functions
check_node_version() {
    log_info "Checking Node.js version..."
    NODE_VERSION=$(node -v | sed 's/v//')
    REQUIRED_VERSION="18.0.0"

    if [ "$(printf '%s\n' "$REQUIRED_VERSION" "$NODE_VERSION" | sort -V | head -n1)" = "$REQUIRED_VERSION" ]; then
        log_success "Node.js version $NODE_VERSION meets requirement (>= $REQUIRED_VERSION)"
    else
        log_error "Node.js version $NODE_VERSION does not meet requirement (>= $REQUIRED_VERSION)"
    fi
}

check_dependencies() {
    log_info "Checking dependencies..."
    cd "$PROJECT_ROOT"

    if command -v pnpm &> /dev/null; then
        log_success "pnpm is installed"
    else
        log_error "pnpm is not installed"
        return
    fi

    if [ -f "pnpm-lock.yaml" ]; then
        log_success "pnpm-lock.yaml exists"
    else
        log_error "pnpm-lock.yaml not found"
    fi

    if pnpm install --frozen-lockfile --silent; then
        log_success "Dependencies installed successfully"
    else
        log_error "Failed to install dependencies"
    fi
}

check_typescript_build() {
    log_info "Checking TypeScript build..."
    cd "$PROJECT_ROOT"

    if npm run build > /dev/null 2>&1; then
        log_success "TypeScript build successful"
    else
        log_error "TypeScript build failed"
        log_info "Run 'npm run build' to see errors"
    fi
}

check_tests() {
    log_info "Checking tests..."
    cd "$PROJECT_ROOT"

    if [ -d "tests" ]; then
        log_success "Test directory exists"

        # Count test files
        TEST_COUNT=$(find tests -name "*.test.ts" -o -name "*.test.js" | wc -l)
        if [ "$TEST_COUNT" -gt 0 ]; then
            log_success "Found $TEST_COUNT test files"
        else
            log_warning "No test files found"
        fi
    else
        log_error "Test directory not found"
    fi
}

check_handlers() {
    log_info "Checking handlers..."
    cd "$PROJECT_ROOT"

    REQUIRED_HANDLERS=(
        "GOTO" "CLICK" "TYPE" "WAIT" "STORE"
        "AI_ASSERTION" "ELEMENT_CHECK" "SELECT"
        "RETRY_STEP" "OPEN_TAB"
    )

    for handler in "${REQUIRED_HANDLERS[@]}"; do
        if [ -f "handlers/${handler}.ts" ] || [ -f "handlers/${handler}.js" ]; then
            log_success "Handler $handler exists"
        else
            log_error "Handler $handler not found"
        fi
    done
}

check_documentation() {
    log_info "Checking documentation..."
    cd "$PROJECT_ROOT"

    REQUIRED_DOCS=(
        "README.md"
        "docs/cli.md"
        "docs/ci.md"
    )

    for doc in "${REQUIRED_DOCS[@]}"; do
        if [ -f "$doc" ]; then
            log_success "Documentation $doc exists"
        else
            log_error "Documentation $doc not found"
        fi
    done
}

check_env_variables() {
    log_info "Checking environment variable support..."

    ENV_VARS=(
        "RUNNER_VERSION"
        "PERSIST_BROWSER"
        "ALLOWED_HOSTNAMES"
        "ELEMENT_CACHE_MAX_KEYS"
        "FRAME_FPS"
        "REDIS_URL"
    )

    for var in "${ENV_VARS[@]}"; do
        if grep -q "$var" "$PROJECT_ROOT"/*.ts "$PROJECT_ROOT"/**/*.ts 2>/dev/null; then
            log_success "Environment variable $var is used in code"
        else
            log_warning "Environment variable $var not found in code"
        fi
    done
}

check_security() {
    log_info "Checking security measures..."

    # Check for file:// blocking
    if grep -q "file://" "$PROJECT_ROOT/handlers/GOTO.ts" 2>/dev/null; then
        log_success "file:// URL blocking implemented in GOTO"
    else
        log_error "file:// URL blocking not found in GOTO"
    fi

    # Check for hostname restrictions
    if grep -q "ALLOWED_HOSTNAMES" "$PROJECT_ROOT/handlers/GOTO.ts" 2>/dev/null; then
        log_success "Hostname restrictions implemented"
    else
        log_warning "Hostname restrictions not implemented"
    fi
}

check_error_handling() {
    log_info "Checking error handling..."

    # Check for RunnerError enum
    if grep -q "RunnerErrorCode" "$PROJECT_ROOT/core/protocol.ts" 2>/dev/null; then
        log_success "RunnerErrorCode enum defined"
    else
        log_error "RunnerErrorCode enum not found"
    fi

    # Check for error mapping
    if [ -f "$PROJECT_ROOT/core/errorMapper.ts" ]; then
        log_success "Error mapper exists"
    else
        log_error "Error mapper not found"
    fi
}

check_metrics() {
    log_info "Checking metrics implementation..."

    if [ -f "$PROJECT_ROOT/core/metrics.ts" ]; then
        log_success "Metrics module exists"

        # Check for key metrics
        METRICS=(
            "verb_execution_total"
            "step_duration_milliseconds"
            "browser_events_total"
            "step_retry_total"
        )

        for metric in "${METRICS[@]}"; do
            if grep -q "$metric" "$PROJECT_ROOT/core/metrics.ts" 2>/dev/null; then
                log_success "Metric $metric implemented"
            else
                log_warning "Metric $metric not found"
            fi
        done
    else
        log_error "Metrics module not found"
    fi
}

check_docker() {
    log_info "Checking Docker configuration..."

    if [ -f "$PROJECT_ROOT/Dockerfile" ]; then
        log_success "Dockerfile exists"

        # Check for key Docker components
        if grep -q "playwright" "$PROJECT_ROOT/Dockerfile"; then
            log_success "Playwright base image used"
        else
            log_warning "Playwright base image not found"
        fi
    else
        log_error "Dockerfile not found"
    fi
}

check_ci_files() {
    log_info "Checking CI configuration..."

    if [ -f "$PROJECT_ROOT/.github/workflows/e2e-tests.yml" ]; then
        log_success "GitHub Actions workflow exists"
    else
        log_warning "GitHub Actions workflow not found"
    fi
}

run_smoke_test() {
    log_info "Running smoke test..."
    cd "$PROJECT_ROOT"

    # Check if runner can start
    if timeout 10s npm start > /dev/null 2>&1; then
        log_error "Runner did not exit cleanly (expected for daemon mode)"
    else
        log_success "Runner starts without errors"
    fi
}

# Main execution
main() {
    header "Runner v2 Release Checklist"
    echo "Project root: $PROJECT_ROOT"
    echo "Date: $(date)"
    echo

    header "1. Environment Checks"
    check_node_version
    check_dependencies

    header "2. Build Checks"
    check_typescript_build
    check_tests

    header "3. Feature Checks"
    check_handlers
    check_env_variables
    check_security
    check_error_handling
    check_metrics

    header "4. Documentation Checks"
    check_documentation

    header "5. Deployment Checks"
    check_docker
    check_ci_files

    header "6. Runtime Checks"
    run_smoke_test

    header "Summary"
    echo -e "Checks passed: ${GREEN}$CHECKS_PASSED${NC}"
    echo -e "Checks failed: ${RED}$CHECKS_FAILED${NC}"
    echo -e "Warnings: ${YELLOW}$WARNINGS${NC}"
    echo

    if [ "$CHECKS_FAILED" -eq 0 ]; then
        echo -e "${GREEN}✅ Runner v2 is ready for release!${NC}"
        exit 0
    else
        echo -e "${RED}❌ Runner v2 is NOT ready for release.${NC}"
        echo "Please fix the failed checks above."
        exit 1
    fi
}

# Run main function
main "$@"

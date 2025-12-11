#!/bin/bash
# Script to check which CI/CD workflows would be triggered based on changed files

echo "🔍 Checking which workflows would be triggered..."
echo ""

# Get list of changed files compared to main branch
if [ -n "$1" ]; then
    # Use provided commit/branch as base
    BASE="$1"
else
    # Default to origin/main
    BASE="origin/main"
fi

echo "Comparing against: $BASE"
echo ""

# Get changed files
CHANGED_FILES=$(git diff --name-only "$BASE"...HEAD 2>/dev/null || git status --porcelain | awk '{print $2}')

if [ -z "$CHANGED_FILES" ]; then
    echo "No changed files detected"
    exit 0
fi

echo "Changed files:"
echo "$CHANGED_FILES" | sed 's/^/  - /'
echo ""

# Check deploy.yml triggers
echo "📦 Deploy Workflow:"
API_CHANGED=false
RUNNER_CHANGED=false
WORKER_CHANGED=false
SHARED_CHANGED=false

for file in $CHANGED_FILES; do
    # API changes
    if [[ "$file" =~ ^backend/ ]] && ! [[ "$file" =~ ^backend/app/workers/ ]] && ! [[ "$file" =~ ^backend/app/tasks/ ]] && ! [[ "$file" =~ backend/Dockerfile.worker ]]; then
        API_CHANGED=true
    fi

    # Runner changes
    if [[ "$file" =~ ^runner/ ]] || [[ "$file" =~ ^shared/steps/ ]]; then
        RUNNER_CHANGED=true
    fi

    # Worker changes
    if [[ "$file" =~ ^backend/app/workers/ ]] || [[ "$file" =~ ^backend/app/tasks/ ]] || [[ "$file" == "backend/Dockerfile.worker" ]]; then
        WORKER_CHANGED=true
    fi

    # Shared changes
    if [[ "$file" == "requirements.txt" ]] || [[ "$file" == "pyproject.toml" ]] || [[ "$file" == "poetry.lock" ]] || [[ "$file" =~ ^docker-compose.*\.yml$ ]] || [[ "$file" == ".github/workflows/deploy.yml" ]]; then
        SHARED_CHANGED=true
    fi
done

if [ "$SHARED_CHANGED" = true ]; then
    echo "  ✅ All components would deploy (shared dependencies changed)"
else
    [ "$API_CHANGED" = true ] && echo "  ✅ API would deploy" || echo "  ⏭️  API would skip"
    [ "$RUNNER_CHANGED" = true ] && echo "  ✅ Runners would deploy" || echo "  ⏭️  Runners would skip"
    [ "$WORKER_CHANGED" = true ] && echo "  ✅ Workers would deploy" || echo "  ⏭️  Workers would skip"
fi

echo ""

# Check mypy.yml triggers
echo "🔍 Type Check Workflow:"
PYTHON_CHANGED=false
for file in $CHANGED_FILES; do
    if [[ "$file" =~ ^backend/.*\.py$ ]] || [[ "$file" == "requirements.txt" ]] || [[ "$file" == "pyproject.toml" ]] || [[ "$file" == "poetry.lock" ]] || [[ "$file" == "mypy.ini" ]] || [[ "$file" == ".github/workflows/mypy.yml" ]]; then
        PYTHON_CHANGED=true
        break
    fi
done
[ "$PYTHON_CHANGED" = true ] && echo "  ✅ Would run" || echo "  ⏭️  Would skip"

echo ""

# Check ci.yml triggers
echo "📝 Schema Validation Workflow:"
SCHEMA_CHANGED=false
for file in $CHANGED_FILES; do
    if [[ "$file" =~ ^shared/steps/ ]] || [[ "$file" == "backend/app/core/steps.py" ]] || [[ "$file" == "runner/validator.js" ]] || [[ "$file" =~ ^scripts/(gen-step-types\.ts|validate-steps\.js)$ ]]; then
        SCHEMA_CHANGED=true
        break
    fi
done
[ "$SCHEMA_CHANGED" = true ] && echo "  ✅ Would run" || echo "  ⏭️  Would skip"

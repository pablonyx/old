#!/bin/bash
set -e

echo "🔄 Regenerating artifacts..."
pnpm gen

echo "✅ Artifacts regenerated successfully"
echo "🛠️ Checking if generated files exist:"

# Check generated files
FILES_TO_CHECK=(
  "frontend/generated/commandTypes.ts"
  "frontend/generated/compile.ts"
  "frontend/generated/runnerEvents.ts"
  "backend/generated/command_models.py"
)

for FILE in "${FILES_TO_CHECK[@]}"; do
  if [ -f "$FILE" ]; then
    echo "  ✓ $FILE"
  else
    echo "  ❌ $FILE doesn't exist!"
    exit 1
  fi
done

echo "🔍 Validating import paths in Studio.tsx..."
if grep -q "import.*from '@generated/commandTypes'" frontend/src/features/studio/components/Studio.tsx; then
  echo "  ✓ Studio.tsx using correct @generated import path"
else
  echo "  ❌ Studio.tsx not using @generated import path!"
  exit 1
fi

echo "🔍 Validating import paths in RunSession.tsx..."
if grep -q "import { Action } from '@generated/commandTypes'" frontend/src/features/studio/context/RunSession.tsx; then
  echo "  ✓ RunSession.tsx using correct @generated import path"
else
  echo "  ❌ RunSession.tsx not using @generated import path!"
  exit 1
fi

echo "✅ Validation complete. All checks passed!"
echo ""
echo "🚀 Next steps:"
echo "1. Run DB migrations with: cd backend && alembic upgrade head"
echo "2. Start the stack with:"
echo "   - Backend: pnpm --filter backend dev"
echo "   - Frontend: pnpm --filter frontend dev"
echo "   - Runner: docker compose up runner"
echo "3. Open http://localhost:3000/studio, add a Click step, and run it"
echo "4. Hard-refresh to simulate session end, then check for S3 artifacts"
echo "5. Visit http://localhost:3000/runs/<session-id> to see logs replay"

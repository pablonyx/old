#!/bin/bash
# Update all workflows to use self-hosted runners

echo "🔄 Updating workflows to use self-hosted runners..."

# Find all workflow files
for workflow in .github/workflows/*.yml .github/workflows/*.yaml; do
    if [ -f "$workflow" ]; then
        echo "Updating: $workflow"
        # Replace runs-on values
        sed -i.bak 's/runs-on: ubuntu-latest/runs-on: self-hosted/g' "$workflow"
        sed -i.bak 's/runs-on: ubuntu-22.04/runs-on: self-hosted/g' "$workflow"
        sed -i.bak 's/runs-on: ubuntu-[0-9]\+\.[0-9]\+/runs-on: self-hosted/g' "$workflow"
    fi
done

echo "✅ Workflows updated!"
echo ""
echo "Changed files:"
git diff --name-only .github/workflows/

echo ""
echo "📝 Review the changes with: git diff .github/workflows/"
echo "💾 Commit when ready: git add .github/workflows/ && git commit -m 'Use self-hosted runners'"

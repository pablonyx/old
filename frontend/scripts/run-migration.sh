#!/bin/bash

# Print with color for better visibility
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[0;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

echo -e "${BLUE}Starting Frontend Migration Process...${NC}"
echo "This script will run all migration steps in the correct order."
echo

# Function to check if a command exists
command_exists() {
  command -v "$1" >/dev/null 2>&1
}

# Function to check if a directory exists
directory_exists() {
  [ -d "$1" ]
}

# Check for required tools
echo -e "${BLUE}Checking prerequisites...${NC}"
for cmd in node npm npx sed grep find; do
  if ! command_exists $cmd; then
    echo -e "${RED}Error: $cmd is not installed or not in PATH${NC}"
    exit 1
  fi
done

# Create directories if they don't exist
echo -e "${BLUE}Creating directory structure...${NC}"
mkdir -p src/shared/{api,hooks,models,context,ui}
mkdir -p src/features
mkdir -p docs

# Update imports to use shared UI components
echo -e "${BLUE}Updating imports to use shared components...${NC}"
./scripts/update-imports.sh
echo -e "${GREEN}✓ Imports updated${NC}"

# Migrate UI components if not already migrated
if [ ! -d "src/shared/ui/button" ]; then
  echo -e "${BLUE}Migrating UI components to shared...${NC}"
  # You would typically have a script to do this
  # ./scripts/migrate-ui-components.sh
  echo -e "${YELLOW}⚠ UI components migration needs to be done manually${NC}"
fi

# Migrate features one by one
echo -e "${BLUE}Migrating features...${NC}"

# Check if studio feature is migrated
if [ ! -d "src/features/studio" ]; then
  echo -e "${BLUE}Migrating Studio feature...${NC}"
  ./scripts/migrate-feature.sh studio src/components/studio
  echo -e "${GREEN}✓ Studio feature migrated${NC}"
else
  echo -e "${GREEN}✓ Studio feature already migrated${NC}"
fi

# Check if suites feature is migrated
if [ ! -d "src/features/suites" ]; then
  echo -e "${BLUE}Migrating Suites feature...${NC}"
  ./scripts/create-feature.sh suites
  echo -e "${YELLOW}⚠ Suites feature scaffold created, but needs manual completion${NC}"
else
  echo -e "${GREEN}✓ Suites feature already migrated${NC}"
fi

# Check if runs feature is migrated
if [ ! -d "src/features/runs" ]; then
  echo -e "${BLUE}Migrating Runs feature...${NC}"
  ./scripts/create-feature.sh runs
  echo -e "${YELLOW}⚠ Runs feature scaffold created, but needs manual completion${NC}"
else
  echo -e "${GREEN}✓ Runs feature already migrated${NC}"
fi

# Generate OpenAPI client
echo -e "${BLUE}Generating OpenAPI client...${NC}"
if [ -f "../docs/openapi.json" ]; then
  ./scripts/generate-api-client.sh
  echo -e "${GREEN}✓ API client generated${NC}"
else
  echo -e "${YELLOW}⚠ OpenAPI spec not found, skipping API client generation${NC}"
  echo "Run 'make openapi' in the backend directory to generate the OpenAPI spec"
fi

# Run type checking
echo -e "${BLUE}Running type checking...${NC}"
npx tsc --noEmit 2>typescript-errors.log
if [ $? -eq 0 ]; then
  echo -e "${GREEN}✓ TypeScript check passed${NC}"
else
  echo -e "${YELLOW}⚠ TypeScript errors detected, see typescript-errors.log${NC}"
fi

# Update MIGRATION_STATUS.md
echo -e "${BLUE}Updating migration status...${NC}"
# This would be a complex operation to update the markdown file
# For now, we'll just recommend manual updates
echo -e "${YELLOW}⚠ Please update MIGRATION_STATUS.md manually${NC}"

echo
echo -e "${GREEN}Migration process completed!${NC}"
echo "Next steps:"
echo "1. Check typescript-errors.log and fix any type errors"
echo "2. Update any remaining imports in page components"
echo "3. Complete any features that were only scaffolded"
echo "4. Run 'npm run lint' to check for ESLint errors"
echo "5. Update MIGRATION_STATUS.md with your progress"

# Make the script executable
chmod +x "$0"

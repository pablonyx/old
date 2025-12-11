#!/bin/bash

# Check if a component name is provided
if [ -z "$1" ]; then
  echo "Usage: ./migrate-ui-component.sh <component-name>"
  echo "Example: ./migrate-ui-component.sh button"
  exit 1
fi

COMPONENT_NAME=$1
SOURCE_DIR="src/components/ui"
TARGET_DIR="src/shared/ui"

# Check if source component exists
if [ ! -f "${SOURCE_DIR}/${COMPONENT_NAME}.tsx" ]; then
  echo "Error: Component '${COMPONENT_NAME}' not found in ${SOURCE_DIR}"
  exit 1
fi

# Create target directory if it doesn't exist
mkdir -p ${TARGET_DIR}

# Copy component to shared directory
echo "Copying ${COMPONENT_NAME}.tsx to ${TARGET_DIR}"
cp "${SOURCE_DIR}/${COMPONENT_NAME}.tsx" "${TARGET_DIR}/"

# Find and update imports in the component file
echo "Updating imports in the component file..."
sed -i '' 's#@/components/ui/#@shared/ui/#g' "${TARGET_DIR}/${COMPONENT_NAME}.tsx"

# Add export to shared/ui/index.ts if it doesn't exist
INDEX_FILE="${TARGET_DIR}/index.ts"
if [ ! -f "$INDEX_FILE" ]; then
  echo "Creating index.ts file..."
  touch "$INDEX_FILE"
fi

# Check if the component is already exported
if ! grep -q "export.*from.*\./${COMPONENT_NAME}" "$INDEX_FILE"; then
  echo "Adding export to index.ts..."
  echo "export * from \"./${COMPONENT_NAME}\";" >> "$INDEX_FILE"
fi

# Find all files that import the component
echo "Searching for files importing from @/components/ui/${COMPONENT_NAME}..."
GREP_RESULT=$(grep -r "from.*@/components/ui/${COMPONENT_NAME}" --include="*.tsx" --include="*.ts" src/)

# If there are matching files, print them
if [ -n "$GREP_RESULT" ]; then
  echo "The following files need to have imports updated:"
  echo "$GREP_RESULT"

  # Prompt for automatic update
  read -p "Do you want to automatically update all imports? (y/n): " CONFIRM
  if [[ $CONFIRM =~ ^[Yy]$ ]]; then
    # Find all TypeScript/TSX files and update imports
    find src -name "*.ts" -o -name "*.tsx" | xargs sed -i '' "s#from ['\"]@/components/ui/${COMPONENT_NAME}['\"]#from '@shared/ui/${COMPONENT_NAME}'#g"

    # Handle destructured imports
    find src -name "*.ts" -o -name "*.tsx" | xargs sed -i '' "s#from ['\"]@/components/ui/${COMPONENT_NAME}['\"]#from '@shared/ui/${COMPONENT_NAME}'#g"

    echo "Imports updated successfully!"
  else
    echo "Manual update required. Update the imports from @/components/ui/${COMPONENT_NAME} to @shared/ui/${COMPONENT_NAME}"
  fi
else
  echo "No files found importing this component directly."
fi

echo "Migration of ${COMPONENT_NAME} complete!"

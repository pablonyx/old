#!/bin/bash

# Check if a feature name is provided
if [ -z "$1" ]; then
  echo "Usage: ./migrate-feature.sh <feature-name> <source-dir>"
  echo "Example: ./migrate-feature.sh suites src/components/suites"
  exit 1
fi

if [ -z "$2" ]; then
  echo "Source directory is required"
  echo "Usage: ./migrate-feature.sh <feature-name> <source-dir>"
  echo "Example: ./migrate-feature.sh suites src/components/suites"
  exit 1
fi

FEATURE_NAME=$1
SOURCE_DIR=$2
TARGET_DIR="src/features/$FEATURE_NAME"

# Check if source directory exists
if [ ! -d "$SOURCE_DIR" ]; then
  echo "Error: Source directory '$SOURCE_DIR' not found"
  exit 1
fi

# Create feature directory structure using scaffold script
echo "Creating feature directory structure..."
./scripts/create-feature.sh "$FEATURE_NAME"

# Copy components to the feature directory
echo "Copying components to $TARGET_DIR/components/..."
mkdir -p "$TARGET_DIR/components"
cp -r "$SOURCE_DIR"/* "$TARGET_DIR/components/"

# Find and update imports in the component files
echo "Updating imports in component files..."
find "$TARGET_DIR/components" -name "*.tsx" -o -name "*.ts" | xargs sed -i '' 's#@/components/ui/#@shared/ui/#g'
find "$TARGET_DIR/components" -name "*.tsx" -o -name "*.ts" | xargs sed -i '' "s#from ['\"]../#from '@/features/$FEATURE_NAME/#g"

# Add exports to components/index.ts
echo "Adding exports to components/index.ts..."
COMPONENTS_INDEX="$TARGET_DIR/components/index.ts"

# Find all component files
for file in $(find "$TARGET_DIR/components" -name "*.tsx" -o -name "*.ts" -depth 1); do
  filename=$(basename "$file" | sed 's/\.[^.]*$//')
  if [ "$filename" != "index" ]; then
    # Check if the component is already exported
    if ! grep -q "export.*from.*\./$filename" "$COMPONENTS_INDEX"; then
      echo "export { default as $filename } from \"./$filename\";" >> "$COMPONENTS_INDEX"
    fi
  fi
done

# Update main feature index.ts to include any additional exports
echo "Updating main feature index.ts..."

# Find all files that import from the old feature location
echo "Searching for files importing from the old location..."
GREP_RESULT=$(grep -r "from.*$SOURCE_DIR" --include="*.tsx" --include="*.ts" src/)

# If there are matching files, print them
if [ -n "$GREP_RESULT" ]; then
  echo "The following files need to have imports updated:"
  echo "$GREP_RESULT"

  echo "Manual update required for these imports. Update the imports to use @features/$FEATURE_NAME/components"
fi

echo "Migration of $FEATURE_NAME feature complete!"
echo "Next steps:"
echo "1. Update imports in dependent files"
echo "2. Create API, models, and hooks for the feature"
echo "3. Test the feature to ensure it works correctly"

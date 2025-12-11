#!/bin/bash

# Define paths
OPENAPI_JSON_PATH="../docs/openapi.json"
OUTPUT_DIR="src/generated"
SHARED_API_BARREL="src/shared/api/generated/index.ts"

# Check if openapi.json exists
if [ ! -f "$OPENAPI_JSON_PATH" ]; then
  echo "Error: openapi.json not found at $OPENAPI_JSON_PATH"
  echo "Run 'make openapi' in the backend directory first"
  exit 1
fi

# Install openapi-generator-cli if not installed
if ! command -v openapi-generator-cli &> /dev/null; then
  echo "openapi-generator-cli not found, installing..."
  npm install @openapitools/openapi-generator-cli -g
fi

# Clean output directory if it exists
if [ -d "$OUTPUT_DIR" ]; then
  echo "Cleaning existing generated code..."
  rm -rf "$OUTPUT_DIR"
fi

# Create output directory
mkdir -p "$OUTPUT_DIR"

# Generate client code
echo "Generating TypeScript client from OpenAPI schema..."
openapi-generator-cli generate \
  -i "$OPENAPI_JSON_PATH" \
  -g typescript-fetch \
  -o "$OUTPUT_DIR" \
  --additional-properties=supportsES6=true,typescriptThreePlus=true,withInterfaces=true

# Create directory for shared/api/generated if it doesn't exist
mkdir -p "$(dirname "$SHARED_API_BARREL")"

# Create barrel file to re-export types
echo "Creating barrel file for generated APIs..."
echo "// Re-export generated API types for easy imports
export * from '../../../generated';
export * from '../../../generated/apis';
export * from '../../../generated/models';
" > "$SHARED_API_BARREL"

# Fix imports in generated files to use absolute paths
echo "Fixing imports in generated files..."
# sed -i 's/from "\.\//from "@\/generated\//g' "$OUTPUT_DIR/apis/index.ts"
# sed -i 's/from "\.\//from "@\/generated\//g' "$OUTPUT_DIR/models/index.ts"

echo "API client generation complete!"
echo "Generated code is in $OUTPUT_DIR"
echo "API types can be imported from @/shared/api/generated"
echo ""
echo "Example usage:"
echo "import { Configuration, DefaultApi } from '@/shared/api/generated';"
echo "import { http } from '@/shared/api/http';"
echo ""
echo "const config = new Configuration({basePath: http.defaults.baseURL});"
echo "const api = new DefaultApi(config, undefined, http);"

# Make the script executable
chmod +x "$0"

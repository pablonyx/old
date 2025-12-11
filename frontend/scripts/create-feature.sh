#!/bin/bash

# Check if a feature name is provided
if [ -z "$1" ]; then
  echo "Usage: ./create-feature.sh <feature-name>"
  exit 1
fi

FEATURE_NAME=$1
FEATURE_DIR="src/features/$FEATURE_NAME"
FEATURE_NAME_CAPITALIZED="$(tr '[:lower:]' '[:upper:]' <<< ${FEATURE_NAME:0:1})${FEATURE_NAME:1}"

# Create feature directories
mkdir -p $FEATURE_DIR/{api,models,hooks,context,components,lib}

# Create barrel files
touch $FEATURE_DIR/index.ts
touch $FEATURE_DIR/api/index.ts
touch $FEATURE_DIR/models/index.ts
touch $FEATURE_DIR/hooks/index.ts
touch $FEATURE_DIR/components/index.ts

# Add content to main barrel file
cat > $FEATURE_DIR/index.ts << EOF
// Export components
export * from './components';

// Export hooks
export * from './hooks';

// Export models
export * from './models';

// Export API
export * from './api';
EOF

# Add content to API barrel file
cat > $FEATURE_DIR/api/index.ts << EOF
import { http } from '@/shared/api/http';

// Define API endpoints for the $FEATURE_NAME feature

export const exampleEndpoint = async () => {
  return http.get(\`/api/v1/$FEATURE_NAME\`);
};
EOF

# Add content to models barrel file
cat > $FEATURE_DIR/models/index.ts << EOF
import { z } from 'zod';

// Define Zod schemas for the $FEATURE_NAME feature
export const ${FEATURE_NAME}Schema = z.object({
  id: z.number(),
  name: z.string(),
  // Add more fields as needed
});

export type ${FEATURE_NAME_CAPITALIZED} = z.infer<typeof ${FEATURE_NAME}Schema>;
EOF

# Add content to hooks barrel file
cat > $FEATURE_DIR/hooks/index.ts << EOF
import { useQuery } from '@tanstack/react-query';
import { exampleEndpoint } from '../api';

// Define hooks for the $FEATURE_NAME feature
export const use${FEATURE_NAME_CAPITALIZED}List = () => {
  return useQuery({
    queryKey: ['${FEATURE_NAME}'],
    queryFn: exampleEndpoint,
  });
};
EOF

# Add content to components barrel file
cat > $FEATURE_DIR/components/index.ts << EOF
// Export all components for the $FEATURE_NAME feature
EOF

echo "Feature $FEATURE_NAME scaffolded successfully in $FEATURE_DIR"

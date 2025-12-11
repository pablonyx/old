#!/bin/bash

# This script updates import paths across the codebase to use the new structure
# It's designed to be run after components have been migrated to shared/ui

echo "Updating import paths across the codebase..."

# Update UI component imports from @/components/ui to @shared/ui
echo "Updating UI component imports..."
find src -name "*.ts" -o -name "*.tsx" | xargs sed -i '' 's#from "@/components/ui/#from "@shared/ui/#g'
find src -name "*.ts" -o -name "*.tsx" | xargs sed -i '' "s#from '@/components/ui/#from '@shared/ui/#g"

# Update feature imports
echo "Updating feature imports..."
# Example for a feature that has been migrated (e.g., studio)
find src -name "*.ts" -o -name "*.tsx" | xargs sed -i '' 's#from "@/components/studio/#from "@features/studio/components/#g'
find src -name "*.ts" -o -name "*.tsx" | xargs sed -i '' "s#from '@/components/studio/#from '@features/studio/components/#g"

# Update shared hooks imports
echo "Updating shared hooks imports..."
find src -name "*.ts" -o -name "*.tsx" | xargs sed -i '' 's#from "@/lib/hooks#from "@shared/hooks#g'
find src -name "*.ts" -o -name "*.tsx" | xargs sed -i '' "s#from '@/lib/hooks#from '@shared/hooks#g"

# Update API imports
echo "Updating API imports..."
find src -name "*.ts" -o -name "*.tsx" | xargs sed -i '' 's#from "@/lib/api#from "@shared/api#g'
find src -name "*.ts" -o -name "*.tsx" | xargs sed -i '' "s#from '@/lib/api#from '@shared/api#g"

echo "Import paths updated. Now run 'npx tsc --noEmit' to check for any type errors."

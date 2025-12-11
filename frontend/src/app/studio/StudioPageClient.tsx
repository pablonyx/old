'use client';

import { StudioWithContext } from '@/features/studio/components';

interface StudioPageClientProps {
  startUrl: string | null;
  testSlug: string;
  initialDraftSteps: any[];
  initialAuthSteps: any[];
  authModule?: any;
}

export default function StudioPageClient({
  startUrl,
  testSlug,
  initialDraftSteps,
  initialAuthSteps,
  authModule,
}: StudioPageClientProps) {
  return (
    <StudioWithContext
      slug={testSlug}
      startUrl={startUrl}
      initialDraftSteps={initialDraftSteps}
      initialAuthSteps={initialAuthSteps}
      authModule={authModule}
    />
  );
}

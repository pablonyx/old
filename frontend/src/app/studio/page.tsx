'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import { StudioWithContext } from '@/features/studio/components';

// Move the hook into a child component that will only run in the browser
function StudioPageContent() {
  const searchParams = useSearchParams();
  const startUrl = searchParams?.get('url');
  return <StudioWithContext startUrl={startUrl} />;
}

export default function StudioPage() {
  // Wrapping in Suspense satisfies Next's CSR-bailout requirement
  return (
    <Suspense fallback={null}>
      <StudioPageContent />
    </Suspense>
  );
}

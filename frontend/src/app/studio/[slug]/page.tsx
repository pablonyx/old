import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { getCurrentUserServer, getDraftStepsServer, getAuthStepsServer } from '@/lib/ssApi';
import StudioPageClient from '../StudioPageClient';
import { BasicLoader } from '@/shared/ui/loader';

interface StudioPageWithSlugProps {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ [key: string]: string | undefined }>;
}

// Server component that fetches initial data for specific test
export default async function StudioPageWithSlug({
  params,
  searchParams
}: StudioPageWithSlugProps) {
  const { slug } = await params;
  const searchParamsData = await searchParams;
  const startUrl = searchParamsData.url || null;

  // Check authentication
  const session = await getCurrentUserServer();
  if (!session.user?.id) {
    redirect('/login');
  }

  // Fetch initial data in parallel
  const [draftSteps, authStepsData] = await Promise.all([
    getDraftStepsServer(slug),
    getAuthStepsServer(slug)
  ]);

  // Extract steps and auth module from the response
  const authSteps = Array.isArray(authStepsData) ? authStepsData : authStepsData.steps || [];
  const authModule = !Array.isArray(authStepsData) ? authStepsData.authModule : null;

  return (
    <Suspense fallback={
      <div className="h-screen bg-gray-50 flex items-center justify-center">
        <div className="text-center">
          <BasicLoader />
        </div>
      </div>
    }>
      <StudioPageClient
        startUrl={startUrl}
        testSlug={slug}
        initialDraftSteps={draftSteps}
        initialAuthSteps={authSteps}
        authModule={authModule}
      />
    </Suspense>
  );
}

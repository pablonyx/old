'use client';

import { useParams } from 'next/navigation';
import { DashboardLayout } from '@/shared/ui/dashboard-layout';
import { SuiteDetail } from '@/features/suites/components';
import { useSuite } from '@/features/suites/hooks';
import { useTests } from '@/features/tests/hooks';
import { Skeleton } from '@/shared/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { ListFilter, Sparkles, BarChart2, GitBranch, Globe, Variable, AlertCircle } from 'lucide-react';

function SuiteDetailSkeleton() {
  return (
    <div className="space-y-6">
      {/* Header skeleton */}
      <div className="flex items-center justify-between">
        <div className="space-y-2">
          <Skeleton className="h-12 mt-1 w-64" />
          {/* <Skeleton className="h-4 w-96" /> */}
        </div>
        <div className="flex gap-2">
          <Skeleton className="h-10 w-32" />
          <Skeleton className="h-10 w-24" />
          <Skeleton className="h-10 w-24" />
        </div>
      </div>

      {/* Tabs skeleton */}
      <Tabs defaultValue="tests" className="mt-6">
        <TabsList className="gap-6 rounded-none border-b border-neutral-200 bg-transparent p-0">
          <TabsTrigger value="tests" className="rounded-none !shadow-none px-0 py-2 text-sm font-medium text-neutral-700 data-[state=active]:border-b-2 data-[state=active]:border-blue-600 data-[state=active]:text-neutral-900 data-[state=active]:bg-transparent">
            <ListFilter className="mr-2 h-4 w-4" />
            Tests
          </TabsTrigger>
          <TabsTrigger value="provisional" className="rounded-none !shadow-none px-0 py-2 text-sm font-medium text-neutral-700">
            <Sparkles className="mr-2 h-4 w-4" />
            Provisional
          </TabsTrigger>
          <TabsTrigger value="results" className="rounded-none !shadow-none px-0 py-2 text-sm font-medium text-neutral-700">
            <BarChart2 className="mr-2 h-4 w-4" />
            Runs
          </TabsTrigger>
          <TabsTrigger value="dependencies" className="rounded-none !shadow-none px-0 py-2 text-sm font-medium text-neutral-700">
            <GitBranch className="mr-2 h-4 w-4" />
            Dependencies
          </TabsTrigger>
          <TabsTrigger value="browser-settings" className="rounded-none !shadow-none px-0 py-2 text-sm font-medium text-neutral-700">
            <Globe className="mr-2 h-4 w-4" />
            Browser Settings
          </TabsTrigger>
          <TabsTrigger value="variables" className="rounded-none !shadow-none px-0 py-2 text-sm font-medium text-neutral-700">
            <Variable className="mr-2 h-4 w-4" />
            Variables
          </TabsTrigger>
        </TabsList>

        <TabsContent value="tests" className="mt-4">

          {/* Test list skeleton */}
          <div className="space-y-1">
            {[1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="flex items-center justify-between p-4 border border-neutral-200 rounded-lg">
                <div className="flex items-center gap-4">
                  <Skeleton className="h-5 w-5 rounded" />
                  <div className="space-y-2">
                    <Skeleton className="h-5 w-48" />
                    <Skeleton className="h-4 w-64" />
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Skeleton className="h-6 w-16 rounded-full" />
                  <Skeleton className="h-8 w-8 rounded" />
                  <Skeleton className="h-8 w-8 rounded" />
                </div>
              </div>
            ))}
          </div>

        </TabsContent>
      </Tabs>
    </div>
  );
}

export default function SuiteDetailPage() {
  const params = useParams();
  const suiteId = Number(params?.slug);

  // Fetch suite data
  const {
    data: suite,
    isLoading: suiteLoading,
    error: suiteError,
    refetch: refetchSuite
  } = useSuite(suiteId, !isNaN(suiteId));

  // Fetch tests data
  const {
    data: tests = [],
    isLoading: testsLoading,
    error: testsError,
    refetch: refetchTests
  } = useTests({ suite_id: suiteId });

  // Combined loading and error states
  const isLoading = suiteLoading || testsLoading;
  const error = suiteError || testsError;

  // Handle refetch for both suite and tests
  const handleRefetch = async () => {
    await Promise.all([refetchSuite(), refetchTests()]);
  };

  // Handle errors
  if (error) {
    return (
      <DashboardLayout
        breadcrumbs={[
          { label: 'Test Suites', href: '/suites' },
          { label: 'Error' }
        ]}
      >
        <div className="p-8 text-center text-red-500">
          <AlertCircle className="mx-auto mb-2 h-8 w-8" />
          <p>Error loading suite: {error instanceof Error ? error.message : String(error)}</p>
        </div>
      </DashboardLayout>
    );
  }

  // Show loading state until both suite and tests are loaded
  if (isLoading || !suite) {
    return (
      <DashboardLayout
        breadcrumbs={[
          { label: 'Test Suites', href: '/suites' },
          { label: 'Loading...' }
        ]}
      >
        <SuiteDetailSkeleton />
      </DashboardLayout>
    );
  }

  // All data loaded - render the detail view
  return (
    <DashboardLayout
      breadcrumbs={[
        { label: 'Test Suites', href: '/suites' },
        { label: suite.name }
      ]}
    >
      <SuiteDetail id={suiteId} suite={suite} tests={tests} onRefetch={handleRefetch} />
    </DashboardLayout>
  );
}

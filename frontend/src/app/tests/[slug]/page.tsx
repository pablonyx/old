'use client';

import { useParams, useRouter } from 'next/navigation';
import { Play, Edit, MoreHorizontal, Clock, CheckCircle2, XCircle, AlertCircle, Calendar, Activity, Globe, Layers } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { useTest, useRunTest } from '@/features/tests/hooks';
import { useTestRuns } from '@/features/results/hooks';
import { formatDistanceToNow } from 'date-fns';
import { ProfessionalStepsSection } from '@/features/tests/components/ProfessionalStepsSection';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '@/shared/ui/dropdown-menu';
import { Badge } from '@/shared/ui/badge';
import { Separator } from '@/shared/ui/separator';
import { DashboardLayout } from '@/shared/ui/dashboard-layout';

export default function TestDetailPage() {
  const { slug } = useParams();
  const router = useRouter();
  const { data: testData, isLoading } = useTest(slug as string);
  const { data: runsData } = useTestRuns(slug as string, { limit: 10 });
  const runTestMutation = useRunTest();

  const handleRunTest = () => {
    if (testData?.test?.id) {
      runTestMutation.mutate({
        testId: Number(testData.test.id),
        payload: { trigger: 'manual' }
      });
    }
  };

  const handleStepClick = (stepIndex: number) => {
    if (testData?.test?.slug) {
      router.push(`/studio/${testData.test.slug}?step=${stepIndex}`);
    }
  };

  if (isLoading) {
    return (
      <DashboardLayout breadcrumbs={[{ label: 'Suites', href: '/suites' }, { label: '...' }]}>
        <div className="space-y-6">
          {/* Header Skeleton */}
          <div className="flex items-start justify-between">
            <div>
              <div className="flex items-center gap-3 mb-2">
                <div className="h-8 w-64 bg-gray-200 rounded animate-pulse" />
                <div className="h-6 w-24 bg-gray-200 rounded animate-pulse" />
              </div>
              <div className="flex items-center gap-4">
                <div className="h-4 w-32 bg-gray-200 rounded animate-pulse" />
                <div className="h-4 w-24 bg-gray-200 rounded animate-pulse" />
                <div className="h-4 w-40 bg-gray-200 rounded animate-pulse" />
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="h-9 w-24 bg-gray-200 rounded animate-pulse" />
              <div className="h-9 w-20 bg-gray-200 rounded animate-pulse" />
              <div className="h-9 w-9 bg-gray-200 rounded animate-pulse" />
            </div>
          </div>

          {/* Metrics Row Skeleton */}
          <div className="grid grid-cols-3 gap-4 pb-4 border-b border-gray-200">
            {[1, 2, 3].map((i) => (
              <div key={i}>
                <div className="flex items-center gap-2 mb-1">
                  <div className="h-3.5 w-3.5 bg-gray-200 rounded animate-pulse" />
                  <div className="h-4 w-20 bg-gray-200 rounded animate-pulse" />
                </div>
                <div className="h-8 w-16 bg-gray-200 rounded animate-pulse mt-1" />
                <div className="h-3 w-24 bg-gray-200 rounded animate-pulse mt-2" />
              </div>
            ))}
          </div>

          {/* Main Content Grid Skeleton */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Steps Section Skeleton */}
            <div className="lg:col-span-2">
              <div className="border border-gray-200 rounded-lg bg-white">
                <div className="px-6 py-4 border-b border-gray-200">
                  <div className="h-6 w-24 bg-gray-200 rounded animate-pulse" />
                </div>
                <div className="p-6 space-y-3">
                  {[1, 2, 3, 4].map((i) => (
                    <div key={i} className="flex items-start gap-3 p-4 border border-gray-200 rounded-lg">
                      <div className="h-8 w-8 bg-gray-200 rounded animate-pulse flex-shrink-0" />
                      <div className="flex-1 space-y-2">
                        <div className="h-5 w-32 bg-gray-200 rounded animate-pulse" />
                        <div className="h-4 w-full max-w-md bg-gray-200 rounded animate-pulse" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Sidebar Skeleton */}
            <div className="space-y-6">
              {/* Recent Runs Skeleton */}
              <div className="border border-gray-200 rounded-lg bg-white">
                <div className="px-6 py-4 border-b border-gray-200">
                  <div className="h-6 w-28 bg-gray-200 rounded animate-pulse" />
                </div>
                <div className="p-6 space-y-3">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="flex items-start gap-3 p-3 rounded-lg border border-gray-200">
                      <div className="h-4 w-4 bg-gray-200 rounded-full animate-pulse flex-shrink-0 mt-0.5" />
                      <div className="flex-1 space-y-2">
                        <div className="flex items-center gap-2">
                          <div className="h-4 w-16 bg-gray-200 rounded animate-pulse" />
                          <div className="h-4 w-24 bg-gray-200 rounded animate-pulse" />
                        </div>
                        <div className="h-3 w-full bg-gray-200 rounded animate-pulse" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Test Information Skeleton */}
              <div className="border border-gray-200 rounded-lg bg-white">
                <div className="px-6 py-4 border-b border-gray-200">
                  <div className="h-6 w-24 bg-gray-200 rounded animate-pulse" />
                </div>
                <div className="p-6 space-y-4">
                  {[1, 2, 3].map((i) => (
                    <div key={i}>
                      <div className="h-4 w-16 bg-gray-200 rounded animate-pulse mb-1" />
                      <div className="h-4 w-24 bg-gray-200 rounded animate-pulse" />
                      {i < 3 && <div className="h-px bg-gray-200 mt-3" />}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  if (!testData?.test) {
    return (
      <DashboardLayout breadcrumbs={[{ label: 'Suites', href: '/suites' }, { label: 'Test not found' }]}>
        <div className="flex items-center justify-center h-64">
          <div className="text-center">
            <AlertCircle className="h-12 w-12 text-gray-400 mx-auto mb-4" />
            <div className="text-gray-600 font-medium">Test not found</div>
            <Button
              variant="outline"
              size="sm"
              className="mt-4"
              onClick={() => router.push('/suites')}
            >
              Back to Suites
            </Button>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  const test = testData.test;
  const steps = testData.steps || [];
  const runs = runsData || [];

  // Calculate metrics
  const successCount = runs.filter((run: any) => run.status === 'passed').length;
  const failedCount = runs.filter((run: any) => run.status === 'failed').length;
  const successRate = runs.length > 0 ? Math.round((successCount / runs.length) * 100) : null;
  const avgDuration = runs.length > 0
    ? Math.round(runs.reduce((sum: number, run: any) => sum + (parseInt(run.duration || '0')), 0) / runs.length / 1000)
    : null;

  const getStatusIcon = (status?: string) => {
    switch (status) {
      case 'passed':
      case 'success':
        return <CheckCircle2 className="h-4 w-4 text-green-600" />;
      case 'failed':
        return <XCircle className="h-4 w-4 text-red-600" />;
      case 'flaky':
        return <AlertCircle className="h-4 w-4 text-amber-600" />;
      default:
        return <Clock className="h-4 w-4 text-gray-400" />;
    }
  };

  const getModuleBadge = () => {
    if (test.is_auth_module) return <Badge variant="secondary" className="bg-purple-100 text-purple-700">Auth Module</Badge>;
    if (test.is_step_module) return <Badge variant="secondary" className="bg-blue-100 text-blue-700">Step Module</Badge>;
    if (test.is_setup_module) return <Badge variant="secondary" className="bg-green-100 text-green-700">Setup Module</Badge>;
    if (test.is_teardown_module) return <Badge variant="secondary" className="bg-orange-100 text-orange-700">Teardown Module</Badge>;
    return null;
  };

  // Build breadcrumbs
  const breadcrumbs: Array<{ label: string; href?: string }> = [
    { label: 'Suites', href: '/suites' }
  ];

  if (test.suite_id) {
    breadcrumbs.push({
      label: test.suite_name || 'Suite',
      href: `/suites/${test.suite_slug || test.suite_id}`
    });
  }

  breadcrumbs.push({ label: test.name });

  return (
    <DashboardLayout breadcrumbs={breadcrumbs}>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <h1 className="text-2xl font-semibold text-gray-900">{test.name}</h1>
              {getModuleBadge()}
            </div>
            <div className="flex items-center gap-4 text-sm text-gray-600">
              <div className="flex items-center gap-1">
                <Globe className="h-3.5 w-3.5" />
                <span>{test.base_url?.url || 'No URL configured'}</span>
              </div>
              <div className="flex items-center gap-1">
                <Layers className="h-3.5 w-3.5" />
                <span>{steps.length} step{steps.length !== 1 ? 's' : ''}</span>
              </div>
              {test.last_run_at && (
                <div className="flex items-center gap-1.5">
                  {getStatusIcon(test.status)}
                  <span>Last run {formatDistanceToNow(new Date(test.last_run_at))} ago</span>
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              onClick={handleRunTest}
              disabled={runTestMutation.isPending}
              size="sm"
            >
              <Play className="h-4 w-4 mr-2" />
              Run Test
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={() => router.push(`/studio/${test.slug}`)}
            >
              <Edit className="h-4 w-4 mr-2" />
              Edit
            </Button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="h-9 w-9 p-0">
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => router.push(`/studio/${test.slug}`)}>
                  Open in Studio
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => router.push(`/results/test-runs?testId=${test.id}`)}>
                  View All Runs
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="text-red-600">
                  Delete Test
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* Metrics Row */}
        <div className="grid grid-cols-3 gap-4 pb-4 border-b border-gray-200">
          <div>
            <div className="flex items-center gap-2 text-sm text-gray-600 mb-1">
              <Activity className="h-3.5 w-3.5" />
              <span>Success Rate</span>
            </div>
            <div className="text-2xl font-semibold text-gray-900">
              {successRate !== null ? `${successRate}%` : 'N/A'}
            </div>
            {runs.length > 0 && (
              <div className="text-xs text-gray-500 mt-1">
                {successCount} passed, {failedCount} failed
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center gap-2 text-sm text-gray-600 mb-1">
              <Clock className="h-3.5 w-3.5" />
              <span>Avg Duration</span>
            </div>
            <div className="text-2xl font-semibold text-gray-900">
              {avgDuration !== null ? `${avgDuration}s` : 'N/A'}
            </div>
            <div className="text-xs text-gray-500 mt-1">
              per test run
            </div>
          </div>

          <div>
            <div className="flex items-center gap-2 text-sm text-gray-600 mb-1">
              <Calendar className="h-3.5 w-3.5" />
              <span>Total Runs</span>
            </div>
            <div className="text-2xl font-semibold text-gray-900">
              {test.runCount || runs.length || 0}
            </div>
            <div className="text-xs text-gray-500 mt-1">
              all time
            </div>
          </div>
        </div>

        {/* Main Content Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Steps Section - Main Content */}
          <div className="lg:col-span-2">
            <div className="border border-gray-200 rounded-lg bg-white">
              <div className="px-6 py-4 border-b border-gray-200">
                <h2 className="text-lg font-semibold text-gray-900">Test Steps</h2>
              </div>
              <div className="p-6">
                <ProfessionalStepsSection
                  steps={steps}
                  onStepClick={handleStepClick}
                />
              </div>
            </div>
          </div>

          {/* Sidebar */}
          <div className="space-y-6">
            {/* Recent Runs */}
            <div className="border border-gray-200 rounded-lg bg-white">
              <div className="px-6 py-4 border-b border-gray-200">
                <h3 className="text-lg font-semibold text-gray-900">Recent Runs</h3>
              </div>
              <div className="p-6">
                {runs.length > 0 ? (
                  <div className="space-y-3">
                    {runs.slice(0, 5).map((run: any) => (
                      <div
                        key={run.id}
                        className="flex items-start gap-3 p-3 rounded-lg hover:bg-gray-50 cursor-pointer transition-colors border border-gray-200"
                        onClick={() => router.push(`/results/test-runs/${run.id}`)}
                      >
                        <div className="flex-shrink-0 mt-0.5">
                          {getStatusIcon(run.status)}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 text-sm">
                            <span className="font-medium text-gray-900">
                              {run.status === 'passed' ? 'Passed' : run.status === 'failed' ? 'Failed' : run.status}
                            </span>
                            <span className="text-gray-500">
                              {formatDistanceToNow(new Date(run.created_at))} ago
                            </span>
                          </div>
                          {run.error && (
                            <p className="text-xs text-gray-600 mt-1 truncate">
                              {run.error}
                            </p>
                          )}
                          {run.duration && (
                            <p className="text-xs text-gray-500 mt-1">
                              Duration: {(parseInt(run.duration) / 1000).toFixed(1)}s
                            </p>
                          )}
                        </div>
                      </div>
                    ))}
                    {runs.length > 5 && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="w-full mt-2"
                        onClick={() => router.push(`/results/test-runs?testId=${test.id}`)}
                      >
                        View all {runs.length} runs
                      </Button>
                    )}
                  </div>
                ) : (
                  <div className="text-center py-8 text-gray-500">
                    <Clock className="h-8 w-8 text-gray-300 mx-auto mb-2" />
                    <p className="text-sm">No runs yet</p>
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-3"
                      onClick={handleRunTest}
                    >
                      Run First Test
                    </Button>
                  </div>
                )}
              </div>
            </div>

            {/* Test Information */}
            <div className="border border-gray-200 rounded-lg bg-white">
              <div className="px-6 py-4 border-b border-gray-200">
                <h3 className="text-lg font-semibold text-gray-900">Information</h3>
              </div>
              <div className="p-6">
                <dl className="space-y-3">
                  <div>
                    <dt className="text-sm font-medium text-gray-600">Created</dt>
                    <dd className="text-sm text-gray-900 mt-1">
                      {test.created_at ? formatDistanceToNow(new Date(test.created_at)) + ' ago' : 'Unknown'}
                    </dd>
                  </div>
                  <Separator />
                  <div>
                    <dt className="text-sm font-medium text-gray-600">Updated</dt>
                    <dd className="text-sm text-gray-900 mt-1">
                      {test.updated_at ? formatDistanceToNow(new Date(test.updated_at)) + ' ago' : 'Unknown'}
                    </dd>
                  </div>
                  {test.tags && test.tags.length > 0 && (
                    <>
                      <Separator />
                      <div>
                        <dt className="text-sm font-medium text-gray-600 mb-2">Tags</dt>
                        <dd className="flex flex-wrap gap-1">
                          {test.tags.map((tag: string) => (
                            <Badge key={tag} variant="secondary" className="text-xs">
                              {tag}
                            </Badge>
                          ))}
                        </dd>
                      </div>
                    </>
                  )}
                  {test.description && (
                    <>
                      <Separator />
                      <div>
                        <dt className="text-sm font-medium text-gray-600 mb-1">Description</dt>
                        <dd className="text-sm text-gray-900">{test.description}</dd>
                      </div>
                    </>
                  )}
                </dl>
              </div>
            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}

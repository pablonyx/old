'use client';

import React from 'react';
import { CompactSuiteRunDetail } from './CompactSuiteRunDetail';

interface SuiteRunDetailPageProps {
  suiteId: number;
  suiteRunId: string;
}

export function SuiteRunDetailPage({ suiteId, suiteRunId }: SuiteRunDetailPageProps) {
  // Use the new compact component
  return <CompactSuiteRunDetail suiteId={suiteId} suiteRunId={suiteRunId} />;
}

// Original implementation preserved below for reference
import { useRouter } from 'next/navigation';
import { DashboardLayout } from '@/shared/ui/dashboard-layout';
import { Button } from '@/shared/ui/button';
import { useSuiteRunDetail, useRunsForSuiteRun } from '../hooks';
import { formatDuration } from '@/shared/utils';
import Link from 'next/link';
import {
  CheckCircle,
  XCircle,
  AlertCircle,
  Play,
  FileText,
  Clock,
} from 'lucide-react';
import { BasicLoader } from '@/shared/ui/loader';

export function SuiteRunDetailPageLegacy({ suiteId, suiteRunId }: SuiteRunDetailPageProps) {
  const router = useRouter();
  const { data: suiteRun, isLoading: isLoadingSuiteRun } = useSuiteRunDetail(suiteId, suiteRunId);
  const { data: testRuns = [], isLoading: isLoadingRuns } = useRunsForSuiteRun(suiteId, suiteRunId);

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'completed':
        return <CheckCircle className="h-4 w-4 text-green-600" />;
      case 'failed':
      case 'aborted':
        return <XCircle className="h-4 w-4 text-red-600" />;
      case 'running':
        return <BasicLoader size={16} className="text-blue-600" />;
      case 'queued':
        return <Clock className="h-4 w-4 text-yellow-600" />;
      default:
        return <AlertCircle className="h-4 w-4 text-gray-600" />;
    }
  };

  const getStatusBadge = (status: string) => {
    const statusStyles = {
      completed: 'bg-green-100 text-green-800',
      failed: 'bg-red-100 text-red-800',
      aborted: 'bg-red-100 text-red-800',
      running: 'bg-blue-100 text-blue-800',
      queued: 'bg-yellow-100 text-yellow-800',
    };

    return (
      <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium ${statusStyles[status as keyof typeof statusStyles] || 'bg-gray-100 text-gray-800'}`}>
        {getStatusIcon(status)}
        {status}
      </span>
    );
  };

  const formatDate = (date: Date | string | null | undefined) => {
    if (!date) return '-';
    const dateObj = typeof date === 'string' ? new Date(date) : date;
    return dateObj.toLocaleString();
  };

  if (isLoadingSuiteRun || isLoadingRuns) {
    return (
      <DashboardLayout title="Suite Run Details">
        <div className="flex justify-center py-8">
          <BasicLoader size={32} />
        </div>
      </DashboardLayout>
    );
  }

  if (!suiteRun) {
    return (
      <DashboardLayout title="Suite Run Details">
        <div className="text-center py-8">
          <p className="text-gray-500">Suite run not found</p>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout
      noPadding
      breadcrumbs={[
        { label: 'Results', href: '/results' },
        { label: 'Suite Runs', href: '/results?type=suite' },
        { label: `Suite Run ${suiteRunId.substring(0, 8)}` }
      ]}
    >
      {/* Full height container */}
      <div className="h-[calc(100vh-3rem-3rem)] flex flex-col overflow-hidden">
        {/* Header - Fixed height */}
        <div className="bg-white border-b px-6 py-4 flex-shrink-0">
          <div className="flex items-start justify-between">
            <div>
              <h1 className="text-lg font-semibold text-gray-900">
                Suite {suiteRun.suite_id} - Run #{suiteRunId.substring(0, 8)}
              </h1>
              <div className="flex items-center gap-4 mt-2">
                {getStatusBadge(suiteRun.status)}
                <span className="text-sm text-gray-500">
                  {suiteRun.total_tests || 0} tests • {formatDuration(suiteRun.duration_ms)}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => router.push(`/suites/${suiteRun.suite_id}`)}
              >
                View Suite Definition
              </Button>
              {(suiteRun.status === 'completed' || suiteRun.status === 'failed') && (
                <Button size="sm" variant="default">
                  <Play className="mr-2 h-3 w-3" />
                  Re-run Suite
                </Button>
              )}
            </div>
          </div>
        </div>

        {/* Content area - scrollable */}
        <div className="flex-1 overflow-y-auto px-6 py-4">
          <div className="space-y-6">
            {/* Suite Stats Summary */}
            <div className="bg-gray-50 rounded-lg p-6">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
                <div>
                  <p className="text-sm text-gray-500">Total Tests</p>
                  <p className="text-2xl font-semibold text-gray-900">{suiteRun.total_tests || 0}</p>
                </div>
                <div>
                  <p className="text-sm text-gray-500">Passed</p>
                  <p className="text-2xl font-semibold text-green-600">{suiteRun.passed_tests || 0}</p>
                </div>
                <div>
                  <p className="text-sm text-gray-500">Failed</p>
                  <p className="text-2xl font-semibold text-red-600">{suiteRun.failed_tests || 0}</p>
                </div>
                <div>
                  <p className="text-sm text-gray-500">Success Rate</p>
                  <p className="text-2xl font-semibold text-gray-900">
                    {suiteRun.total_tests > 0
                      ? Math.round((suiteRun.passed_tests || 0) / suiteRun.total_tests * 100)
                      : 0}%
                  </p>
                </div>
              </div>

              {/* Progress bar */}
              {suiteRun.total_tests > 0 && (
                <div className="mt-6">
                  <div className="w-full bg-gray-200 rounded-full h-2">
                    <div
                      className="bg-green-500 h-2 rounded-full transition-all duration-300"
                      style={{ width: `${(suiteRun.passed_tests || 0) / suiteRun.total_tests * 100}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Timing info */}
              <div className="grid grid-cols-2 gap-4 mt-6 pt-6 border-t border-gray-200">
                <div>
                  <p className="text-sm text-gray-500">Started</p>
                  <p className="text-sm text-gray-900">{formatDate(suiteRun.started_at)}</p>
                </div>
                <div>
                  <p className="text-sm text-gray-500">Completed</p>
                  <p className="text-sm text-gray-900">{formatDate(suiteRun.ended_at)}</p>
                </div>
              </div>
            </div>

            {/* Test Runs Table */}
            <div className="bg-white rounded-lg shadow-sm border border-gray-200">
              <div className="px-6 py-4 border-b border-gray-200">
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-semibold">Test Runs</h3>
                  <span className="text-sm text-gray-500">
                    {testRuns.length} {testRuns.length === 1 ? 'test' : 'tests'} executed
                  </span>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200">
                  <thead className="bg-gray-50">
                  <tr>
                    <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                      Test Name
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                      Status
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                      Steps
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                      Duration
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                      Started
                    </th>
                    <th className="px-6 py-3 text-right text-xs font-medium uppercase tracking-wider text-gray-500">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 bg-white">
                  {testRuns.map(run => (
                    <tr key={run.id} className="hover:bg-gray-50">
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <FileText className="h-4 w-4 text-gray-600" />
                          <div>
                            <p className="text-sm font-medium text-gray-900">
                              {run.test_name || 'Test Run'}
                            </p>
                            {run.scenario_name && (
                              <p className="text-xs text-gray-600 font-medium">
                                Scenario: {run.scenario_name}
                              </p>
                            )}
                            <p className="text-xs text-gray-500">
                              ID: {run.id.substring(0, 8)}
                            </p>
                            {(run as any).error_summary && run.status === 'failed' && (
                              <p className="text-xs text-red-600 mt-1 truncate max-w-md">
                                {(run as any).error_summary}
                              </p>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        {getStatusBadge(run.status)}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="text-sm">
                          {run.steps_passed || 0}/{run.steps_total || 0} passed
                          {(run.steps_failed || 0) > 0 && (
                            <span className="text-red-600 ml-1">
                              ({run.steps_failed} failed)
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                        {formatDuration(run.duration_ms)}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                        {formatDate(run.started_at)}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-right">
                        <Button asChild size="sm" variant="ghost">
                          <Link href={`/results/test-runs/${run.id}`}>
                            View Details
                          </Link>
                        </Button>
                      </td>
                    </tr>
                  ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}

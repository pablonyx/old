'use client';

import React, { useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { DashboardLayout } from '@/shared/ui/dashboard-layout';
import { Button } from '@/shared/ui/button';
import { useSuiteRunDetail, useRunsForSuiteRun } from '../hooks';
import { formatDuration, formatRelativeOrAbsoluteTime } from '@/shared/utils';
import {
  CheckCircle2,
  XCircle,
  Play,
  Clock,
  RotateCw,
  MoreHorizontal,
} from 'lucide-react';
import { BasicLoader } from '@/shared/ui/loader';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '@/shared/ui/dropdown-menu';

interface CompactSuiteRunDetailProps {
  suiteId: number;
  suiteRunId: string;
}

type FilterType = 'all' | 'failed' | 'passed' | 'running';

export function CompactSuiteRunDetail({ suiteId, suiteRunId }: CompactSuiteRunDetailProps) {
  const router = useRouter();
  const [filter, setFilter] = useState<FilterType>('all');
  const { data: suiteRun, isLoading: isLoadingSuiteRun } = useSuiteRunDetail(suiteId, suiteRunId);
  const { data: testRuns = [], isLoading: isLoadingRuns } = useRunsForSuiteRun(suiteId, suiteRunId);

  const filteredRuns = useMemo(() => {
    if (filter === 'all') return testRuns;
    if (filter === 'failed') return testRuns.filter(run => run.status === 'failed' || run.status === 'aborted');
    if (filter === 'passed') return testRuns.filter(run => run.status === 'completed');
    if (filter === 'running') return testRuns.filter(run => run.status === 'running' || run.status === 'queued');
    return testRuns;
  }, [testRuns, filter]);

  const sortedRuns = useMemo(() => {
    return [...filteredRuns].sort((a, b) => {
      // Failed tests first
      if (a.status === 'failed' && b.status !== 'failed') return -1;
      if (a.status !== 'failed' && b.status === 'failed') return 1;
      // Then running
      if (a.status === 'running' && b.status !== 'running') return -1;
      if (a.status !== 'running' && b.status === 'running') return 1;
      // Then by start time
      return new Date(b.started_at || 0).getTime() - new Date(a.started_at || 0).getTime();
    });
  }, [filteredRuns]);

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'completed':
        return <CheckCircle2 className="h-4 w-4 text-gray-900" />;
      case 'failed':
      case 'aborted':
        return <XCircle className="h-4 w-4 text-gray-900" />;
      case 'running':
        return <BasicLoader size={16} className="text-gray-900" />;
      case 'queued':
        return <Clock className="h-4 w-4 text-gray-500" />;
      default:
        return null;
    }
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

  const passRate = suiteRun.total_tests > 0
    ? Math.round((suiteRun.passed_tests || 0) / suiteRun.total_tests * 100)
    : 0;

  return (
    <DashboardLayout
      breadcrumbs={[
        { label: 'Results', href: '/results' },
        { label: 'Suite Runs', href: '/results' },
        { label: `Suite ${suiteRunId.substring(0, 8)}` }
      ]}
    >
      <div className="space-y-4">
        {/* Simplified Header */}
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-3 mb-2">
              <h1 className="text-2xl font-semibold text-gray-900">
                Suite {suiteRun.suite_id}
              </h1>
              {getStatusIcon(suiteRun.status)}
            </div>
            <p className="text-sm text-gray-600">
              {formatRelativeOrAbsoluteTime(suiteRun.started_at)}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => router.push(`/suites/${suiteRun.suite_id}`)}
            >
              View Suite
            </Button>
            {(suiteRun.status === 'completed' || suiteRun.status === 'failed') && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" variant="default">
                    <Play className="mr-2 h-4 w-4" />
                    Re-run
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem>
                    <RotateCw className="mr-2 h-4 w-4" />
                    Re-run All Tests
                  </DropdownMenuItem>
                  <DropdownMenuItem>
                    <RotateCw className="mr-2 h-4 w-4" />
                    Re-run Failed Tests Only
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        </div>

        {/* Minimal Stats Row */}
        <div className="flex items-center gap-8 pb-4 border-b border-gray-200">
          <div className="flex items-center gap-2">
            <span className="text-3xl font-light text-gray-900">{suiteRun.total_tests || 0}</span>
            <span className="text-sm text-gray-500">tests</span>
          </div>

          {passRate > 0 && (
            <div className="flex items-center gap-2">
              <span className="text-3xl font-light text-gray-900">{passRate}%</span>
              <span className="text-sm text-gray-500">success</span>
            </div>
          )}

          <div className="flex items-center gap-2">
            <span className="text-3xl font-light text-gray-900">{formatDuration(suiteRun.duration_ms)}</span>
            <span className="text-sm text-gray-500">duration</span>
          </div>

          {suiteRun.failed_tests > 0 && (
            <div className="flex items-center gap-2">
              <span className="text-3xl font-light text-gray-900">{suiteRun.failed_tests}</span>
              <span className="text-sm text-gray-500">failed</span>
            </div>
          )}
        </div>

        {/* Minimal Filter Bar */}
        <div className="flex items-center gap-2">
          {(['all', 'failed', 'passed', 'running'] as FilterType[]).map((filterType) => {
            const count = filterType === 'all' ? testRuns.length :
                         filterType === 'failed' ? testRuns.filter(r => r.status === 'failed' || r.status === 'aborted').length :
                         filterType === 'passed' ? testRuns.filter(r => r.status === 'completed').length :
                         testRuns.filter(r => r.status === 'running' || r.status === 'queued').length;

            return (
              <Button
                key={filterType}
                variant={filter === filterType ? "secondary" : "ghost"}
                size="sm"
                onClick={() => setFilter(filterType)}
                className="text-sm h-8"
              >
                {filterType.charAt(0).toUpperCase() + filterType.slice(1)}
                {count > 0 && (
                  <span className="ml-1 text-gray-500">({count})</span>
                )}
              </Button>
            );
          })}
        </div>

        {/* Test Results */}
        <div className="border border-gray-200 rounded-lg">
          <div className="px-6 py-4 border-b border-gray-200">
            <h3 className="text-lg font-semibold text-gray-900">Test Results</h3>
          </div>
          <div className="divide-y divide-gray-100">
            {sortedRuns.length === 0 ? (
              <div className="text-center py-8 text-gray-500">
                No tests match the current filter
              </div>
            ) : (
              sortedRuns.map((run) => (
                <div
                  key={run.id}
                  className="px-6 py-4 hover:bg-gray-50 cursor-pointer transition-colors"
                  onClick={() => router.push(`/results/test-runs/${run.id}`)}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3 flex-1">
                      <div className="flex-shrink-0">
                        {getStatusIcon(run.status)}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <h4 className="font-medium text-gray-900">
                            {run.test_name || 'Test Run'}
                          </h4>
                          {run.scenario_name && (
                            <span className="text-xs text-gray-500">
                              ({run.scenario_name})
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-4 mt-1 text-sm text-gray-600">
                          <span>{formatDuration(run.duration_ms)}</span>
                          <span>
                            {run.steps_passed || 0}/{run.steps_total || 0} steps
                            {(run.steps_failed || 0) > 0 && (
                              <span className="text-gray-900 ml-1">
                                ({run.steps_failed} failed)
                              </span>
                            )}
                          </span>
                        </div>
                        {(run as any).error_summary && run.status === 'failed' && (
                          <p className="mt-1 text-sm text-gray-600">
                            {(run as any).error_summary}
                          </p>
                        )}
                      </div>
                    </div>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                        <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                          <MoreHorizontal className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={(e) => {
                          e.stopPropagation();
                          router.push(`/results/test-runs/${run.id}`);
                        }}>
                          View Details
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={(e) => e.stopPropagation()}>
                          <Play className="mr-2 h-4 w-4" />
                          Re-run Test
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={(e) => e.stopPropagation()}>
                          View in Studio
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}

'use client';

import { useState, useEffect, useMemo } from 'react';
import { useParams } from 'next/navigation';
import { DashboardLayout } from '@/shared/ui/dashboard-layout';
import { Card, CardHeader, CardContent, CardFooter } from '@shared/ui/card';
import { Button } from '@shared/ui/button';
import { StatusBadge } from '@shared/ui/status-badge';
import { AlertCircle, ChevronLeft } from 'lucide-react';
import { SearchInput } from '@shared/ui/search-input';
import Link from 'next/link';
import { BasicLoader } from '@/shared/ui/loader';

import { toast } from 'sonner';
import { fetchSuite } from '@/features/suites';
import { runSuite } from '@/features/suites';
import {  useSuiteRuns } from '@/features/results';
import { Duration, formatDate, formatDuration } from 'date-fns';

export default function SuiteResultsPage() {
  const params = useParams();
  const suiteId = Number(params?.suiteId );

  const pageSize = 20;
  const [page, setPage] = useState(0);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState('');
  const [suiteName, setSuiteName] = useState('');
  const totalCount = 0;
  // const [totalCount, setTotalCount] = useState(0);

  const {
    data: runs = [],
    isLoading: loading,
    error: runsError,
  } = useSuiteRuns(suiteId, {
    limit: pageSize,
    skip: page * pageSize,
    status: statusFilter || undefined,
  }, { refetchInterval: 5000 });
  const error = runsError ? (runsError as Error).message : null;

  // Fetch suite data for the name
  useEffect(() => {
    const fetchSuiteData = async () => {
      try {
        const suiteData = await fetchSuite(suiteId);
        setSuiteName(suiteData.name);
      } catch (err) {
        console.error('Error loading suite:', err);
      }
    };

    if (suiteId) {
      fetchSuiteData();
    }
  }, [suiteId]);

  // Fetch suite runs is handled by useSuiteRuns

  // Filter runs by search term (client-side)
  const filteredRuns = useMemo(() => {
    if (!searchTerm) return runs;

    return runs.filter(run =>
      run.id.toLowerCase().includes(searchTerm.toLowerCase())
    );
  }, [runs, searchTerm]);

  // Handle status filter change
  const handleStatusFilterChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setStatusFilter(e.target.value);
    setPage(0); // Reset to first page when filter changes
  };

  // Handle search term change
  const handleSearchChange = (value: string) => {
    setSearchTerm(value);
  };

  // Handle pagination
  const handlePreviousPage = () => {
    if (page > 0) setPage(page - 1);
  };

  const handleNextPage = () => {
    // If we have a full page of results, assume there might be more
    if (runs.length === pageSize) {
      setPage(page + 1);
    }
  };


  // Helper to format status badge
  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'completed':
        return <StatusBadge status="success" />;
      case 'failed':
      case 'aborted':
        return <StatusBadge status="failed" />;
      case 'running':
        return <StatusBadge status="not_run" label="Running" />;
      default:
        return <StatusBadge status="not_run" label={status} />;
    }
  };

  // Handle run action
  const handleRunSuite = async () => {
    try {
      await runSuite(
        suiteId,
        {
          trigger: 'manual'
        }
      );
      toast.success('Suite run queued successfully');
      // Refresh the data after a short delay
      setTimeout(() => {
        setPage(0); // Reset to first page
        // The useEffect will trigger a refetch
      }, 1000);
    } catch (err) {
      console.error('Error running suite:', err);
      toast.error(err instanceof Error ? err.message : 'Failed to queue suite run');
    }
  };

  return (
    <DashboardLayout title={`Suite Results - ${suiteName || 'Loading...'}`}>
      <div className="space-y-6">
        {/* Back button and action button */}
        <div className="flex items-center justify-between">
          <Link
            href={`/suites/${suiteId}`}
            className="inline-flex items-center text-sm text-gray-600 hover:text-gray-800"
          >
            <ChevronLeft className="mr-1 h-4 w-4" />
            Back to Suite
          </Link>
          <Button
            variant="primary"
            size="sm"
            onClick={handleRunSuite}
          >
            Run Suite
          </Button>
        </div>

        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <h2 className="text-xl font-semibold">Run History</h2>
              <div className="flex flex-wrap items-center gap-4">
                <SearchInput
                  value={searchTerm}
                  onChange={handleSearchChange}
                  placeholder="Search by run ID..."
                  className="w-64"
                />
                <select
                  value={statusFilter}
                  onChange={handleStatusFilterChange}
                  className="h-10 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background"
                >
                  <option value="">All statuses</option>
                  <option value="queued">Queued</option>
                  <option value="running">Running</option>
                  <option value="completed">Completed</option>
                  <option value="failed">Failed</option>
                  <option value="aborted">Aborted</option>
                </select>
              </div>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {loading ? (
              <div className="p-8 text-center">
                <div className="flex flex-col items-center justify-center">
                  <BasicLoader size={32} color="#111827" />
                  <p className="mt-4 text-gray-500">Loading suite runs...</p>
                </div>
              </div>
            ) : error ? (
              <div className="flex flex-col items-center p-8 text-center text-red-500">
                <AlertCircle className="mb-2 h-8 w-8" />
                <p>{error}</p>
                <Button
                  variant="secondary"
                  size="sm"
                  className="mt-4"
                  onClick={() => window.location.reload()}
                >
                  Try again
                </Button>
              </div>
            ) : filteredRuns.length === 0 ? (
              <div className="p-8 text-center">
                <p className="text-gray-500">No runs found matching your criteria</p>
                {page > 0 && (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="mx-auto mt-4"
                    onClick={() => setPage(0)}
                  >
                    Back to first page
                  </Button>
                )}
                {searchTerm && (
                  <Button
                    variant="secondary"
                    size="sm"
                    className="mx-auto mt-4 ml-2"
                    onClick={() => setSearchTerm('')}
                  >
                    Clear search
                  </Button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                        Run ID
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                        Status
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                        Trigger
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                        Started
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                        Duration
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                        Tests
                      </th>
                      <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                        Actions
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 bg-white">
                    {filteredRuns.map((run) => (
                      <tr key={run.id} className="hover:bg-gray-50">
                        <td className="whitespace-nowrap px-6 py-4 text-sm font-medium text-gray-900">
                          {run.id.slice(0, 8)}
                        </td>
                        <td className="whitespace-nowrap px-6 py-4 text-sm">
                          {getStatusBadge(run.status)}
                        </td>
                        <td className="whitespace-nowrap px-6 py-4 text-sm text-gray-500 capitalize">
                          {run.trigger}
                        </td>
                        <td className="whitespace-nowrap px-6 py-4 text-sm text-gray-500">
                          {formatDate(run.started_at as Date, 'MM/dd/yyyy HH:mm:ss')}
                        </td>
                        <td className="whitespace-nowrap px-6 py-4 text-sm text-gray-500">
                          {formatDuration(run.duration_ms as Duration)}
                        </td>
                        {/* <td className="whitespace-nowrap px-6 py-4 text-sm text-gray-500">
                          {run.passedTests !== undefined && run.totalTests !== undefined ? (
                            <span>
                              {run.passedTests} / {run.totalTests} passed
                              {run.failedTests ? ` (${run.failedTests} failed)` : ''}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td> */}
                        <td className="whitespace-nowrap px-6 py-4 text-sm">
                          <Link href={`/results/suites/${suiteId}/runs/${run.id}`}>
                            <Button variant="secondary" size="sm">
                              View Details
                            </Button>
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
          <CardFooter className="flex items-center justify-between border-t p-4">
            <div className="text-sm text-gray-700">
              Showing{' '}
              <span className="font-medium">
                {filteredRuns.length > 0 ? page * pageSize + 1 : 0}
              </span>{' '}
              to{' '}
              <span className="font-medium">
                {page * pageSize + filteredRuns.length}
              </span>{' '}
              of <span className="font-medium">{totalCount}</span> results
            </div>
            <div className="flex space-x-2">
              <Button
                variant="outline"
                size="sm"
                onClick={handlePreviousPage}
                disabled={page === 0}
              >
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleNextPage}
                disabled={filteredRuns.length < pageSize}
              >
                Next
              </Button>
            </div>
          </CardFooter>
        </Card>
      </div>
    </DashboardLayout>
  );
}

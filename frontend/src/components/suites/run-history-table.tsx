'use client';

import { Button } from '@shared/ui/button';
import Link from 'next/link';
import { useSuiteRuns } from '@/features/results';
import { SuiteStatusBadge } from './SuiteStatusBadge';
import { EmptyState } from '@/shared/ui/empty-state';
import { PlayCircle } from 'lucide-react';
import { Table, TableBody, TableHead, TableHeader, TableRow, TableCell } from '@shared/ui/table';


export const SuiteRunHistoryTable = ({ suiteId }: { suiteId: number }) => {
  const {
    data: runs = [],
    isLoading: loading,
  } = useSuiteRuns(suiteId, { limit: 10 }, { refetchInterval: 5000 });



  const formatDate = (dateString?: string) => {
    if (!dateString) return '—';
    return new Date(dateString).toLocaleString();
  };

  const formatDuration = (ms?: number) => {
    if (!ms) return '—';

    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;

    return `${minutes}m ${remainingSeconds}s`;
  };

  if (loading) {
    return <div className="p-4 text-center">Loading runs...</div>;
  }

  if (runs.length === 0) {
    return (
      <EmptyState
        icon={PlayCircle}
        title="No test runs yet"
        description="Run this test suite to see the execution history"
        variant="subtle"
        size="md"
      />
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow isHeader>
          <TableHead>
            Run ID
          </TableHead>
          <TableHead>
            Status
          </TableHead>
          <TableHead>
            Started
          </TableHead>
          <TableHead>
            Duration
          </TableHead>
          <TableHead>
            Trigger
          </TableHead>
          <TableHead>
            Actions
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {runs.map((run) => (
          <TableRow key={run.id}>
            <TableCell className="text-sm font-medium text-gray-900 whitespace-nowrap">
              {run.id.slice(0, 8)}
            </TableCell>
            <TableCell className="text-sm whitespace-nowrap">
              <SuiteStatusBadge status={run.status} />
            </TableCell>
            <TableCell className="text-sm text-gray-500 whitespace-nowrap">
              {formatDate(run.started_at?.toISOString())}
            </TableCell>
            <TableCell className="text-sm text-gray-500 whitespace-nowrap">
              {formatDuration(run.duration_ms ?? 0)}
            </TableCell>
            <TableCell className="text-sm text-gray-500 capitalize whitespace-nowrap">
              {run.trigger}
            </TableCell>
            <TableCell className="text-sm whitespace-nowrap">
              <Link href={`/results/suite-runs/${run.id}`}>
                <Button variant="secondary" size="sm">
                  View Details
                </Button>
              </Link>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
};

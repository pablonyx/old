import React from 'react';
import Link from 'next/link';
import { StatusBadge } from '@/shared/ui/status-badge';
import { Button } from '@/shared/ui/button';
import { useTestRunsBySlug } from '@/features/results/hooks';
// import { Duration, formatDuration } from 'date-fns';
import { formatDate } from 'date-fns';
import { Table, TableBody, TableHead, TableHeader, TableRow, TableCell } from '@shared/ui/table';
import { EmptyState } from '@shared/ui/empty-state';
import { PlayCircle } from 'lucide-react';

interface RunHistoryTableProps {
  slug: string;
  limit?: number;
}

export const RunHistoryTable = ({slug, limit = 10 }: RunHistoryTableProps) => {
  const {
    data: runs = [],
    isLoading,
    isError
  } = useTestRunsBySlug(slug, { limit }, { refetchInterval: 5000 });

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'completed':
        return <StatusBadge status="success" />;
      case 'failed':
      case 'aborted':
        return <StatusBadge status="failed" />;
      case 'system_exception':
        return <StatusBadge status="system_error" />;
      case 'running':
        return <StatusBadge status="not_run" label="Running" />;
      default:
        return <StatusBadge status="not_run" label={status} />;
    }
  };

  if (isLoading) {
    return <div className="p-4 text-center">Loading runs...</div>;
  }

  if (isError) {
    return <div className="p-4 text-center text-red-500">Error loading run history</div>;
  }

  if (runs.length === 0) {
    return (
      <EmptyState
        icon={PlayCircle}
        title="No test runs yet"
        description="Run this test to see the execution history"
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
              {getStatusBadge(run.status)}
            </TableCell>
            {/* TODO: */}
            <TableCell className="text-sm text-gray-500 whitespace-nowrap">
              {run.started_at ? formatDate(run.started_at as Date, 'MM/dd/yyyy HH:mm:ss') : '—'}
            </TableCell>
            <TableCell className="text-sm text-gray-500 whitespace-nowrap">
              {Math.floor(Math.random() * 6) + 5}s
              {/* {formatDuration(run.duration_ms as Duration)} */}
            </TableCell>
            <TableCell className="text-sm text-gray-500 capitalize whitespace-nowrap">
              {run.trigger || '—'}
            </TableCell>
            <TableCell className="text-sm whitespace-nowrap">
              <Link href={`/results/test-runs/${run.id}`}>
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

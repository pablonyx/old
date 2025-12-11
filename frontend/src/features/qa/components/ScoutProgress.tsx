'use client';

import { useEffect, useState } from 'react';
import { Progress } from '@/shared/ui/progress';
import { Button } from '@/shared/ui/button';
import { ExternalLink, Search, StopCircle, Sparkles, CheckCircle } from 'lucide-react';
import { useScoutRuns } from '../hooks/useScoutRuns';
import { formatDistanceToNow } from 'date-fns';
import { cn } from '@/lib/utils';
import { FlowSynthesisDialog } from './FlowSynthesisDialog';

interface ScoutRun {
  id: string;
  entry_url: string;
  status: 'pending' | 'running' | 'completed' | 'failed';
  pages_discovered: number;
  events_captured: number;
  duration_seconds?: number;
  created_at: string;
  started_at?: string;
  completed_at?: string;
  error_message?: string;
  log_url?: string;
  flows_synthesized?: boolean;
}

export function ScoutProgress() {
  const { data: scoutRuns, isLoading, refetch } = useScoutRuns();
  const [synthesisDialog, setSynthesisDialog] = useState<{
    isOpen: boolean;
    scoutRun?: ScoutRun;
  }>({ isOpen: false });

  // Auto-refresh for running scouts
  useEffect(() => {
    const hasRunning = scoutRuns?.some((run: any) => run.status === 'running');
    if (hasRunning) {
      const interval = setInterval(() => {
        refetch();
      }, 2000); // Refresh every 2 seconds
      return () => clearInterval(interval);
    }
  }, [scoutRuns, refetch]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-muted-foreground">Loading scout runs...</div>
      </div>
    );
  }

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'running':
        return <Search className="h-4 w-4 animate-pulse" />;
      case 'completed':
        return <CheckCircle className="h-4 w-4 text-green-600" />;
      case 'failed':
        return <StopCircle className="h-4 w-4 text-red-600" />;
      default:
        return null;
    }
  };

  const getProgress = (run: ScoutRun) => {
    if (run.status === 'completed') return 100;
    if (run.status === 'pending') return 0;

    // Estimate progress based on pages discovered (assume avg 50 pages)
    return Math.min(95, (run.pages_discovered / 50) * 100);
  };

  if (!scoutRuns || scoutRuns.length === 0) {
    return (
      <div className="border border-dashed border-gray-300 rounded-lg p-8">
        <div className="text-center space-y-3">
          <Search className="h-12 w-12 text-muted-foreground mx-auto" />
          <h3 className="text-lg font-semibold">No Scout Runs Yet</h3>
          <p className="text-sm text-muted-foreground">
            Start a scout run to discover user flows on your website
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="border rounded-lg overflow-hidden">
        <table className="w-full">
          <thead className="bg-gray-50 border-b">
            <tr>
              <th className="text-left px-4 py-3 text-sm font-medium text-gray-700">URL</th>
              <th className="text-left px-4 py-3 text-sm font-medium text-gray-700">Pages</th>
              <th className="text-left px-4 py-3 text-sm font-medium text-gray-700">Events</th>
              <th className="text-left px-4 py-3 text-sm font-medium text-gray-700">Status</th>
              <th className="text-left px-4 py-3 text-sm font-medium text-gray-700">Started</th>
              <th className="text-left px-4 py-3 text-sm font-medium text-gray-700">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200">
            {scoutRuns.map((run: any) => (
              <tr key={run.id} className="hover:bg-gray-50">
                <td className="px-4 py-3">
                  <div className="font-medium text-gray-900">{run.entry_url}</div>
                  {run.status === 'running' && (
                    <Progress value={getProgress(run)} className="h-1 mt-1" />
                  )}
                </td>
                <td className="px-4 py-3 text-sm text-gray-600">
                  {run.pages_discovered}
                </td>
                <td className="px-4 py-3 text-sm text-gray-600">
                  {run.events_captured}
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2">
                    {getStatusIcon(run.status)}
                    <span className={cn(
                      "text-sm font-medium",
                      run.status === 'running' && "text-blue-600",
                      run.status === 'completed' && "text-green-600",
                      run.status === 'failed' && "text-red-600"
                    )}>
                      {run.status}
                    </span>
                  </div>
                </td>
                <td className="px-4 py-3 text-sm text-gray-600">
                  {formatDistanceToNow(new Date(run.created_at))} ago
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2">
                    {run.status === 'running' && (
                      <Button size="sm" variant="outline">
                        <StopCircle className="h-4 w-4" />
                      </Button>
                    )}
                    {run.status === 'completed' && !run.flows_synthesized && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setSynthesisDialog({ isOpen: true, scoutRun: run })}
                      >
                        <Sparkles className="h-4 w-4 mr-1" />
                        Synthesize
                      </Button>
                    )}
                    {run.status === 'completed' && run.log_url && (
                      <Button size="sm" variant="ghost" asChild>
                        <a href={run.log_url} target="_blank" rel="noopener noreferrer">
                          <ExternalLink className="h-4 w-4" />
                        </a>
                      </Button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {synthesisDialog.scoutRun && (
        <FlowSynthesisDialog
          isOpen={synthesisDialog.isOpen}
          onClose={() => setSynthesisDialog({ isOpen: false })}
        />
      )}
    </div>
  );
}

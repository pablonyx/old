'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ChevronDown, ChevronRight, FolderOpen, Play, MoreHorizontal, ExternalLink } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/shared/ui/dropdown-menu';
import { SuiteRunWithDetails, RunListItem } from '@/generated';
import { useSuiteRunChildRuns } from '../hooks';
import { formatRelativeOrAbsoluteTime, formatDuration } from '@/shared/utils';
import { getStatusIcon, getTriggerBadge, getStatusText, getStatusStyles } from '../utils/statusUtils';

interface SuiteRunRowProps {
  suiteRun: SuiteRunWithDetails;
  onCreateLinearIssue?: (runId: string) => void;
}

export const SuiteRunRow = ({ suiteRun, onCreateLinearIssue }: SuiteRunRowProps) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const { data: childRuns = [], isLoading: isLoadingChildRuns } = useSuiteRunChildRuns(
    suiteRun.suite_id || null,
    isExpanded ? suiteRun.id : null
  );

  const getOverallStatus = () => {
    if (suiteRun.status === 'running' || suiteRun.status === 'queued') {
      return suiteRun.status;
    }

    if (suiteRun.failed_tests > 0) {
      return 'failed';
    }

    if (suiteRun.passed_tests > 0) {
      return 'completed';
    }

    return suiteRun.status;
  };

  const overallStatus = getOverallStatus();

  return (
    <>
      {/* Main Suite Run Row */}
      <tr className="hover:bg-gray-50 border-b border-gray-200">
        <td className="px-6 py-4 whitespace-nowrap">
          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsExpanded(!isExpanded)}
              className="p-1 hover:bg-gray-200 rounded transition-colors"
              aria-label={isExpanded ? "Collapse test runs" : "Expand test runs"}
            >
              {isExpanded ? (
                <ChevronDown className="h-4 w-4 text-gray-600" />
              ) : (
                <ChevronRight className="h-4 w-4 text-gray-600" />
              )}
            </button>
            <FolderOpen className="h-5 w-5 text-blue-600" />
            <div>
              <Link
                href={`/results/suite-runs/${suiteRun.id}`}
                className="text-sm font-medium text-gray-900 hover:underline"
              >
                {suiteRun.suite_name || `Suite ${suiteRun.suite_id || ''}`}
              </Link>
              {suiteRun.suite_description && (
                <div className="text-xs text-gray-500 truncate max-w-xs">
                  {suiteRun.suite_description}
                </div>
              )}
              {/* Show test count summary */}
              <div className="text-xs text-gray-500 mt-0.5">
                {suiteRun.total_tests} tests
                {suiteRun.failed_tests > 0 && (
                  <span className="text-red-600"> · {suiteRun.failed_tests} failed</span>
                )}
                {suiteRun.passed_tests > 0 && (
                  <span className="text-green-600"> · {suiteRun.passed_tests} passed</span>
                )}
              </div>
              {/* Show error summary for failed suites */}
              {(suiteRun as any).error_summary && (suiteRun.status === 'failed' || (suiteRun.status as string) === 'system_exception') && (
                <div className="text-xs text-red-600 mt-1 truncate max-w-md">
                  {(suiteRun as any).error_summary}
                </div>
              )}
            </div>
          </div>
        </td>
        <td className="px-6 py-4 whitespace-nowrap">
          <div className="flex items-center gap-2">
            {getStatusIcon(overallStatus)}
            <span className={`text-sm font-medium ${getStatusStyles(overallStatus)}`}>
              {overallStatus === 'completed' && suiteRun.failed_tests > 0
                ? 'Partial Success'
                : getStatusText(overallStatus)}
            </span>
          </div>
        </td>
        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
          {formatDuration(suiteRun.duration_ms)}
        </td>
        <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
          {formatRelativeOrAbsoluteTime(suiteRun.started_at || undefined)}
        </td>
        <td className="px-6 py-4 whitespace-nowrap">
          {getTriggerBadge(suiteRun.trigger)}
        </td>
        <td className="px-6 py-4 whitespace-nowrap text-right">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild>
                <Link href={`/results/suite-runs/${suiteRun.id}`}>
                  View Details
                </Link>
              </DropdownMenuItem>
              {(overallStatus === 'completed' || overallStatus === 'failed') && (
                <DropdownMenuItem>
                  <Play className="mr-2 h-4 w-4" />
                  Re-run Suite
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </td>
      </tr>

      {/* Expanded Child Runs */}
      {isExpanded && (
        <>
          {isLoadingChildRuns ? (
            <tr>
              <td colSpan={6} className="px-6 py-4 bg-gray-50">
                <div className="flex justify-center">
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-blue-600"></div>
                </div>
              </td>
            </tr>
          ) : childRuns.length === 0 ? (
            <tr>
              <td colSpan={6} className="px-6 py-4 bg-gray-50 text-center text-sm text-gray-500">
                No test runs found in this suite
              </td>
            </tr>
          ) : (
            childRuns.map((childRun: RunListItem, index: number) => (
              <tr key={childRun.id} className="bg-gray-50 hover:bg-gray-100">
                <td className="px-6 py-3 whitespace-nowrap">
                  <div className="flex items-center gap-2 pl-12">
                    <div className="text-xs text-gray-400 font-mono mr-2">
                      {(index + 1).toString().padStart(2, '0')}
                    </div>
                    <div>
                      <Link
                        href={`/results/test-runs/${childRun.id}`}
                        className="text-sm font-medium text-gray-700 hover:underline"
                      >
                        {childRun.test_name || childRun.scenario_name || `Test ${childRun.id.slice(0, 8)}`}
                      </Link>
                      {(childRun as any).error_summary && (childRun.status === 'failed' || (childRun.status as string) === 'system_exception') && (
                        <div className="text-xs text-red-600 mt-1 truncate max-w-md">
                          {(childRun as any).error_summary}
                        </div>
                      )}
                    </div>
                  </div>
                </td>
                <td className="px-6 py-3 whitespace-nowrap">
                  <div className="flex items-center gap-2">
                    {getStatusIcon(childRun.status)}
                    <span className={`text-sm ${getStatusStyles(childRun.status)}`}>
                      {getStatusText(childRun.status)}
                    </span>
                  </div>
                </td>
                <td className="px-6 py-3 whitespace-nowrap text-sm text-gray-500">
                  {formatDuration(childRun.duration_ms)}
                </td>
                <td className="px-6 py-3 whitespace-nowrap text-sm text-gray-500">
                  {formatRelativeOrAbsoluteTime(childRun.started_at || undefined)}
                </td>
                <td className="px-6 py-3 whitespace-nowrap">
                  {/* Empty cell - no workflow shown for child tests */}
                </td>
                <td className="px-6 py-3 whitespace-nowrap text-right">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                        <MoreHorizontal className="h-4 w-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem asChild>
                        <Link href={`/results/test-runs/${childRun.id}`}>
                          View Details
                        </Link>
                      </DropdownMenuItem>
                      {childRun.status === 'failed' && onCreateLinearIssue && (
                        <DropdownMenuItem onClick={() => onCreateLinearIssue(childRun.id)}>
                          <ExternalLink className="mr-2 h-4 w-4" />
                          Create Linear Issue
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuItem>
                        <Play className="mr-2 h-4 w-4" />
                        Re-run Test
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </td>
              </tr>
            ))
          )}
        </>
      )}
    </>
  );
};

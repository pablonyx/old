'use client';

import { useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { DashboardLayout } from '@/shared/ui/dashboard-layout';
import { Card, CardHeader, CardContent } from '@/shared/ui/card';
import { SearchInput } from '@/shared/ui/search-input';
import { Button } from '@/shared/ui/button';
import { useAllSuiteRunsList, useStandaloneTestRuns } from '../hooks';
import { formatRelativeOrAbsoluteTime, formatDuration } from '@/shared/utils';
import Link from 'next/link';
import { CreateLinearIssueModal } from './CreateLinearIssueModal';
import KeystoneBasicLoader from '@/shared/ui/loader';
import { SuiteRunRow } from './SuiteRunRow';
import { getStatusIcon, getTriggerBadge, getWorkflowName, getStatusText, getStatusStyles } from '../utils/statusUtils';
import {
  Play,
  FileText,
  MoreHorizontal,
  ExternalLink,
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import { Title } from '@/shared/ui/Title';
import { Switch } from '@/shared/ui/switch';
import { Label } from '@/shared/ui/label';

export const ResultsPage = () => {
  const router = useRouter();
  const searchParams = useSearchParams();

  // Valid filter values
  const validStatuses = ['all', 'completed', 'failed', 'running', 'queued', 'system_exception'] as const;
  const validTriggers = ['all', 'manual', 'cron', 'ci-push', 'ci-pr'] as const;

  // Read and validate initial values from URL
  const statusFromUrl = searchParams.get('status') as string;
  const triggerFromUrl = searchParams.get('trigger') as string;
  const showStandaloneFromUrl = searchParams.get('showStandalone') === 'true';

  // Validate and set defaults
  const initialStatus = validStatuses.includes(statusFromUrl as any) ? statusFromUrl : 'all';
  const initialTrigger = validTriggers.includes(triggerFromUrl as any) ? triggerFromUrl : 'all';

  const [statusFilter, setStatusFilter] = useState<string>(initialStatus);
  const [triggerFilter, setTriggerFilter] = useState<string>(initialTrigger);
  const [searchQuery, setSearchQuery] = useState('');
  const [showStandaloneTests, setShowStandaloneTests] = useState(showStandaloneFromUrl);
  const [isLinearModalOpen, setIsLinearModalOpen] = useState(false);
  const [selectedRunId, setSelectedRunId] = useState<string>('');

  // Update URL when filters change
  useEffect(() => {
    const params = new URLSearchParams();

    if (statusFilter !== 'all') {
      params.set('status', statusFilter);
    }
    if (triggerFilter !== 'all') {
      params.set('trigger', triggerFilter);
    }
    if (showStandaloneTests) {
      params.set('showStandalone', 'true');
    }

    const newUrl = params.toString() ? `?${params.toString()}` : '';
    router.replace(`/results${newUrl}`);
  }, [statusFilter, triggerFilter, showStandaloneTests, router]);

  // Use the new hooks
  const { data: suiteRuns = [], isLoading: isLoadingSuiteRuns } = useAllSuiteRunsList({
    status: statusFilter !== 'all' ? statusFilter : undefined,
    trigger: triggerFilter !== 'all' ? triggerFilter : undefined,
    limit: 50
  });

  const { data: standaloneRuns = [], isLoading: isLoadingStandaloneRuns } = useStandaloneTestRuns({
    status: statusFilter !== 'all' ? statusFilter : undefined,
    trigger: triggerFilter !== 'all' ? triggerFilter : undefined,
    limit: 50
  });

  const isLoading = isLoadingSuiteRuns || (showStandaloneTests && isLoadingStandaloneRuns);

  // Handle Linear issue creation
  const handleCreateLinearIssue = (runId: string) => {
    setSelectedRunId(runId);
    setIsLinearModalOpen(true);
  };

  const handleLinearIssueSuccess = (_issueUrl: string) => {
    // TODO: Show success notification with link to Linear issue
  };

  // Filter suite runs based on search
  const filteredSuiteRuns = suiteRuns.filter(run => {
    if (searchQuery) {
      const searchLower = searchQuery.toLowerCase();
      const runId = run.id.toLowerCase();
      const suiteName = (run.suite_name || '').toLowerCase();
      const suiteDescription = (run.suite_description || '').toLowerCase();

      return runId.includes(searchLower) ||
        suiteName.includes(searchLower) ||
        suiteDescription.includes(searchLower);
    }
    return true;
  });

  // Filter standalone runs based on search
  const filteredStandaloneRuns = standaloneRuns.filter(run => {
    if (searchQuery) {
      const searchLower = searchQuery.toLowerCase();
      const runId = run.id.toLowerCase();
      const testName = (run.test_name || '').toLowerCase();
      const testSlug = (run.test_slug || '').toLowerCase();

      return runId.includes(searchLower) ||
        testName.includes(searchLower) ||
        testSlug.includes(searchLower);
    }
    return true;
  });

  return (
    <DashboardLayout
      breadcrumbs={[
        { label: 'Results' }
      ]}
    >
      <Card className="border-none !overflow-visible shadow-none">
        <CardHeader className="flex !overflow-visible flex-wrap items-center gap-4 pl-0">
          <div className="flex flex-col gap-y-4 w-full">
            <Title removeMargin title="Results" />
            <div className="flex !overflow-visible flex-wrap items-center gap-4 !pt-0 !mt-0 pl-0 w-full">
              <SearchInput
                value={searchQuery}
                onChange={setSearchQuery}
                placeholder="Search by suite name or run ID..."
                className="max-w-md w-full flex-grow"
              />

              <div className="flex items-center gap-4 ml-auto">
                <Select value={statusFilter} onValueChange={setStatusFilter}>
                  <SelectTrigger className="w-32">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Status</SelectItem>
                    <SelectItem value="completed">Completed</SelectItem>
                    <SelectItem value="failed">Failed</SelectItem>
                    <SelectItem value="running">Running</SelectItem>
                    <SelectItem value="queued">Queued</SelectItem>
                    <SelectItem value="system_exception">System Error</SelectItem>
                  </SelectContent>
                </Select>

                <Select value={triggerFilter} onValueChange={setTriggerFilter}>
                  <SelectTrigger className="w-40">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Workflows</SelectItem>
                    <SelectItem value="manual">Manual Run</SelectItem>
                    <SelectItem value="cron">Scheduled</SelectItem>
                    <SelectItem value="ci-push">CI Push</SelectItem>
                    <SelectItem value="ci-pr">CI Pull Request</SelectItem>
                  </SelectContent>
                </Select>

                <div className="flex items-center space-x-2">
                  <Switch
                    id="standalone-tests"
                    checked={showStandaloneTests}
                    onCheckedChange={setShowStandaloneTests}
                  />
                  <Label htmlFor="standalone-tests" className="text-sm font-medium cursor-pointer">
                    Show standalone tests
                  </Label>
                </div>
              </div>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {isLoading ? (
            <div className="flex justify-center py-8">
              <KeystoneBasicLoader size={32} color="#111827" />
            </div>
          ) : filteredSuiteRuns.length === 0 && (!showStandaloneTests || filteredStandaloneRuns.length === 0) ? (
            <div className="py-16 text-center text-gray-500">
              <p className="text-lg">No runs found</p>
              <p className="mt-2 text-sm">Try adjusting your filters or run a suite to see results here</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-gray-200">
                <thead className="bg-gray-50">
                  <tr>
                    <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                      Name
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                      Status
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                      Duration
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                      Started
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium uppercase tracking-wider text-gray-500">
                      Workflow
                    </th>
                    <th className="px-6 py-3 text-right text-xs font-medium uppercase tracking-wider text-gray-500">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="bg-white divide-y divide-gray-200">
                  {/* Suite Runs - Always visible */}
                  {!showStandaloneTests && filteredSuiteRuns.map(suiteRun => (
                    <SuiteRunRow
                      key={suiteRun.id}
                      suiteRun={suiteRun}
                      onCreateLinearIssue={handleCreateLinearIssue}
                    />
                  ))}

                  {/* Standalone Test Runs - Only visible when toggle is on */}
                  {showStandaloneTests && filteredStandaloneRuns.map(run => (
                    <tr key={run.id} className="hover:bg-gray-50">
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          <FileText className="h-4 w-4 text-gray-600" />
                          <div>
                            <Link
                              href={`/results/test-runs/${run.id}`}
                              className="text-sm font-medium text-gray-900 hover:underline"
                            >
                              {run.test_name || `Test Run ${run.id.slice(0, 8)}`}
                            </Link>
                            {run.test_slug && (
                              <div className="text-xs text-gray-500">
                                {run.test_slug}
                              </div>
                            )}
                            {(run as any).error_summary && (run.status === 'failed' || (run as any).status === 'system_exception') && (
                              <div className="text-xs text-red-600 mt-1 truncate max-w-md">
                                {(run as any).error_summary}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        <div className="flex items-center gap-2">
                          {getStatusIcon(run.status)}
                          <span className={`text-sm font-medium ${getStatusStyles(run.status)}`}>
                            {getStatusText(run.status)}
                          </span>
                        </div>
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                        {formatDuration(run.duration_ms)}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                        {formatRelativeOrAbsoluteTime(run.started_at || undefined)}
                      </td>
                      <td className="px-6 py-4 whitespace-nowrap">
                        {getTriggerBadge(run.trigger)}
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
                              <Link href={`/results/test-runs/${run.id}`}>
                                View Details
                              </Link>
                            </DropdownMenuItem>
                            {run.status === 'failed' && (
                              <DropdownMenuItem onClick={() => handleCreateLinearIssue(run.id)}>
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
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Linear Issue Creation Modal */}
      <CreateLinearIssueModal
        isOpen={isLinearModalOpen}
        onClose={() => setIsLinearModalOpen(false)}
        runId={selectedRunId}
        onSuccess={handleLinearIssueSuccess}
      />
    </DashboardLayout>
  );
};

// Export utility functions so they can be used by SuiteRunRow
export { getStatusIcon, getTriggerBadge, getWorkflowName, getStatusText, getStatusStyles };

'use client';

import { useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { DashboardLayout } from '@/shared/ui/dashboard-layout';
import { SearchInput } from '@/shared/ui/search-input';
import { Button } from '@/shared/ui/button';
import { useAllSuiteRunsList, useStandaloneTestRuns } from '../hooks';
import { formatRelativeOrAbsoluteTime, formatDuration } from '@/shared/utils';
import Link from 'next/link';
import { CreateLinearIssueModal } from './CreateLinearIssueModal';
import { getTriggerBadge } from '../utils/statusUtils';
import {
  Play,
  FileText,
  MoreHorizontal,
  ExternalLink,
  Clock,
  Activity,
  Package,
  CheckCircle2,
  XCircle,
  Timer,
  RefreshCw,
  Calendar,
  GitBranch,
  FileSearch,
  Zap,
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
import { cn } from '@/lib/utils';

export const ImprovedResultsPage = () => {
  const router = useRouter();
  const searchParams = useSearchParams();

  // Valid filter values
  const validStatuses = ['all', 'completed', 'failed', 'running', 'queued'] as const;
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

  // Calculate aggregate metrics
  const totalRuns = filteredSuiteRuns.length + (showStandaloneTests ? filteredStandaloneRuns.length : 0);
  const failedRuns = [...filteredSuiteRuns, ...(showStandaloneTests ? filteredStandaloneRuns : [])]
    .filter(run => run.status === 'failed').length;
  const runningRuns = [...filteredSuiteRuns, ...(showStandaloneTests ? filteredStandaloneRuns : [])]
    .filter(run => run.status === 'running').length;
  const avgDuration = totalRuns > 0
    ? [...filteredSuiteRuns, ...(showStandaloneTests ? filteredStandaloneRuns : [])]
        .filter(run => run.duration_ms)
        .reduce((sum, run) => sum + (run.duration_ms || 0), 0) / totalRuns
    : 0;

  // Card-based run component
  const RunCard = ({ run, isSuite = false }: { run: any; isSuite?: boolean }) => {
    const isRunning = run.status === 'running';
    const isFailed = run.status === 'failed';
    const isCompleted = run.status === 'completed';


    return (
      <div
        className={cn(
          "group p-4 rounded-lg border transition-all duration-200 hover:shadow-md cursor-pointer",
          isFailed ? "bg-red-50/50 border-red-200 hover:border-red-300" :
          isRunning ? "bg-blue-50/50 border-blue-200 hover:border-blue-300" :
          isCompleted ? "bg-green-50/50 border-green-200 hover:border-green-300" :
          "bg-white border-gray-200 hover:border-gray-300"
        )}
        onClick={() => router.push(isSuite ? `/results/suite-runs/${run.id}` : `/results/test-runs/${run.id}/debug`)}
      >
        asdfasfd
        <div className="flex items-start justify-between gap-4">
          {/* Left side - Main content */}
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-3 mb-2">
              {/* Status indicator */}
              <div className={cn(
                "p-1.5 rounded-md",
                isFailed ? "bg-red-100" :
                isRunning ? "bg-blue-100" :
                isCompleted ? "bg-green-100" :
                "bg-gray-100"
              )}>
                {isSuite ? (
                  <Package className={cn(
                    "h-4 w-4",
                    isFailed ? "text-red-600" :
                    isRunning ? "text-blue-600" :
                    isCompleted ? "text-green-600" :
                    "text-gray-600"
                  )} />
                ) : (
                  <FileText className={cn(
                    "h-4 w-4",
                    isFailed ? "text-red-600" :
                    isRunning ? "text-blue-600" :
                    isCompleted ? "text-green-600" :
                    "text-gray-600"
                  )} />
                )}
              </div>

              {/* Title and status */}
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold text-gray-900 truncate group-hover:text-blue-600 transition-colors">
                    {isSuite ? run.suite_name : run.test_name || `Test Run ${run.id.slice(0, 8)}`}
                  </h3>
                  {isRunning && (
                    <div className="flex items-center gap-1">
                      <div className="w-2 h-2 bg-blue-500 rounded-full animate-pulse" />
                      <span className="text-xs text-blue-600 font-medium">Running</span>
                    </div>
                  )}
                </div>
                {(run.suite_description || run.test_slug) && (
                  <p className="text-sm text-gray-500 mt-0.5 truncate">
                    {run.suite_description || run.test_slug}
                  </p>
                )}
              </div>
            </div>

            {/* Metadata row */}
            <div className="flex items-center gap-4 text-xs text-gray-500">
              <div className="flex items-center gap-1">
                <Clock className="h-3 w-3" />
                <span>{formatDuration(run.duration_ms)}</span>
              </div>
              <div className="flex items-center gap-1">
                <Calendar className="h-3 w-3" />
                <span>{formatRelativeOrAbsoluteTime(run.started_at || undefined)}</span>
              </div>
              <div className="flex items-center gap-1">
                {getTriggerBadge(run.trigger)}
              </div>
              {isSuite && run.test_results && (
                <div className="flex items-center gap-2">
                  {run.test_results.passed > 0 && (
                    <div className="flex items-center gap-1">
                      <CheckCircle2 className="h-3 w-3 text-green-600" />
                      <span className="text-green-600">{run.test_results.passed}</span>
                    </div>
                  )}
                  {run.test_results.failed > 0 && (
                    <div className="flex items-center gap-1">
                      <XCircle className="h-3 w-3 text-red-600" />
                      <span className="text-red-600">{run.test_results.failed}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Error message for failed runs */}
            {isFailed && run.error_message && (
              <div className="mt-2 text-xs text-red-600 bg-red-50 rounded-md px-2.5 py-1.5 border border-red-200">
                {run.error_message}
              </div>
            )}
          </div>

          {/* Right side - Actions */}
          <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
            <Button
              variant="ghost"
              size="sm"
              className="opacity-0 group-hover:opacity-100 transition-opacity"
              onClick={(e) => {
                e.stopPropagation();
                // TODO: Implement re-run
              }}
            >
              <RefreshCw className="h-4 w-4" />
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem asChild>
                  <Link href={isSuite ? `/results/suite-runs/${run.id}` : `/results/test-runs/${run.id}/debug`}>
                    <ExternalLink className="mr-2 h-4 w-4" />
                    View Details
                  </Link>
                </DropdownMenuItem>
                {run.status === 'failed' && (
                  <DropdownMenuItem onClick={() => handleCreateLinearIssue(run.id)}>
                    <GitBranch className="mr-2 h-4 w-4" />
                    Create Linear Issue
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem>
                  <Play className="mr-2 h-4 w-4" />
                  Re-run {isSuite ? 'Suite' : 'Test'}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>
    );
  };

  return (
    <DashboardLayout
      breadcrumbs={[
        { label: 'Results' }
      ]}
    >
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <Title title="Test Results" removeMargin />
          <div className="flex gap-2">
            <SearchInput
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Search by name or ID..."
              className="w-[300px]"
            />
          </div>
        </div>

        {/* Clean stats row */}
        <div className="flex items-center gap-8 text-sm text-muted-foreground py-4 border-b">
          <div>
            <span className="font-medium text-foreground text-lg">{totalRuns}</span>
            <span className="ml-2">total runs</span>
            {searchQuery && (
              <>
                <span className="ml-1">·</span>
                <span className="ml-1">{totalRuns} matching</span>
              </>
            )}
          </div>
          <div className="border-l pl-8">
            <span className="font-medium text-foreground text-lg">{runningRuns}</span>
            <span className="ml-2">running</span>
          </div>
          <div className="border-l pl-8">
            <span className="font-medium text-foreground text-lg">{failedRuns}</span>
            <span className="ml-2">failed</span>
            {failedRuns > 0 && (
              <>
                <span className="ml-1">·</span>
                <span className="ml-1 text-destructive">
                  {Math.round((failedRuns / totalRuns) * 100)}% failure rate
                </span>
              </>
            )}
          </div>
          <div className="border-l pl-8">
            <span className="font-medium text-foreground text-lg">
              {formatDuration(avgDuration)}
            </span>
            <span className="ml-2">avg duration</span>
          </div>
        </div>

        {/* Filters */}
        <div className="flex items-center gap-4">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Status</SelectItem>
              <SelectItem value="completed">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-3 w-3 text-green-600" />
                  Completed
                </div>
              </SelectItem>
              <SelectItem value="failed">
                <div className="flex items-center gap-2">
                  <XCircle className="h-3 w-3 text-red-600" />
                  Failed
                </div>
              </SelectItem>
              <SelectItem value="running">
                <div className="flex items-center gap-2">
                  <Activity className="h-3 w-3 text-blue-600" />
                  Running
                </div>
              </SelectItem>
              <SelectItem value="queued">
                <div className="flex items-center gap-2">
                  <Timer className="h-3 w-3 text-yellow-600" />
                  Queued
                </div>
              </SelectItem>
            </SelectContent>
          </Select>

          <Select value={triggerFilter} onValueChange={setTriggerFilter}>
            <SelectTrigger className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Workflows</SelectItem>
              <SelectItem value="manual">
                <div className="flex items-center gap-2">
                  <Zap className="h-3 w-3 text-purple-600" />
                  Manual Run
                </div>
              </SelectItem>
              <SelectItem value="cron">
                <div className="flex items-center gap-2">
                  <Clock className="h-3 w-3 text-indigo-600" />
                  Scheduled
                </div>
              </SelectItem>
              <SelectItem value="ci-push">
                <div className="flex items-center gap-2">
                  <GitBranch className="h-3 w-3 text-orange-600" />
                  CI Push
                </div>
              </SelectItem>
              <SelectItem value="ci-pr">
                <div className="flex items-center gap-2">
                  <GitBranch className="h-3 w-3 text-orange-600" />
                  CI Pull Request
                </div>
              </SelectItem>
            </SelectContent>
          </Select>

          <div className="flex items-center space-x-2 ml-auto">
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

        {/* Main content area */}
        {isLoading ? (
          <div className="flex flex-col items-center justify-center py-16">
            <div className="animate-pulse space-y-3">
              <div className="h-12 w-12 bg-gray-200 rounded-full mx-auto" />
              <div className="h-4 w-32 bg-gray-200 rounded" />
            </div>
          </div>
        ) : filteredSuiteRuns.length === 0 && (!showStandaloneTests || filteredStandaloneRuns.length === 0) ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <FileSearch className="mb-4 h-12 w-12 text-gray-400" />
            <h3 className="text-lg font-semibold mb-2">No test runs found</h3>
            <p className="text-muted-foreground max-w-sm">
              {searchQuery ?
                `No runs match "${searchQuery}". Try adjusting your search.` :
                'Run a test suite or individual test to see results here.'
              }
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Suite Runs */}
            {!showStandaloneTests && filteredSuiteRuns.map(suiteRun => (
              <RunCard key={suiteRun.id} run={suiteRun} isSuite={true} />
            ))}

            {/* Standalone Test Runs */}
            {showStandaloneTests && filteredStandaloneRuns.map(run => (
              <RunCard key={run.id} run={run} isSuite={false} />
            ))}
          </div>
        )}
      </div>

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

'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { DashboardLayout } from '@/shared/ui/dashboard-layout';
import { SearchInput } from '@/shared/ui/search-input';
import { Button } from '@/shared/ui/button';
import { useAllSuiteRunsList, useStandaloneTestRuns, useSuiteRunChildRuns } from '../hooks';
import { formatRelativeOrAbsoluteTime, formatDuration } from '@/shared/utils';
import Link from 'next/link';
import { CreateLinearIssueModal } from './CreateLinearIssueModal';
import { getTriggerBadge } from '../utils/statusUtils';
import { fetchTest, runTest } from '@/features/tests/api';
import { runSuite } from '@/features/suites/api';
import { toast } from 'sonner';
import {
  Play,
  FileText,
  MoreHorizontal,
  ExternalLink,
  Activity,
  Package,
  CheckCircle2,
  XCircle,
  Timer,
  RefreshCw,
  GitBranch,
  FileSearch,
  ChevronRight,
  Loader2,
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
import { EmptyState } from '@/shared/ui/empty-state';

export const CompactResultsPage = () => {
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
  const [expandedSuiteIds, setExpandedSuiteIds] = useState<Set<string>>(new Set());
  const [reRunningIds, setReRunningIds] = useState<Set<string>>(new Set());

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

  const isLoading = showStandaloneTests ? isLoadingStandaloneRuns : isLoadingSuiteRuns;

  // Handle Linear issue creation
  const handleCreateLinearIssue = (runId: string) => {
    setSelectedRunId(runId);
    setIsLinearModalOpen(true);
  };

  const handleLinearIssueSuccess = (_issueUrl: string) => {
    // TODO: Show success notification with link to Linear issue
  };

  // Handle re-run for test runs
  const handleReRunTest = useCallback(async (run: any) => {
    if (!run.test_slug) {
      toast.error('Unable to re-run test', {
        description: 'Test information is not available'
      });
      return;
    }

    const runId = run.id;
    setReRunningIds(prev => new Set(prev).add(runId));

    try {
      // First fetch the test to get the test ID
      const testData = await fetchTest(run.test_slug);
      if (!testData.test?.id) {
        throw new Error('Test not found');
      }

      // Trigger a new run
      const newRunResponse = await runTest(testData.test.id, {
        environment_id: run.environment_id || undefined,
        expand_scenarios: false,
      });

      // Navigate to the new run
      const newRunId = Array.isArray(newRunResponse) ? newRunResponse[0].id : newRunResponse.id;
      toast.success('Test re-run started', {
        description: 'Navigating to the new test run...'
      });

      // Navigate to the new run after a short delay
      setTimeout(() => {
        router.push(`/results/test-runs/${newRunId}/debug`);
      }, 1000);
    } catch (error) {
      console.error('Failed to re-run test:', error);
      toast.error('Failed to re-run test', {
        description: error instanceof Error ? error.message : 'Please try again'
      });
    } finally {
      setReRunningIds(prev => {
        const newSet = new Set(prev);
        newSet.delete(runId);
        return newSet;
      });
    }
  }, [router]);

  // Handle re-run for suite runs
  const handleReRunSuite = useCallback(async (run: any) => {
    if (!run.suite_id) {
      toast.error('Unable to re-run suite', {
        description: 'Suite information is not available'
      });
      return;
    }

    const runId = run.id;
    setReRunningIds(prev => new Set(prev).add(runId));

    try {
      // Trigger a new suite run
      await runSuite(run.suite_id, {
        environment_id: run.environment_id || undefined,
      });

      toast.success('Suite re-run started', {
        description: 'The suite is being executed in the background'
      });

      // Optionally navigate to the suite runs page or refresh the current page
      setTimeout(() => {
        router.refresh();
      }, 1000);
    } catch (error) {
      console.error('Failed to re-run suite:', error);
      toast.error('Failed to re-run suite', {
        description: error instanceof Error ? error.message : 'Please try again'
      });
    } finally {
      setReRunningIds(prev => {
        const newSet = new Set(prev);
        newSet.delete(runId);
        return newSet;
      });
    }
  }, [router]);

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

  // Calculate aggregate metrics based on what's being shown
  const displayedRuns = showStandaloneTests ? filteredStandaloneRuns : filteredSuiteRuns;
  const totalRuns = displayedRuns.length;
  const failedRuns = displayedRuns.filter(run => run.status === 'failed').length;
  const runningRuns = displayedRuns.filter(run => run.status === 'running').length;
  const completedRuns = displayedRuns.filter(run => run.status === 'completed').length;
  const successRate = (completedRuns + failedRuns) > 0 ? Math.round((completedRuns / (completedRuns + failedRuns)) * 100) : 0;

  // Get status icon and color
  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'completed':
      case 'passed':
        return <CheckCircle2 className="h-4 w-4 text-green-600" />;
      case 'failed':
      case 'aborted':
        return <XCircle className="h-4 w-4 text-red-600" />;
      case 'running':
        return <Activity className="h-4 w-4 text-blue-600" />;
      case 'queued':
        return <Timer className="h-4 w-4 text-yellow-600" />;
      default:
        return null;
    }
  };

  // Toggle suite expansion
  const toggleSuiteExpansion = (suiteId: string) => {
    setExpandedSuiteIds(prev => {
      const newSet = new Set(prev);
      if (newSet.has(suiteId)) {
        newSet.delete(suiteId);
      } else {
        newSet.add(suiteId);
      }
      return newSet;
    });
  };

  // Suite run row with expansion capability
  const SuiteRunRow = ({ suiteRun }: { suiteRun: any }) => {
    const isExpanded = expandedSuiteIds.has(suiteRun.id);
    const { data: childRuns = [], isLoading: isLoadingChildRuns } = useSuiteRunChildRuns(
      suiteRun.suite_id || null,
      isExpanded ? suiteRun.id : null
    );

    return (
      <>
        <RunRow run={suiteRun} isSuite={true} isExpandable={true} isExpanded={isExpanded} onToggleExpand={() => toggleSuiteExpansion(suiteRun.id)} />
        {isExpanded && (
          <>
            {isLoadingChildRuns ? (
              <div className="pl-12 pr-4 py-2 border-b border-gray-100 bg-gray-50/50">
                <div className="text-xs text-gray-500">Loading test runs...</div>
              </div>
            ) : (
              childRuns.map((childRun: any) => (
                <div key={childRun.id} className="pl-8">
                  <RunRow run={childRun} isSuite={false} isChildRun={true} />
                </div>
              ))
            )}
          </>
        )}
      </>
    );
  };

  // Compact run row component
  const RunRow = ({ run, isSuite = false, isExpandable = false, isExpanded = false, onToggleExpand, isChildRun = false }: {
    run: any;
    isSuite?: boolean;
    isExpandable?: boolean;
    isExpanded?: boolean;
    onToggleExpand?: () => void;
    isChildRun?: boolean;
  }) => {
    const isRunning = run.status === 'running';
    const isFailed = run.status === 'failed' || run.status === 'aborted';

    return (
      <div
        className={cn(
          "group flex items-center gap-3 px-4 py-2.5 cursor-pointer border-b border-gray-100 transition-all duration-150",
          isFailed ? "hover:bg-red-50/40 hover:border-red-200" : "hover:bg-gray-50",
          isChildRun && "bg-gray-50/30 hover:bg-gray-100/50"
        )}
        onClick={() => {
          if (isExpandable) {
            onToggleExpand?.();
          } else if (!isChildRun) {
            router.push(isSuite ? `/results/suite-runs/${run.id}` : `/results/test-runs/${run.id}/debug`);
          } else {
            router.push(`/results/test-runs/${run.id}/debug`);
          }
        }}
      >
        {/* Expansion chevron for suites */}
        {isExpandable && (
          <div
            className="flex-shrink-0 p-0.5 hover:bg-gray-200 rounded transition-all duration-150"
            onClick={(e) => {
              e.stopPropagation();
              onToggleExpand?.();
            }}
          >
            <ChevronRight className={cn(
              "h-3.5 w-3.5 text-gray-500 transition-transform",
              isExpanded && "rotate-90"
            )} />
          </div>
        )}

        {/* Type icon */}
        <div className="flex-shrink-0">
          {isSuite ? (
            <Package className="h-4 w-4 text-gray-400" />
          ) : (
            <FileText className="h-4 w-4 text-gray-400" />
          )}
        </div>

        {/* Status icon */}
        <div className="flex-shrink-0">
          {getStatusIcon(run.status)}
        </div>

        {/* Main content */}
        <div className="flex-1 min-w-0 flex items-center gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="font-medium text-sm text-gray-900 truncate">
                {isSuite ? run.suite_name : run.test_name || `Test Run ${run.id.slice(0, 8)}`}
              </span>
              {isRunning && (
                <div className="flex items-center gap-1">
                  <div className="w-1.5 h-1.5 bg-blue-500 rounded-full animate-pulse" />
                  <span className="text-xs text-blue-600">Running</span>
                </div>
              )}
            </div>
            {isFailed && run.error_message && (
              <p className="text-xs text-red-600 truncate mt-0.5">
                {run.error_message}
              </p>
            )}
          </div>

          {/* Test results for suites */}
          {isSuite && run.test_results && (
            <div className="flex items-center gap-3 text-xs">
              {run.test_results.passed > 0 && (
                <span className="text-green-600">{run.test_results.passed} passed</span>
              )}
              {run.test_results.failed > 0 && (
                <span className="text-red-600">{run.test_results.failed} failed</span>
              )}
              {run.test_results.total > 0 && (
                <span className="text-gray-500">of {run.test_results.total}</span>
              )}
            </div>
          )}

          {/* Metadata */}
          <div className="flex items-center gap-4 text-xs text-gray-500">
            <span>{formatDuration(run.duration_ms)}</span>
            <span>{formatRelativeOrAbsoluteTime(run.started_at || undefined)}</span>
            {getTriggerBadge(run.trigger)}
          </div>
        </div>

        {/* Actions */}
        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-all duration-150" onClick={(e) => e.stopPropagation()}>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 w-7 p-0 hover:bg-gray-200"
            onClick={(e) => {
              e.stopPropagation();
              if (isSuite) {
                handleReRunSuite(run);
              } else {
                handleReRunTest(run);
              }
            }}
            disabled={reRunningIds.has(run.id)}
          >
            {reRunningIds.has(run.id) ? (
              <Loader2 className="h-3 w-3 animate-spin" />
            ) : (
              <RefreshCw className="h-3 w-3" />
            )}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="h-7 w-7 p-0 hover:bg-gray-200">
                <MoreHorizontal className="h-3 w-3" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild>
                <Link href={isSuite ? `/results/suite-runs/${run.id}` : `/results/test-runs/${run.id}/debug`}>
                  <ExternalLink className="mr-2 h-3 w-3" />
                  View Details
                </Link>
              </DropdownMenuItem>
              {run.status === 'failed' && (
                <DropdownMenuItem onClick={() => handleCreateLinearIssue(run.id)}>
                  <GitBranch className="mr-2 h-3 w-3" />
                  Create Linear Issue
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                onClick={() => {
                  if (isSuite) {
                    handleReRunSuite(run);
                  } else {
                    handleReRunTest(run);
                  }
                }}
                disabled={reRunningIds.has(run.id)}
              >
                {reRunningIds.has(run.id) ? (
                  <Loader2 className="mr-2 h-3 w-3 animate-spin" />
                ) : (
                  <Play className="mr-2 h-3 w-3" />
                )}
                Re-run {isSuite ? 'Suite' : 'Test'}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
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
      <div className="space-y-4">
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

        {/* Improved minimal stats row */}
        <div className="flex items-center gap-8 pb-2">
          <div className="flex flex-col">
            <span className="text-2xl font-semibold text-foreground">{totalRuns}</span>
            <span className="text-xs text-muted-foreground uppercase tracking-wider">Total</span>
          </div>

          <div className="h-8 w-px bg-border" />

          <div className="flex flex-col">
            <span className="text-2xl font-semibold text-foreground">{completedRuns}</span>
            <span className="text-xs text-muted-foreground uppercase tracking-wider">Passed</span>
          </div>

          {failedRuns > 0 && (
            <>
              <div className="h-8 w-px bg-border" />
              <div className="flex flex-col">
                <span className="text-2xl font-semibold text-foreground">{failedRuns}</span>
                <span className="text-xs text-muted-foreground uppercase tracking-wider">Failed</span>
              </div>
            </>
          )}

          {runningRuns > 0 && (
            <>
              <div className="h-8 w-px bg-border" />
              <div className="flex flex-col">
                <span className="text-2xl font-semibold text-foreground">{runningRuns}</span>
                <span className="text-xs text-muted-foreground uppercase tracking-wider">Running</span>
              </div>
            </>
          )}

          <div className="h-8 w-px bg-border" />

          <div className="flex flex-col">
            <span className="text-2xl font-semibold text-foreground">{successRate}%</span>
            <span className="text-xs text-muted-foreground uppercase tracking-wider">Success</span>
          </div>
        </div>

        {/* Filters */}
        <div className="flex items-center gap-3">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-32 h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Status</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
              <SelectItem value="failed">Failed</SelectItem>
              <SelectItem value="running">Running</SelectItem>
              <SelectItem value="queued">Queued</SelectItem>
            </SelectContent>
          </Select>

          <Select value={triggerFilter} onValueChange={setTriggerFilter}>
            <SelectTrigger className="w-36 h-8 text-xs">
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

          <div className="flex items-center space-x-4 ml-auto">
            <Switch
              id="standalone-tests"
              checked={showStandaloneTests}
              onCheckedChange={setShowStandaloneTests}
              className="h-4 w-8"
            />
            <Label htmlFor="standalone-tests" className="text-xs font-medium cursor-pointer">
              Show only standalone tests
            </Label>
          </div>
        </div>

        {/* Main content area */}
        {isLoading ? (
          <div className="flex flex-col items-center justify-center py-12">
            <div className="animate-pulse space-y-2">
              <div className="h-8 w-8 bg-gray-200 rounded-full mx-auto" />
              <div className="h-3 w-24 bg-gray-200 rounded" />
            </div>
          </div>
        ) : (showStandaloneTests ? filteredStandaloneRuns.length === 0 : filteredSuiteRuns.length === 0) ? (
          <EmptyState
            icon={FileSearch}
            title="No test runs found"
            description={
              searchQuery
                ? `No runs match "${searchQuery}". Try adjusting your search.`
                : showStandaloneTests
                ? 'Run individual tests to see results here.'
                : 'Run a test suite to see results here.'
            }
            variant="subtle"
            action={
              !searchQuery
                ? {
                    label: showStandaloneTests ? 'Run a Test' : 'Run a Suite',
                    onClick: () => router.push(showStandaloneTests ? '/tests' : '/suites'),
                  }
                : undefined
            }
          />
        ) : (
          <div className="border rounded-lg overflow-hidden">
            {showStandaloneTests ? (
              /* Show only standalone test runs */
              filteredStandaloneRuns.map((run) => (
                <RunRow key={run.id} run={run} isSuite={false} />
              ))
            ) : (
              /* Show only suite runs */
              filteredSuiteRuns.map((suiteRun) => (
                <SuiteRunRow key={suiteRun.id} suiteRun={suiteRun} />
              ))
            )}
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

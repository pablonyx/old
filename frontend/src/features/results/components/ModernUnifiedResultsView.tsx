'use client';

import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import '../styles/modern-results.css';
import { toast } from 'sonner';
import {
  AlertCircle,
  Sparkles,
  Search,
  RefreshCw,
  Share2,
  Download,
  CheckCircle2,
  XCircle,
  PlayCircle,
  MousePointer,
  Code,
  Copy,
  ClipboardPaste,
  ClipboardCopy,
  Clock,
  Terminal,
  Globe,
  AlertTriangle,
  Activity,
  Layers,
  Brain,
  X,
  Keyboard,
  Bot,
  FileCode,
  Loader,
  FileUp,
  MessageCircle,
  Box,
  FileSearch,
  List,
  ListFilter,
  Hand,
  Save,
  Database,
  Loader2
} from 'lucide-react';
import {
  DashboardLayout,
  Button,
  Input,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger
} from '@/shared/ui';
import { ReRunModal } from './ReRunModal';

import { useRun } from '../hooks';
import { useReplayManifest, useFrameManifest, useReplayTimeline, useRrwebEvents } from '@/features/replay/hooks';
import { formatDuration } from '@/features/runs/lib/utils';
import { UniversalReplayPlayer, PlayerHandle } from '@/features/replay/components/UniversalReplayPlayer';
import { ConsoleViewer } from '@/features/runs/components/ConsoleViewer';
import { NetworkViewer } from '@/features/runs/components/NetworkViewer';
import { ErrorDetailsViewer } from '@/features/runs/components/ErrorDetailsViewer';
import { AIFailureAnalysisComponent } from '@/features/runs/components/AIFailureAnalysis';
import KeystoneBasicLoader from '@/shared/ui/loader';
import { cn } from '@/lib/utils';
import { fetchTest, runTest } from '@/features/tests/api';
import { useRouter } from 'next/navigation';
import { AIFailureAnalysis } from '@/types/ai-failure-analysis';
import { formatRelativeOrAbsoluteTime } from '@/shared/utils/time';

interface ModernUnifiedResultsViewProps {
  runId: string;
}

// Custom Scroll icon component
const ScrollIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 5v14" />
    <path d="m19 12-7 7-7-7" />
  </svg>
);

// Custom Email icon components
const EmailCreateIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="2" y="4" width="20" height="16" rx="2"></rect>
    <path d="m22 7-10 5L2 7"></path>
    <line x1="12" y1="12" x2="12" y2="16"></line>
    <line x1="10" y1="14" x2="14" y2="14"></line>
  </svg>
);

const EmailWaitIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="2" y="4" width="20" height="16" rx="2"></rect>
    <path d="m22 7-10 5L2 7"></path>
    <path d="M12 16v-4"></path>
    <circle cx="12" cy="16" r="1"></circle>
  </svg>
);

const EmailExtractIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="2" y="4" width="20" height="16" rx="2"></rect>
    <path d="m22 7-10 5L2 7"></path>
    <circle cx="18" cy="16" r="3"></circle>
    <line x1="21" y1="19" x2="19.65" y2="17.65"></line>
  </svg>
);

const BrowserBackIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="15 18 9 12 15 6"></polyline>
  </svg>
);

const BrowserForwardIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <polyline points="9 18 15 12 9 6"></polyline>
  </svg>
);

// Step type configuration with icons
const stepTypeConfig: Record<string, { label: string; icon: any; color: string }> = {
  NAVIGATE: { label: 'NAVIGATE', icon: Globe, color: 'text-neutral-600' },
  CLICK: { label: 'CLICK', icon: MousePointer, color: 'text-neutral-600' },
  TYPE: { label: 'TYPE', icon: Keyboard, color: 'text-neutral-600' },
  ELEMENT_CHECK: { label: 'CHECK ELEMENT', icon: Search, color: 'text-neutral-600' },
  AI_ASSERTION: { label: 'AI ASSERT', icon: Bot, color: 'text-neutral-600' },
  JS_ASSERT: { label: 'JS ASSERT', icon: FileCode, color: 'text-neutral-600' },
  WAIT_FOR_URL: { label: 'WAIT FOR URL', icon: Loader, color: 'text-neutral-600' },
  WAIT: { label: 'WAIT', icon: Clock, color: 'text-neutral-600' },
  FILE_UPLOAD: { label: 'UPLOAD', icon: FileUp, color: 'text-neutral-600' },
  PENDING: { label: 'NATURAL LANGUAGE', icon: MessageCircle, color: 'text-neutral-600' },
  AI_NL: { label: 'AI NATURAL LANGUAGE', icon: Brain, color: 'text-neutral-600' },
  STEP_MODULE: { label: 'STEP MODULE', icon: Box, color: 'text-neutral-600' },
  SCROLL: { label: 'SCROLL', icon: ScrollIcon, color: 'text-neutral-600' },
  PAGE_CHECK: { label: 'CHECK PAGE', icon: FileSearch, color: 'text-neutral-600' },
  SELECT: { label: 'SELECT', icon: List, color: 'text-neutral-600' },
  FLEXIBLE_SELECT: { label: 'FLEXIBLE SELECT', icon: ListFilter, color: 'text-neutral-600' },
  HOVER: { label: 'HOVER', icon: Hand, color: 'text-neutral-600' },
  COPY: { label: 'COPY', icon: Copy, color: 'text-neutral-600' },
  PASTE: { label: 'PASTE', icon: ClipboardPaste, color: 'text-neutral-600' },
  COPY_TO_CLIPBOARD: { label: 'COPY TO CLIPBOARD', icon: ClipboardCopy, color: 'text-neutral-600' },
  STORE: { label: 'STORE', icon: Save, color: 'text-neutral-600' },
  RELOAD: { label: 'RELOAD', icon: RefreshCw, color: 'text-neutral-600' },
  COOKIE: { label: 'COOKIE', icon: Database, color: 'text-neutral-600' },
  EMAIL_CREATE_INBOX: { label: 'CREATE EMAIL', icon: EmailCreateIcon, color: 'text-neutral-600' },
  WAIT_FOR_EMAIL: { label: 'WAIT FOR EMAIL', icon: EmailWaitIcon, color: 'text-neutral-600' },
  EMAIL_EXTRACT: { label: 'EXTRACT EMAIL', icon: EmailExtractIcon, color: 'text-neutral-600' },
  BROWSER_BACK: { label: 'GO BACK', icon: BrowserBackIcon, color: 'text-neutral-600' },
  BROWSER_FORWARD: { label: 'GO FORWARD', icon: BrowserForwardIcon, color: 'text-neutral-600' },
};

export function ModernUnifiedResultsView({ runId }: ModernUnifiedResultsViewProps) {
  const { data: run, isLoading: runLoading, isError: runError } = useRun(runId);
  const { data: manifest, isLoading: manifestLoading } = useReplayManifest(runId);
  const { data: frameManifest, isLoading: frameManifestLoading } = useFrameManifest(runId);
  const { data: timeline, isLoading: timelineLoading } = useReplayTimeline(runId);

  // Debug: Log console/network data availability
  useEffect(() => {
    // Debug logging removed
  }, [timeline]);

  const { data: rrwebEvents, isLoading: rrwebLoading } = useRrwebEvents(runId);

  const [selectedStep, setSelectedStep] = useState<any>(null);

  const [currentPlayingStep, setCurrentPlayingStep] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [stepFilter, setStepFilter] = useState<'all' | 'failed' | 'passed'>('all');
  const [activeDebugTab, setActiveDebugTab] = useState('console');
  const playerRef = useRef<PlayerHandle>(null);
  const router = useRouter();

  // Refs for console and network log elements
  const consoleLogRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const networkLogRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  // Re-run modal state
  const [showReRunModal, setShowReRunModal] = useState(false);
  const [isReRunning, setIsReRunning] = useState(false);

  // AI Analysis modal state
  const [showAIAnalysisModal, setShowAIAnalysisModal] = useState(false);
  const [selectedErrorStep, setSelectedErrorStep] = useState<any>(null);

  // Handle re-run
  const handleReRun = useCallback(async (payload: any) => {
    if (!run?.test_slug) {
      toast.error('Unable to re-run test', {
        description: 'Test information is not available'
      });
      return;
    }

    setIsReRunning(true);
    try {
      // First fetch the test to get the test ID
      const testData = await fetchTest(run.test_slug);

      if (!testData.test?.id) {
        throw new Error('Test not found');
      }

      // Trigger a new run with the provided payload
      const newRunResponse = await runTest(testData.test.id, payload);

      // Navigate to the new run
      const newRunId = Array.isArray(newRunResponse) ? newRunResponse[0].id : newRunResponse.id;

      toast.success('Test re-run started', {
        description: 'Navigating to the new test run...'
      });

      // Navigate to the new run after a short delay
      setTimeout(() => {
        router.push(`/results/runs/${newRunId}/debug`);
      }, 1000);

    } catch (error) {
      console.error('Failed to re-run test:', error);
      toast.error('Failed to re-run test', {
        description: error instanceof Error ? error.message : 'An unexpected error occurred'
      });
    } finally {
      setIsReRunning(false);
      setShowReRunModal(false);
    }
  }, [run, router]);

  // Handle share
  const handleShare = useCallback(() => {
    const currentUrl = window.location.href;

    navigator.clipboard.writeText(currentUrl).then(() => {
      toast.success('Link copied to clipboard', {
        description: 'The test run link has been copied to your clipboard'
      });
    }).catch(() => {
      toast.error('Failed to copy link', {
        description: 'Please copy the URL from your browser address bar'
      });
    });
  }, []);

  const failedStep = manifest?.steps?.find((s: any) => s.status === 'failed');
  let fallbackError = 'Test execution failed';
  if (failedStep?.error) {
    fallbackError = typeof failedStep.error === 'string'
      ? failedStep.error
      : (failedStep.error as any).message || 'Test execution failed';
  }

  // Ensure we always have an analysis object with at least the error as root cause
  const aiFailureAnalysis: AIFailureAnalysis = (run as any)?.analysis?.overall_analysis ||
    (run as any)?.analysis?.failed_step_analysis ||
    (run as any)?.ai_failure_analysis ||
  {
    root_cause: fallbackError,
    is_flaky: false,
    suggested_fixes: [],
    selector_improvements: null,
    confidence: 'low'
  };
  // string | null = (run as any)?.analysis?.overall_analysis || (run as any)?.analysis?.failed_step_analysis || fallbackError || null;
  // End of Selection
  // Check if we have video data
  const hasVideo = (rrwebEvents && rrwebEvents.length > 0) || (frameManifest && frameManifest.totalFrames > 0);

  // Extract logs for selected step
  const stepLogs = useMemo(() => {
    if (!timeline?.entries) {
      return { console: [], network: [] };
    }

    // Create a map of stepId to step info for enrichment
    const stepMap = new Map();
    if (manifest?.steps) {
      manifest.steps.forEach((step: any) => {
        stepMap.set(step.stepId, {
          type: step.type,
          description: step.description,
          status: step.status
        });
      });
    }

    // Get ALL console logs (not filtered by step)
    const allConsoleEntries = timeline.entries
      .filter((entry: any) => entry.type === 'console')
      .map((entry: any) => ({
        timestamp: entry.timestamp,
        level: entry.data?.level || 'info',
        message: entry.data?.message || '',
        details: entry.data?.args || entry.data?.stackTrace,
        stepId: entry.data?.stepId,
        stepInfo: entry.data?.stepId ? stepMap.get(entry.data.stepId) : null
      }))
      .sort((a: any, b: any) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());

    // Get ALL network requests (not filtered by step)
    const allNetworkEntries = timeline.entries
      .filter((entry: any) => entry.type === 'network')
      .map((entry: any) => {
        const data = entry.data;
        return {
          startedDateTime: entry.timestamp,
          time: data.duration || 0,
          request: {
            method: data.method || 'GET',
            url: data.url || '',
            headers: Object.entries(data.requestHeaders || {}).map(([name, value]) => ({
              name,
              value: String(value)
            })),
            postData: data.requestBody ? {
              mimeType: data.requestHeaders?.['content-type'] || 'application/octet-stream',
              text: data.requestBody
            } : undefined,
          },
          response: {
            status: data.status || 0,
            statusText: data.statusText || '',
            headers: Object.entries(data.responseHeaders || {}).map(([name, value]) => ({
              name,
              value: String(value)
            })),
            content: {
              size: data.size || 0,
              mimeType: data.contentType || 'text/plain',
              text: data.responseText || undefined,
            },
          },
          stepId: data.stepId,
          stepInfo: data.stepId ? stepMap.get(data.stepId) : null
        };
      })
      .sort((a: any, b: any) => new Date(a.startedDateTime).getTime() - new Date(b.startedDateTime).getTime());

    return { console: allConsoleEntries, network: allNetworkEntries };
  }, [timeline, manifest]);

  // Filter steps based on search and filter
  const filteredSteps = useMemo(() => {
    if (!manifest?.steps) return [];

    return manifest.steps.filter((step: any) => {
      // Apply status filter
      if (stepFilter === 'failed' && step.status !== 'failed') return false;
      if (stepFilter === 'passed' && step.status !== 'passed') return false;

      // Apply search filter
      if (searchQuery) {
        const query = searchQuery.toLowerCase();
        const stepType = step.type?.toLowerCase() || '';
        const description = step.description?.toLowerCase() || '';
        const error = step.error?.message?.toLowerCase() || '';

        return stepType.includes(query) || description.includes(query) || error.includes(query);
      }

      return true;
    });
  }, [manifest?.steps, stepFilter, searchQuery]);

  // Count error logs
  const errorCount = useMemo(() => {
    return stepLogs.console.filter(log => log.level === 'error').length;
  }, [stepLogs]);

  // Create enriched timeline with rrTime from stored_vars
  const enrichedTimeline = useMemo(() => {
    if (!timeline?.entries) {
      return [];
    }

    // Try to get rrTime from multiple sources
    const stepRrTimeMap = new Map<string, number>();

    // First, try from manifest steps (they use 'storedVars' not 'stored_vars')
    if (manifest?.steps) {
      manifest.steps.forEach((step: any) => {
        // Backend uses 'storedVars' (camelCase)
        if (step.storedVars?.__rrTime !== undefined) {
          stepRrTimeMap.set(step.stepId, step.storedVars.__rrTime);
        } else if (step.stored_vars?.__rrTime !== undefined) {
          // Fallback to snake_case just in case
          stepRrTimeMap.set(step.stepId, step.stored_vars.__rrTime);
        }
      });
    }

    // Second, try from run.step_results (if available)
    if (run?.step_results) {
      run.step_results.forEach((stepResult: any) => {
        if (stepResult.stored_vars?.__rrTime !== undefined) {
          // We need to construct the stepId from the action_id
          // action_id format: "step-690-2-0-7a229f93-f81b-4b1e-876f-7edade94a7bf"
          const stepId = stepResult.action_id;
          if (stepId) {
            stepRrTimeMap.set(stepId, stepResult.stored_vars.__rrTime);
          }
        }
      });
    }

    // Enrich timeline entries with rrTime
    return timeline.entries.map((entry: any) => {
      if (entry.type === 'step_start' && entry.data?.stepId) {
        const rrTime = stepRrTimeMap.get(entry.data.stepId);
        if (rrTime !== undefined && entry.rrTime === undefined) {
          return { ...entry, rrTime };
        }
      }
      return entry;
    });
  }, [timeline, manifest, run]);

  // Select first step by default
  useEffect(() => {
    if (manifest?.steps && manifest.steps.length > 0 && !selectedStep) {
      setSelectedStep(manifest.steps[0]);
    }
  }, [manifest, selectedStep]);

  // Auto-switch to errors tab if viewing failed step
  useEffect(() => {
    if (selectedStep?.status === 'failed') {
      setActiveDebugTab('errors');
    }
  }, [selectedStep]);

  // Auto-scroll when tab changes
  useEffect(() => {
    if (selectedStep?.stepId) {
      setTimeout(() => {
        if (activeDebugTab === 'console') {
          const logElement = consoleLogRefs.current.get(selectedStep.stepId);
          logElement?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else if (activeDebugTab === 'network') {
          const logElement = networkLogRefs.current.get(selectedStep.stepId);
          logElement?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 100);
    }
  }, [activeDebugTab, selectedStep]);

  // Handle ref callbacks for console logs
  const handleConsoleLogRef = useCallback((stepId: string, index: number, element: HTMLDivElement | null) => {
    if (element) {
      consoleLogRefs.current.set(stepId, element);
    } else {
      consoleLogRefs.current.delete(stepId);
    }
  }, []);

  // Handle ref callbacks for network logs
  const handleNetworkLogRef = useCallback((stepId: string, index: number, element: HTMLDivElement | null) => {
    if (element) {
      networkLogRefs.current.set(stepId, element);
    } else {
      networkLogRefs.current.delete(stepId);
    }
  }, []);

  // Handle step click - seek video and scroll to logs
  const handleStepClick = useCallback((step: any) => {
    setSelectedStep(step);
    if (playerRef.current && step.stepId) {
      playerRef.current.seekStep(step.stepId);
    }

    // Auto-scroll to the first log for this step based on active tab
    if (step.stepId) {
      setTimeout(() => {
        if (activeDebugTab === 'console') {
          const logElement = consoleLogRefs.current.get(step.stepId);
          logElement?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else if (activeDebugTab === 'network') {
          const logElement = networkLogRefs.current.get(step.stepId);
          logElement?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
      }, 100); // Small delay to ensure tab content is rendered
    }
  }, [activeDebugTab]);

  // Handle video step change
  const handleVideoStepChange = useCallback((stepId: string | null) => {
    setCurrentPlayingStep(stepId);
    if (stepId && manifest?.steps) {
      const step = manifest.steps.find((s: any) => s.stepId === stepId);
      if (step) {
        setSelectedStep(step);
      }
    }
  }, [manifest]);

  const isLoading = runLoading || manifestLoading || frameManifestLoading || timelineLoading || rrwebLoading;

  if (isLoading) {
    return (
      <DashboardLayout title="Loading...">
        <div className="-mx-4 -my-2 md:-mx-6 h-[calc(100vh-3rem-3rem)] flex items-center justify-center ">
          <KeystoneBasicLoader />
        </div>
      </DashboardLayout>
    );
  }

  // Handle API errors (e.g., 404 Not Found)
  if (runError) {
    return (
      <DashboardLayout title="Run Not Found">
        <div className="-mx-4 -my-2 md:-mx-6 h-[calc(100vh-3rem-3rem)] flex items-center justify-center">
          <div className="text-center">
            <h2 className="text-2xl font-bold text-gray-900">Run not found</h2>
            <p className="text-gray-600 mt-2">The requested run could not be found.</p>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  // Handle runs with system_exception status
  if (run && (run.status as string) === 'system_exception') {
    return (
      <DashboardLayout title="System Exception">
        <div className="-mx-4 -my-2 md:-mx-6 h-[calc(100vh-3rem-3rem)] flex items-center justify-center">
          <div className="text-center">
            <AlertCircle className="w-16 h-16 text-red-500 mx-auto mb-4" />
            <h2 className="text-2xl font-bold text-gray-900">System Exception</h2>
            <p className="text-gray-600 mt-2">This test run encountered a platform error before execution could begin.</p>
            <p className="text-sm text-gray-500 mt-4">Run ID: {runId}</p>
            {(run as any).error_summary && (
              <div className="mt-6 max-w-2xl mx-auto">
                <div className="bg-red-50 border border-red-200 rounded-lg p-4 text-left">
                  <h3 className="text-sm font-medium text-red-800 mb-2">Error Details:</h3>
                  <p className="text-sm text-red-700">{(run as any).error_summary}</p>
                </div>
              </div>
            )}
            <div className="mt-6 flex gap-4 justify-center">
              <Button
                variant="outline"
                size="sm"
                onClick={() => router.push('/results')}
              >
                Back to Results
              </Button>
              {run.test_slug && (
                <Button
                  variant="default"
                  size="sm"
                  className="gap-2"
                  onClick={() => setShowReRunModal(true)}
                  disabled={isReRunning}
                >
                  <RefreshCw className={cn("w-4 h-4", isReRunning && "animate-spin")} />
                  {isReRunning ? 'Re-running...' : 'Re-run Test'}
                </Button>
              )}
            </div>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  // Handle runs that are still in progress
  if (run && (run.status === 'running' || run.status === 'queued')) {
    return (
      <DashboardLayout title="Test Running">
        <div className="-mx-4 -my-2 md:-mx-6 h-[calc(100vh-3rem-3rem)] flex items-center justify-center">
          <div className="text-center">
            <div className="mb-6">
              <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-blue-100 animate-pulse">
                <div className="w-8 h-8 border-3 border-blue-600 border-t-transparent rounded-full animate-spin" />
              </div>
            </div>
            <h2 className="text-2xl font-bold text-gray-900">
              Test {run.status === 'queued' ? 'Queued' : 'Running'}
            </h2>
            <p className="text-gray-600 mt-2">
              {run.status === 'queued'
                ? 'Your test is queued and will start shortly.'
                : 'Your test is currently executing. This page will update when results are available.'}
            </p>
            <p className="text-sm text-gray-500 mt-4">Run ID: {runId}</p>
            {run.started_at && run.status === 'running' && (
              <p className="text-sm text-gray-500 mt-2">
                Started {formatRelativeOrAbsoluteTime(run.started_at)}
              </p>
            )}
            <div className="mt-6 flex gap-4 justify-center">
              <Button
                variant="outline"
                size="sm"
                onClick={() => window.location.reload()}
              >
                <RefreshCw className="w-4 h-4 mr-2" />
                Refresh
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => router.push('/results')}
              >
                Back to Results
              </Button>
            </div>
            <p className="text-xs text-gray-400 mt-4">
              Tip: This page will automatically refresh in a future update.
            </p>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  // Handle missing manifest (but run exists)
  if (!run || !manifest) {
    return (
      <DashboardLayout title="Run Data Unavailable">
        <div className="-mx-4 -my-2 md:-mx-6 h-[calc(100vh-3rem-3rem)] flex items-center justify-center">
          <div className="text-center">
            <AlertCircle className="w-16 h-16 text-amber-500 mx-auto mb-4" />
            <h2 className="text-2xl font-bold text-gray-900">Run data unavailable</h2>
            <p className="text-gray-600 mt-2">
              {run ? 'The test run completed but execution data could not be retrieved.' : 'The test run exists but no execution data is available.'}
            </p>
            {run && (
              <>
                <p className="text-sm text-gray-500 mt-4">Run ID: {runId}</p>
                <p className="text-sm text-gray-500 mt-2">Status: {run.status}</p>
              </>
            )}
            <div className="mt-6 flex gap-4 justify-center">
              <Button
                variant="outline"
                size="sm"
                onClick={() => router.push('/results')}
              >
                Back to Results
              </Button>
              {run?.test_version_id && (
                <Button
                  variant="default"
                  size="sm"
                  onClick={handleReRun}
                  disabled={isReRunning}
                >
                  {isReRunning ? (
                    <>
                      <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                      Re-running...
                    </>
                  ) : (
                    <>
                      <RefreshCw className="w-4 h-4 mr-2" />
                      Re-run Test
                    </>
                  )}
                </Button>
              )}
            </div>
          </div>
        </div>
      </DashboardLayout>
    );
  }

  const passedSteps = manifest.steps.filter((s: any) => s.status === 'passed').length;
  const failedSteps = manifest.steps.filter((s: any) => s.status === 'failed').length;

  return (
    <DashboardLayout
      noPadding
      breadcrumbs={[
        { label: 'Results', href: '/results' },
        { label: 'Test Runs', href: '/results?type=test' },
        { label: `Run #${runId.slice(-8)}` }
      ]}
    >
      {/* Full height container */}
      <div className="h-[calc(100vh-3rem-3rem)] flex flex-col overflow-hidden">
        {/* Header - Fixed height */}
        <div className="bg-white border-b px-6 h-[60px] flex items-center flex-shrink-0">
          <div className="flex items-center justify-between w-full">
            <div className="flex items-center gap-4">
              <div className="flex items-center gap-2">
                {run.status === 'failed' ? (
                  <div className="w-2 h-2 bg-red-500 rounded-full pulse-subtle" />
                ) : run.status === 'completed' ? (
                  <div className="w-2 h-2 bg-green-500 rounded-full" />
                ) : (
                  <div className="w-2 h-2 bg-gray-400 rounded-full" />
                )}
                <h1 className="text-lg font-semibold text-gray-900">
                  Test Run #{runId.slice(-8)}
                </h1>
              </div>
              <div className="flex items-center gap-2 text-sm text-gray-500">
                <Clock className="w-4 h-4" />
                <span>{formatDuration(run.duration_ms || 0)}</span>
              </div>

              {/* Test Failure Summary - Clickable */}
              {run.status === 'failed' && failedStep && (
                <div
                  className="flex items-center gap-2 px-3 py-1.5 bg-red-50 rounded-md cursor-pointer hover:bg-red-100 transition-colors group ml-4"
                  onClick={() => setShowAIAnalysisModal(true)}
                >
                  <AlertCircle className="h-4 w-4 text-red-600 flex-shrink-0" />
                  <span className="text-xs text-red-700 truncate max-w-xs">
                    {fallbackError}
                  </span>
                  {(run as any).ai_failure_analysis && (
                    <Brain className="h-3.5 w-3.5 text-blue-600 flex-shrink-0" />
                  )}
                  <span className="text-red-400 group-hover:text-red-600">...</span>
                </div>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="gap-2"
                onClick={() => setShowReRunModal(true)}
                disabled={isReRunning}
              >
                <RefreshCw className={cn("w-4 h-4", isReRunning && "animate-spin")} />
                {isReRunning ? 'Re-running...' : 'Re-run'}
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="gap-2"
                onClick={handleShare}
              >
                <Share2 className="w-4 h-4" />
                Share
              </Button>
              <Button variant="outline" size="sm" className="gap-2">
                <Download className="w-4 h-4" />
                Export
              </Button>
            </div>
          </div>
        </div>

        {/* Main Content Area - Takes remaining space */}
        <div className="flex-1 flex overflow-hidden min-h-0">
          {/* Left Panel - Steps - Fixed 400px width */}
          <div className="w-[400px] bg-white border-r flex flex-col overflow-hidden">
            {/* Step Stats */}
            <div className="px-4 py-3 border-b bg-white flex-shrink-0">
              <div className="flex items-center gap-4 text-sm">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-green-600" />
                  <span className="font-medium text-gray-700">{passedSteps} passed</span>
                </div>
                {failedSteps > 0 && (
                  <div className="flex items-center gap-2">
                    <XCircle className="w-4 h-4 text-red-600" />
                    <span className="font-medium text-gray-700">{failedSteps} failed</span>
                  </div>
                )}
                <div className="flex items-center gap-2 text-gray-500">
                  <Layers className="w-4 h-4" />
                  <span>{manifest.steps.length} total</span>
                </div>
              </div>
            </div>

            {/* Search and Filter */}
            <div className="px-4 py-3 border-b space-y-3 flex-shrink-0">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-4 h-4" />
                <Input
                  type="text"
                  placeholder="Search steps..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 h-9 bg-gray-50 border-gray-200 focus:bg-white transition-colors"
                />
              </div>
              <div className="flex gap-2">
                <button
                  onClick={() => setStepFilter('all')}
                  className={cn(
                    "px-3 py-1.5 text-xs font-medium rounded-md transition-all",
                    stepFilter === 'all'
                      ? "bg-gray-900 text-white"
                      : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                  )}
                >
                  All
                </button>
                <button
                  onClick={() => setStepFilter('failed')}
                  className={cn(
                    "px-3 py-1.5 text-xs font-medium rounded-md transition-all",
                    stepFilter === 'failed'
                      ? "bg-red-600 text-white"
                      : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                  )}
                >
                  Failed
                </button>
                <button
                  onClick={() => setStepFilter('passed')}
                  className={cn(
                    "px-3 py-1.5 text-xs font-medium rounded-md transition-all",
                    stepFilter === 'passed'
                      ? "bg-green-600 text-white"
                      : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                  )}
                >
                  Passed
                </button>
              </div>
            </div>


            {/* Steps List - Scrollable */}
            <div className="flex-1 overflow-y-auto custom-scrollbar min-h-0 bg-gray-50">
              <div className="p-3 space-y-2">
                {filteredSteps.map((step: any) => {
                  const stepConfig = stepTypeConfig[step.type] || {
                    label: step.type,
                    icon: Code,
                    color: 'text-gray-600'
                  };
                  const Icon = stepConfig.icon;

                  return (
                    <div
                      key={step.stepId}
                      onClick={() => handleStepClick(step)}
                      className={cn(
                        "step-card group px-3 py-2.5 rounded-lg cursor-pointer transition-all duration-150",
                        "border",
                        selectedStep?.stepId === step.stepId && step.status === 'failed'
                          ? "bg-red-50 border-red-500 shadow-md ring-2 ring-red-500 ring-opacity-50"
                          : selectedStep?.stepId === step.stepId
                            ? "bg-blue-50 border-blue-500 shadow-md ring-2 ring-blue-500 ring-opacity-50"
                            : step.status === 'failed'
                              ? "bg-red-50 border-red-200 hover:bg-red-100 hover:border-red-300 hover:shadow-sm"
                              : "bg-white border-gray-200 hover:border-gray-300 hover:shadow-sm",
                        currentPlayingStep === step.stepId && "ring-2 ring-blue-400 ring-offset-1"
                      )}
                    >
                      <div className="flex items-start gap-3">
                        {/* Icon with background */}
                        <div className={cn(
                          "p-1.5 rounded-md transition-colors",
                          step.status === 'failed'
                            ? "bg-red-100/50"
                            : selectedStep?.stepId === step.stepId
                              ? "bg-gray-100"
                              : "bg-gray-50 group-hover:bg-gray-100"
                        )}>
                          <Icon className={cn("w-4 h-4", stepConfig.color)} />
                        </div>

                        {/* Content */}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <span className={cn(
                              "text-[11px] font-semibold tracking-wide uppercase",
                              stepConfig.color
                            )}>
                              {stepConfig.label}
                            </span>
                            {step.is_nl_generated && (
                              <Sparkles className="w-3 h-3 text-blue-500" />
                            )}
                          </div>
                          {step.description && (
                            <p className="text-sm text-gray-700 mt-1 leading-relaxed">
                              {step.description}
                            </p>
                          )}
                          {step.status === 'failed' && step.error && (
                            <div
                              className="mt-2 text-xs text-red-600 bg-red-50 rounded-md px-2.5 py-1.5 border border-red-200 cursor-pointer hover:bg-red-100 transition-colors group flex items-center justify-between"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedErrorStep(step);
                                setShowAIAnalysisModal(true);
                              }}
                            >
                              <span className="truncate">{step.error.message || 'Step failed'}</span>
                              <span className="text-red-400 group-hover:text-red-600 ml-2">...</span>
                            </div>
                          )}
                        </div>

                        {/* Duration */}
                        <span className="text-xs text-gray-500 tabular-nums font-medium">
                          {formatDuration(step.duration || 0)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right Panel - Video */}
          <div className="flex-1 video-player-container relative overflow-hidden flex items-center justify-center min-h-0">
            {hasVideo ? (
              <UniversalReplayPlayer
                ref={playerRef}
                events={rrwebEvents}
                frameManifest={frameManifest}
                timeline={enrichedTimeline}
                runId={runId}
                onStepChange={handleVideoStepChange}
                className="h-full w-full"
              />
            ) : (
              <div className="h-full flex items-center justify-center text-gray-500">
                <div className="text-center">
                  <PlayCircle className="w-12 h-12 mx-auto mb-3 text-gray-400" />
                  <p className="text-base font-medium text-gray-300">No video replay available</p>
                  <p className="text-sm mt-1 text-gray-500">This test run does not have video recording enabled</p>
                </div>
              </div>
            )}

            {/* Video Controls Overlay */}
            {hasVideo && currentPlayingStep && (
              <div className="absolute bottom-4 left-4 right-4 bg-black/70 backdrop-blur-sm rounded-lg px-4 py-2">
                <p className="text-xs text-white/80">
                  Playing: Step {manifest.steps.findIndex((s: any) => s.stepId === currentPlayingStep) + 1}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Debug Panel - Fixed 300px at bottom */}
        <div className="h-[300px] bg-white border-t flex-shrink-0">
          <div className="h-full flex flex-col">
            {/* Debug Panel Header */}
            <div className="flex items-center justify-between px-4 py-2 border-b bg-gray-50">
              <Tabs value={activeDebugTab} onValueChange={setActiveDebugTab} className="flex-1">
                <TabsList className="h-8 bg-transparent p-0 gap-4">
                  <TabsTrigger
                    value="console"
                    className="data-[state=active]:bg-white data-[state=active]:shadow-sm h-7 px-3 text-xs gap-1.5"
                  >
                    <Terminal className="w-3.5 h-3.5" />
                    Console
                    {stepLogs.console.length > 0 && (
                      <span className="ml-1 px-1.5 py-0.5 text-[10px] bg-gray-200 rounded-full">
                        {stepLogs.console.length}
                      </span>
                    )}
                  </TabsTrigger>
                  <TabsTrigger
                    value="network"
                    className="data-[state=active]:bg-white data-[state=active]:shadow-sm h-7 px-3 text-xs gap-1.5"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    Network
                    {stepLogs.network.length > 0 && (
                      <span className="ml-1 px-1.5 py-0.5 text-[10px] bg-gray-200 rounded-full">
                        {stepLogs.network.length}
                      </span>
                    )}
                  </TabsTrigger>
                  <TabsTrigger
                    value="errors"
                    className="data-[state=active]:bg-white data-[state=active]:shadow-sm h-7 px-3 text-xs gap-1.5"
                  >
                    <AlertTriangle className="w-3.5 h-3.5" />
                    Errors
                    {errorCount > 0 && (
                      <span className="ml-1 px-1.5 py-0.5 text-[10px] bg-red-100 text-red-600 rounded-full">
                        {errorCount}
                      </span>
                    )}
                  </TabsTrigger>
                  <TabsTrigger
                    value="performance"
                    className="data-[state=active]:bg-white data-[state=active]:shadow-sm h-7 px-3 text-xs gap-1.5"
                  >
                    <Activity className="w-3.5 h-3.5" />
                    Performance
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            </div>

            {/* Debug Content */}
            <div className="flex-1 overflow-hidden">
              <Tabs value={activeDebugTab} className="h-full">
                <TabsContent value="console" className="h-full m-0 overflow-hidden">
                  <div className="h-full overflow-y-auto custom-scrollbar bg-gray-50">
                    {stepLogs.console.length > 0 ? (
                      <div className="font-mono text-xs">
                        <ConsoleViewer
                          logs={stepLogs.console}
                          highlightedStepId={selectedStep?.stepId}
                          onLogRef={handleConsoleLogRef}
                        />
                      </div>
                    ) : (
                      <div className="h-full flex items-center justify-center">
                        <div className="text-center text-gray-500">
                          <Terminal className="w-8 h-8 mx-auto mb-2 text-gray-300" />
                          <p className="text-sm">No console logs captured</p>
                        </div>
                      </div>
                    )}
                  </div>
                </TabsContent>
                <TabsContent value="network" className="h-full m-0 overflow-hidden">
                  <div className="h-full overflow-hidden">
                    {stepLogs.network.length > 0 ? (
                      <NetworkViewer
                        data={{ log: { entries: stepLogs.network } }}
                        highlightedStepId={selectedStep?.stepId}
                        onLogRef={handleNetworkLogRef}
                      />
                    ) : (
                      <div className="h-full flex items-center justify-center bg-gray-50">
                        <div className="text-center text-gray-500">
                          <Globe className="w-8 h-8 mx-auto mb-2 text-gray-300" />
                          <p className="text-sm">No network requests captured</p>
                        </div>
                      </div>
                    )}
                  </div>
                </TabsContent>
                <TabsContent value="errors" className="h-full m-0 overflow-hidden">
                  <div className="h-full overflow-y-auto bg-gray-50">
                    {selectedStep?.status === 'failed' ? (
                      <div className="p-4">
                        <ErrorDetailsViewer step={selectedStep} />
                      </div>
                    ) : (
                      <div className="h-full flex items-center justify-center">
                        <div className="text-center text-gray-500">
                          <AlertCircle className="w-8 h-8 mx-auto mb-2 text-gray-300" />
                          <p className="text-sm">No errors in this step</p>
                        </div>
                      </div>
                    )}
                  </div>
                </TabsContent>
                <TabsContent value="performance" className="h-full m-0 overflow-hidden">
                  <div className="h-full bg-gray-50 flex items-center justify-center">
                    <div className="text-center text-gray-500">
                      <Activity className="w-8 h-8 mx-auto mb-2 text-gray-300" />
                      <p className="text-sm">Performance metrics coming soon</p>
                    </div>
                  </div>
                </TabsContent>
              </Tabs>
            </div>
          </div>
        </div>
      </div>

      {/* Re-run Modal with Execution Options */}
      {showReRunModal && (
        <ReRunModal
          runName={run.test_name || `Run #${runId.slice(-8)}`}
          environmentId={run.environment_id || undefined}
          onClose={() => setShowReRunModal(false)}
          onSubmit={handleReRun}
          isSubmitting={isReRunning}
        />
      )}

      {/* AI Failure Analysis Modal */}
      {showAIAnalysisModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
          <div className="bg-white rounded max-w-2xl w-full max-h-[85vh] overflow-hidden">
            <div className="p-6 border-b border-gray-100">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-medium text-gray-900">
                  AI Failure Analysis
                </h2>
                <button
                  onClick={() => {
                    setShowAIAnalysisModal(false);
                    setSelectedErrorStep(null);
                  }}
                  className="text-gray-400 hover:text-gray-600"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="overflow-y-auto max-h-[calc(85vh-80px)]">
              <div className="p-6">
                <AIFailureAnalysisComponent analysis={(run as any).ai_failure_analysis || aiFailureAnalysis} />
              </div>

              {/* Error Details Section - Show for selected error step or default to failed step */}
              {(selectedErrorStep || failedStep) && (
                <div className="px-6 pb-6">
                  <div className="pt-4 border-t border-gray-100">
                    <h3 className="text-sm font-medium text-gray-900 mb-3">Error Details</h3>
                    <ErrorDetailsViewer step={selectedErrorStep || failedStep} />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </DashboardLayout>
  );
}

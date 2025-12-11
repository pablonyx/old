'use client';

import React, { useState, useMemo, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { PlayCircle } from 'lucide-react';
import {
  Badge,
  Button,
  ScrollArea,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  DashboardLayout,
} from '@/shared/ui';

import { useRun, useReplayManifest, useNLExecutionWebSocket } from '../hooks';
import { useReplayTimeline } from '@/features/replay/hooks';
import { formatDuration } from '../lib/utils';
import { StepCard } from './StepCard';
import { ScreenshotComparison } from './ScreenshotComparison';
import { ConsoleViewer } from './ConsoleViewer';
import { NetworkViewer } from './NetworkViewer';
import { ErrorDetailsViewer } from './ErrorDetailsViewer';
import { AIFailureAnalysisComponent } from './AIFailureAnalysis';
import { NLExecutionPanel } from './NLExecutionPanel';
import { ExecutionViewer } from './ExecutionViewer';
import { useExecutionState } from '../hooks/useExecutionState';
import type { RunRead } from '@/generated';

import { BasicLoader } from '@/shared/ui/loader';

// Extend the generated RunRead type to include execution_mode
interface RunWithExecutionMode extends RunRead {
  execution_mode?: string;
}

interface RunDebugViewProps {
  runId: string;
}

export function RunDebugView({ runId }: RunDebugViewProps) {
  const router = useRouter();
  const { data: run, isLoading: runLoading } = useRun(runId);
  const { data: manifest, isLoading: manifestLoading } = useReplayManifest(runId);
  const { data: timeline } = useReplayTimeline(runId);

  // Cast run to our extended type
  const runWithMode = run as RunWithExecutionMode | undefined;

  // Connect to WebSocket for NL execution events
  const isNLExecution = runWithMode?.execution_mode === 'natural_language';
  const { events, isConnected } = useNLExecutionWebSocket(
    isNLExecution ? runId : null,
    {
      enabled: isNLExecution && ['running', 'queued'].includes(runWithMode?.status || ''),
      onMessage: (event) => {
        // Handle step created events to update the UI
        if (event.event === 'nl_step_created') {
          // Trigger a refetch of the run data to get new steps
          // React Query will handle the update automatically
        }
      },
    }
  );

  // Get execution state for regular tests (non-NL)
  const isRunning = ['running', 'queued'].includes(run?.status || '');
  const isRegularExecution = !isNLExecution && isRunning;
  const { executionState, isLive, isConnected: execConnected } = useExecutionState(
    isRegularExecution ? runId : null,
    {
      enabled: isRegularExecution
    }
  );

  const [selectedStep, setSelectedStep] = useState<any>(null);

  // Extract console logs from timeline - pre-filtered by selected step
  const parsedConsoleLogs = useMemo(() => {
    if (!timeline?.entries || !selectedStep) {
      return [];
    }

    // Find the frame range for this step
    const stepStartEntry = timeline.entries.find((entry: any) =>
      entry.type === 'step_start' && entry.data.stepId === selectedStep.stepId
    );
    const stepEndEntry = timeline.entries.find((entry: any) =>
      entry.type === 'step_end' && entry.data.stepId === selectedStep.stepId
    );

    if (!stepStartEntry) {
      return [];
    }

    const startFrame = stepStartEntry.frameNumber;
    const endFrame = stepEndEntry?.frameNumber || timeline.entries[timeline.entries.length - 1].frameNumber;

    // Filter console entries by frame number
    const filteredLogs = timeline.entries
      .filter((entry: any) => {
        if (entry.type !== 'console') return false;

        const isWithinRange = entry.frameNumber >= startFrame && entry.frameNumber <= endFrame;

        return isWithinRange;
      })
      .map((entry: any) => ({
        timestamp: new Date(selectedStep.startTime).toISOString(), // Use step time as base
        level: entry.data.level || 'info',
        message: entry.data.message || '',
        details: entry.data.args || entry.data.stackTrace
      }));

    return filteredLogs;
  }, [timeline, selectedStep]);

  // Extract network data from timeline - pre-filtered by selected step
  const networkData = useMemo(() => {
    if (!timeline?.entries || !selectedStep) return undefined;

    // Find the frame range for this step
    const stepStartEntry = timeline.entries.find((entry: any) =>
      entry.type === 'step_start' && entry.data.stepId === selectedStep.stepId
    );
    const stepEndEntry = timeline.entries.find((entry: any) =>
      entry.type === 'step_end' && entry.data.stepId === selectedStep.stepId
    );

    if (!stepStartEntry) {
      return undefined;
    }

    const startFrame = stepStartEntry.frameNumber;
    const endFrame = stepEndEntry?.frameNumber || timeline.entries[timeline.entries.length - 1].frameNumber;

    // Filter network entries by frame number
    const networkEntries = timeline.entries.filter((entry: any) => {
      if (entry.type !== 'network') return false;

      const isWithinRange = entry.frameNumber >= startFrame && entry.frameNumber <= endFrame;

      return isWithinRange;
    });

    const mappedEntries = networkEntries.map((entry: any) => {
      const data = entry.data;
      return {
        startedDateTime: new Date(selectedStep.startTime).toISOString(), // Use step time as base
        time: data.duration || 0,
        request: {
          method: data.method || 'GET',
          url: data.url || '',
          headers: Object.entries(data.requestHeaders || {}).map(([name, value]) => ({ name, value: String(value) })),
        },
        response: {
          status: data.status || 0,
          statusText: data.statusText || '',
          headers: Object.entries(data.responseHeaders || {}).map(([name, value]) => ({ name, value: String(value) })),
          content: {
            size: data.size || 0,
            mimeType: data.contentType || 'text/plain',
          },
        },
        timings: {
          wait: data.duration || 0,
        },
      };
    });

    return {
      log: {
        entries: mappedEntries
      }
    };
  }, [timeline, selectedStep]);

  // Select first step by default
  useEffect(() => {
    if (manifest?.steps && manifest.steps.length > 0 && !selectedStep) {
      setSelectedStep(manifest.steps[0]);
    }
  }, [manifest, selectedStep]);

  // Calculate step time range for filtering logs
  const stepTimeRange = useMemo(() => {
    if (!selectedStep) return null;
    return {
      start: new Date(selectedStep.startTime),
      end: new Date(selectedStep.endTime),
    };
  }, [selectedStep]);

  if (runLoading || manifestLoading) {
    return (
      <DashboardLayout title="Loading...">
        <div className="flex items-center justify-center h-64">
          <BasicLoader />

        </div>
      </DashboardLayout>
    );
  }

  if (!run || !manifest) {
    return (
      <DashboardLayout title="Run Not Found">
        <div className="text-center py-12">
          <h2 className="text-2xl font-bold text-gray-900">Run not found</h2>
          <p className="text-gray-600 mt-2">The requested run could not be found.</p>
        </div>
      </DashboardLayout>
    );
  }

  const switchToCinemaView = () => {
    router.push(`/results/test-runs/${runId}/replay`);
  };

  return (
    <DashboardLayout
      breadcrumbs={[
        { label: 'Results', href: '/results' },
        { label: 'Test Runs', href: '/results?type=test' },
        { label: `Run #${runId.slice(-8)}` }
      ]}
    >
      <div className="h-full flex flex-col">
        {/* Action bar at the top */}
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-4">
            <Badge
              variant={run.status === 'failed' ? 'danger' : run.status === 'completed' ? 'success' : 'secondary'}
            >
              {run.status}
            </Badge>
            {/* {run.is_regeneration && (
              <Badge variant="outline" className="bg-blue-50 dark:bg-blue-950 flex items-center gap-1">
                <RotateCw className="w-3 h-3" />
                AI Regenerated
              </Badge>
            )} */}
            <span className="text-sm text-muted-foreground">
              Duration: {formatDuration(run.duration_ms || 0)}
            </span>
            {/* {run.parent_run_id && (
              <a
                href={`/results/runs/${run.parent_run_id}/debug`}
                className="text-sm text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 underline"
              >
                View original failed run →
              </a>
            )} */}
          </div>
          <div className="flex items-center gap-2">
            {manifest.hasFrames && (
              <Button variant="outline" size="sm" onClick={switchToCinemaView}>
                <PlayCircle className="w-4 h-4 mr-2" />
                Watch Replay
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => router.push('/results')}
            >
              Back to Results
            </Button>
          </div>
        </div>
        {/* Main Content */}
        <div className="flex-1 flex gap-4">
          {/* Step Timeline - Left Sidebar */}
          <aside className="w-[400px] bg-stone-50 dark:bg-stone-900/50 rounded-xl shadow-sm overflow-hidden">
            <div className="p-4 border-b border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900">
              <h3 className="font-semibold text-sm">Test Steps</h3>
              <p className="text-xs text-muted-foreground mt-1">
                {manifest.steps.filter((s: any) => s.status === 'passed').length} passed, {manifest.steps.filter((s: any) => s.status === 'failed').length} failed
              </p>
            </div>
            <ScrollArea className="h-[calc(100%-73px)]">
              <div className="p-4 space-y-3">
                {manifest.steps.map((step: any, idx: number) => (
                  <StepCard
                    key={step.stepId}
                    step={step}
                    index={idx}
                    isSelected={selectedStep?.stepId === step.stepId}
                    onClick={() => setSelectedStep(step)}
                  />
                ))}
              </div>
            </ScrollArea>
          </aside>

          {/* Main Content Area */}
          <div className="flex-1 flex flex-col gap-4 min-h-0">
            {/* Screenshot Area - Natural height based on content */}
            <div className="bg-white dark:bg-stone-900 rounded-xl shadow-sm overflow-hidden flex-shrink-0">
              {selectedStep ? (
                <ScreenshotComparison
                  key={selectedStep.stepId}
                  step={selectedStep}
                />
              ) : (
                <div className="h-[400px] flex items-center justify-center text-muted-foreground bg-gradient-to-br from-stone-50 to-white dark:from-stone-900 dark:to-stone-800">
                  <div className="text-center">
                    <p className="text-lg font-medium">Select a step to view details</p>
                    <p className="text-sm mt-2">Choose a step from the timeline to see screenshots and information</p>
                  </div>
                </div>
              )}
            </div>

            {/* Context Panel - Bottom - Takes remaining space with min height */}
            <div className="flex-1 min-h-[300px] bg-white dark:bg-stone-900 rounded-xl shadow-sm overflow-hidden">
              <Tabs defaultValue="console" className="h-full flex flex-col">
                <div className="bg-stone-50 dark:bg-stone-900/50 px-6">
                  <TabsList className="h-14 bg-transparent border-0 p-0 gap-8">
                    <TabsTrigger
                      value="console"
                      className="relative h-full px-0 pb-3 pt-4 text-sm font-medium text-stone-600 dark:text-stone-400 transition-colors hover:text-stone-900 dark:hover:text-stone-100 data-[state=active]:text-stone-900 dark:data-[state=active]:text-stone-100 data-[state=active]:shadow-none bg-transparent rounded-none data-[state=active]:bg-transparent data-[state=active]:after:absolute data-[state=active]:after:bottom-0 data-[state=active]:after:left-0 data-[state=active]:after:right-0 data-[state=active]:after:h-0.5 data-[state=active]:after:bg-stone-900 dark:data-[state=active]:after:bg-stone-100"
                    >
                      Console
                    </TabsTrigger>
                    <TabsTrigger
                      value="network"
                      className="relative h-full px-0 pb-3 pt-4 text-sm font-medium text-stone-600 dark:text-stone-400 transition-colors hover:text-stone-900 dark:hover:text-stone-100 data-[state=active]:text-stone-900 dark:data-[state=active]:text-stone-100 data-[state=active]:shadow-none bg-transparent rounded-none data-[state=active]:bg-transparent data-[state=active]:after:absolute data-[state=active]:after:bottom-0 data-[state=active]:after:left-0 data-[state=active]:after:right-0 data-[state=active]:after:h-0.5 data-[state=active]:after:bg-stone-900 dark:data-[state=active]:after:bg-stone-100"
                    >
                      Network
                    </TabsTrigger>
                    {selectedStep?.status === 'failed' && (
                      <TabsTrigger
                        value="error"
                        className="relative h-full px-0 pb-3 pt-4 text-sm font-medium text-stone-600 dark:text-stone-400 transition-colors hover:text-stone-900 dark:hover:text-stone-100 data-[state=active]:text-stone-900 dark:data-[state=active]:text-stone-100 data-[state=active]:shadow-none bg-transparent rounded-none data-[state=active]:bg-transparent data-[state=active]:after:absolute data-[state=active]:after:bottom-0 data-[state=active]:after:left-0 data-[state=active]:after:right-0 data-[state=active]:after:h-0.5 data-[state=active]:after:bg-stone-900 dark:data-[state=active]:after:bg-stone-100"
                      >
                        Error Details
                      </TabsTrigger>
                    )}
                    {run.status === 'failed' && (run as any).ai_failure_analysis && (
                      <TabsTrigger
                        value="ai-analysis"
                        className="relative h-full px-0 pb-3 pt-4 text-sm font-medium text-stone-600 dark:text-stone-400 transition-colors hover:text-stone-900 dark:hover:text-stone-100 data-[state=active]:text-stone-900 dark:data-[state=active]:text-stone-100 data-[state=active]:shadow-none bg-transparent rounded-none data-[state=active]:bg-transparent data-[state=active]:after:absolute data-[state=active]:after:bottom-0 data-[state=active]:after:left-0 data-[state=active]:after:right-0 data-[state=active]:after:h-0.5 data-[state=active]:after:bg-stone-900 dark:data-[state=active]:after:bg-stone-100"
                      >
                        AI Analysis
                      </TabsTrigger>
                    )}
                  </TabsList>
                </div>

                <TabsContent value="console" className="flex-1 overflow-hidden m-0">
                  <ConsoleViewer logs={parsedConsoleLogs} timeRange={stepTimeRange} />
                </TabsContent>

                <TabsContent value="network" className="flex-1 overflow-hidden m-0">
                  <NetworkViewer data={networkData} timeRange={stepTimeRange} />
                </TabsContent>

                {selectedStep?.status === 'failed' && (
                  <TabsContent value="error" className="flex-1 overflow-hidden m-0">
                    <ErrorDetailsViewer step={selectedStep} />
                  </TabsContent>
                )}
                {run.status === 'failed' && (run as any).ai_failure_analysis && (
                  <TabsContent value="ai-analysis" className="flex-1 overflow-hidden m-0 p-4">
                    <AIFailureAnalysisComponent analysis={(run as any).ai_failure_analysis} />
                  </TabsContent>
                )}
              </Tabs>
            </div>
          </div>

          {/* NL Execution Panel - Shows for natural language runs */}
          {isNLExecution && (
            <aside className="w-[450px] bg-white dark:bg-stone-900 rounded-xl shadow-sm overflow-hidden">
              <NLExecutionPanel
                events={events}
                isConnected={isConnected}
                className="h-full"
              />
            </aside>
          )}

          {/* Regular Test Execution Panel - Shows for running regular tests */}
          {isRegularExecution && executionState && (
            <aside className="w-[450px] bg-white dark:bg-stone-900 rounded-xl shadow-sm overflow-hidden">
              <ExecutionViewer
                executionState={executionState}
                isLive={isLive}
                isConnected={execConnected}
                className="h-full"
              />
            </aside>
          )}
        </div>
      </div>
    </DashboardLayout>
  );
}

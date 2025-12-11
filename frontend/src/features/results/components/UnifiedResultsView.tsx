'use client';

import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import {
  AlertCircle,
  Sparkles,
  Brain,
  RotateCcw,
  Share2,
  Navigation,
  MousePointer,
  Type,
  CheckCircle,
  Code,
  Clock,
  Timer,
  Upload,
  MessageSquare,
  Zap,
  Package,
  ChevronDownSquare,
  ChevronDown as ChevronDownIcon,
  Copy,
  ClipboardPaste,
  ClipboardCopy,
  RefreshCw,
  Cookie,
  Search,
  Terminal,
  Wifi,
  AlertTriangle,
  Activity
} from 'lucide-react';
import {
  DashboardLayout,
} from '@/shared/ui';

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
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';

interface UnifiedResultsViewProps {
  runId: string;
}

interface LogSection {
  id: 'console' | 'network' | 'errors' | 'ai-reasoning';
  title: string;
  icon: any;
  count: number;
}

// Custom Scroll icon component
const ScrollIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 5v14" />
    <path d="m19 12-7 7-7-7" />
  </svg>
);

// Step type configuration with icons and colors
const stepTypeConfig: Record<string, { label: string; color: string; icon: any }> = {
  NAVIGATE: { label: 'Navigate', color: 'text-slate-600 bg-slate-50', icon: Navigation },
  CLICK: { label: 'Click', color: 'text-gray-600 bg-gray-50', icon: MousePointer },
  TYPE: { label: 'Type', color: 'text-zinc-600 bg-zinc-50', icon: Type },
  ELEMENT_CHECK: { label: 'Check Element', color: 'text-stone-600 bg-stone-50', icon: CheckCircle },
  AI_ASSERTION: { label: 'AI Assert', color: 'text-neutral-600 bg-neutral-50', icon: Code },
  JS_ASSERT: { label: 'JS Assert', color: 'text-gray-600 bg-gray-50', icon: Code },
  WAIT_FOR_URL: { label: 'Wait for URL', color: 'text-slate-600 bg-slate-50', icon: Clock },
  WAIT: { label: 'Wait', color: 'text-orange-600 bg-orange-50', icon: Timer },
  FILE_UPLOAD: { label: 'Upload Files', color: 'text-purple-600 bg-purple-50', icon: Upload },
  PENDING: { label: 'Natural Language', color: 'text-blue-600 bg-blue-50', icon: MessageSquare },
  AI_NL: { label: 'AI Natural Language', color: 'text-violet-600 bg-violet-50', icon: Zap },
  STEP_MODULE: { label: 'Step Module', color: 'text-purple-600 bg-purple-50', icon: Package },
  SCROLL: { label: 'Scroll', color: 'text-indigo-600 bg-indigo-50', icon: ScrollIcon },
  PAGE_CHECK: { label: 'Check Page', color: 'text-green-600 bg-green-50', icon: Search },
  SELECT: { label: 'Select', color: 'text-amber-600 bg-amber-50', icon: ChevronDownSquare },
  FLEXIBLE_SELECT: { label: 'Flexible Select', color: 'text-purple-600 bg-purple-50', icon: ChevronDownIcon },
  HOVER: { label: 'Hover', color: 'text-cyan-600 bg-cyan-50', icon: MousePointer },
  COPY: { label: 'Copy', color: 'text-blue-600 bg-blue-50', icon: Copy },
  PASTE: { label: 'Paste', color: 'text-blue-600 bg-blue-50', icon: ClipboardPaste },
  COPY_TO_CLIPBOARD: { label: 'Copy to Clipboard', color: 'text-blue-600 bg-blue-50', icon: ClipboardCopy },
  STORE: { label: 'Store', color: 'text-blue-600 bg-blue-50', icon: ClipboardCopy },
  RELOAD: { label: 'Reload', color: 'text-orange-600 bg-orange-50', icon: RefreshCw },
  COOKIE: { label: 'Cookie', color: 'text-amber-600 bg-amber-50', icon: Cookie },
  STEP: { label: 'Step', color: 'text-gray-600 bg-gray-50', icon: Code }, // Default
};

export function UnifiedResultsView({ runId }: UnifiedResultsViewProps) {
  const { data: run, isLoading: runLoading } = useRun(runId);
  const { data: manifest, isLoading: manifestLoading } = useReplayManifest(runId);
  const { data: frameManifest, isLoading: frameManifestLoading } = useFrameManifest(runId);
  const { data: timeline, isLoading: timelineLoading } = useReplayTimeline(runId);
  const { data: rrwebEvents, isLoading: rrwebLoading } = useRrwebEvents(runId);

  const [selectedStep, setSelectedStep] = useState<any>(null);
  const [currentPlayingStep, setCurrentPlayingStep] = useState<string | null>(null);
  const [stepFilter, setStepFilter] = useState<'all' | 'failed' | 'passed'>('all');
  const [activeDebugTab, setActiveDebugTab] = useState<string>('console');
  const playerRef = useRef<PlayerHandle>(null);

  // Handler functions for actions
  const handleRerun = useCallback(() => {
    // TODO: Implement re-run functionality
  }, [runId]);

  const handleShare = useCallback(() => {
    // TODO: Implement share functionality
  }, [runId]);

  // Check if we have video data
  const hasVideo = (rrwebEvents && rrwebEvents.length > 0) || (frameManifest && frameManifest.totalFrames > 0);

  // Extract logs for selected step
    const stepLogs = useMemo(() => {
    if (!timeline?.entries || !selectedStep) return { console: [], network: [] };

    const stepStartEntry = timeline.entries.find((entry: any) =>
      entry.type === 'step_start' && entry.data.stepId === selectedStep.stepId
    );
    const stepEndEntry = timeline.entries.find((entry: any) =>
      entry.type === 'step_end' && entry.data.stepId === selectedStep.stepId
    );

    if (!stepStartEntry) return { console: [], network: [] };

    const startFrame = stepStartEntry.frameNumber;
    const endFrame = stepEndEntry?.frameNumber || timeline.entries[timeline.entries.length - 1].frameNumber;

    const consoleLogs = timeline.entries
      .filter((entry: any) =>
        entry.type === 'console' &&
        entry.frameNumber >= startFrame &&
        entry.frameNumber <= endFrame
      )
      .map((entry: any) => ({
        timestamp: new Date(selectedStep.startTime).toISOString(),
        level: entry.data.level || 'info',
        message: entry.data.message || '',
        details: entry.data.args || entry.data.stackTrace
      }));

    const networkEntries = timeline.entries
      .filter((entry: any) =>
        entry.type === 'network' &&
        entry.frameNumber >= startFrame &&
        entry.frameNumber <= endFrame
      )
      .map((entry: any) => {
        const data = entry.data;
        return {
          startedDateTime: new Date(selectedStep.startTime).toISOString(),
          time: data.duration || 0,
          request: {
            method: data.method || 'GET',
            url: data.url || '',
            headers: Object.entries(data.requestHeaders || {}).map(([name, value]) => ({
              name,
              value: String(value)
            })),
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
            },
          },
        };
      });

    return { console: consoleLogs, network: networkEntries };
  }, [timeline, selectedStep]);

  // Check if this is an NL test
  const isNLTest = run && (run as any).execution_mode === 'natural_language';

  // Count NL steps with reasoning
  const nlStepsWithReasoning = useMemo(() => {
    if (!manifest?.steps) return 0;
    return manifest.steps.filter((step: any) =>
      step.is_nl_generated && step.agent_reasoning
    ).length;
  }, [manifest]);

  // Filter steps based on status
  const filteredSteps = useMemo(() => {
    if (!manifest?.steps) return [];
    if (stepFilter === 'all') return manifest.steps;
    return manifest.steps.filter((step: any) =>
      stepFilter === 'failed' ? step.status === 'failed' : step.status === 'passed'
    );
  }, [manifest, stepFilter]);

  // Count errors across all console logs
  const totalErrors = useMemo(() => {
    if (!timeline?.entries) return 0;
    return timeline.entries.filter((entry: any) =>
      entry.type === 'console' && entry.data.level === 'error'
    ).length;
  }, [timeline]);

  // Log sections configuration
  const logSections: LogSection[] = [
    {
      id: 'console',
      title: 'Console',
      icon: null,
      count: stepLogs.console.length
    },
    {
      id: 'network',
      title: 'Network',
      icon: null,
      count: stepLogs.network.length
    },
    {
      id: 'errors',
      title: 'Errors',
      icon: null,
      count: selectedStep?.status === 'failed' ? 1 : 0
    }
  ];

  // Add AI reasoning section for NL tests
  if (isNLTest && nlStepsWithReasoning > 0) {
    logSections.push({
      id: 'ai-reasoning',
      title: 'AI Reasoning',
      icon: Brain,
      count: nlStepsWithReasoning
    });
  }

  // Select first step by default
  useEffect(() => {
    if (manifest?.steps && manifest.steps.length > 0 && !selectedStep) {
      setSelectedStep(manifest.steps[0]);
    }
  }, [manifest, selectedStep]);

  // Handle step click - seek video
  const handleStepClick = useCallback((step: any) => {
    setSelectedStep(step);
    if (playerRef.current && step.stepId) {
      playerRef.current.seekStep(step.stepId);
    }
  }, []);

  // Handle video step change
  const handleVideoStepChange = useCallback((stepId: string | null) => {
    setCurrentPlayingStep(stepId);
    // Optionally auto-select the step being played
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
        <div className="flex items-center justify-center h-64">
          <KeystoneBasicLoader />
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

  const statusColor = run.status === 'completed' ? 'bg-green-500' : run.status === 'failed' ? 'bg-red-500' : 'bg-gray-300';

  return (
    <DashboardLayout
      breadcrumbs={[
        { label: 'Results', href: '/results' },
        { label: 'Test Runs', href: '/results?type=test' },
        { label: `Run #${runId.slice(-8)}` }
      ]}
    >
      {/* Container that breaks out of DashboardLayout's padding and scrolling */}
      <div className="absolute inset-y-0 left-0 right-0 md:left-[240px] flex flex-col bg-gray-50">
        {/* Header with Test Run info and actions */}
        <div className="bg-white border-b border-gray-200 px-6 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className={cn("w-2 h-2 rounded-full", statusColor)} />
              <h1 className="text-xl font-semibold text-gray-900">Test Run #{runId.slice(-8)}</h1>
              <span className="text-gray-500">{formatDuration(run.duration_ms || 0)}</span>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" className="gap-2" onClick={handleRerun}>
                <RotateCcw className="h-4 w-4" />
                Re-run
              </Button>
              <Button variant="outline" size="sm" className="gap-2" onClick={handleShare}>
                <Share2 className="h-4 w-4" />
                Share
              </Button>
            </div>
          </div>
        </div>

        {/* Main Content Area - flex-1 to fill available space */}
        <div className="flex-1 flex gap-4 p-4 pb-0 overflow-hidden min-h-0">
          {/* Left Panel - Steps - Fixed 400px width */}
          <div className="w-[400px] flex-shrink-0 flex flex-col bg-white rounded-t-lg shadow-sm overflow-hidden">
            {/* Status Hero Section */}
            <div className="p-6 border-b border-gray-100">
              <div className="flex items-center gap-3">
                <div className={cn("w-2 h-2 rounded-full", statusColor)} />
                <div className="flex-1">
                  <h2 className="text-lg font-semibold capitalize text-gray-900">{run.status}</h2>
                  <p className="text-gray-500 text-sm mt-0.5">
                    {formatDuration(run.duration_ms || 0)}
                  </p>
                </div>
              </div>
              <div className="mt-4 flex items-center justify-between text-sm">
                <span className="text-gray-600">
                  {manifest.steps.filter((s: any) => s.status === 'passed').length} of {manifest.steps.length} steps passed
                </span>
                {totalErrors > 0 && (
                  <Badge variant="destructive" className="text-xs">
                    {totalErrors} errors
                  </Badge>
                )}
              </div>
            </div>

            {/* AI Failure Analysis */}
            {run.status === 'failed' && (run as any).ai_failure_analysis && (
              <div className="px-6 py-4 border-b border-gray-100 bg-red-50">
                <AIFailureAnalysisComponent analysis={(run as any).ai_failure_analysis} />
              </div>
            )}

            {/* Filter Pills */}
            <div className="px-6 py-3 border-b border-gray-100">
              <div className="flex items-center justify-between">
                <h3 className="font-medium text-sm text-gray-900">Test Steps</h3>
                <div className="flex gap-2">
                  <button
                    onClick={() => setStepFilter('all')}
                    className={cn(
                      "px-3 py-1 text-xs font-medium rounded-full transition-all",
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
                      "px-3 py-1 text-xs font-medium rounded-full transition-all",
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
                      "px-3 py-1 text-xs font-medium rounded-full transition-all",
                      stepFilter === 'passed'
                        ? "bg-green-600 text-white"
                        : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                    )}
                  >
                    Passed
                  </button>
                </div>
              </div>
            </div>

            {/* Step Timeline - Scrollable area that fills remaining space */}
            <div className="flex-1 overflow-y-auto overflow-x-hidden min-h-0">
              <div className="p-4 space-y-2">
                {filteredSteps.map((step: any) => {
                  const stepConfig = stepTypeConfig[step.type] || stepTypeConfig.STEP;
                  const Icon = stepConfig.icon;
                  const originalIndex = manifest.steps.findIndex((s: any) => s.stepId === step.stepId);

                  return (
                    <div
                      key={step.stepId}
                      onClick={() => handleStepClick(step)}
                      className={cn(
                        "group rounded-lg transition-all duration-150 cursor-pointer",
                        "hover:shadow-md hover:translate-y-[-1px]",
                        selectedStep?.stepId === step.stepId && "ring-2 ring-gray-400 shadow-md",
                        currentPlayingStep === step.stepId && "ring-2 ring-purple-500",
                        step.status === 'failed' && "bg-red-50"
                      )}
                    >
                      <div className="p-4">
                        <div className="flex items-start gap-3">
                          {/* Status Dot */}
                          <div className="mt-1.5">
                            <div className={cn(
                              "w-1.5 h-1.5 rounded-full",
                              step.status === 'passed' ? "bg-green-500" :
                              step.status === 'failed' ? "bg-red-500" :
                              "bg-gray-300"
                            )} />
                          </div>

                          {/* Step Number */}
                          <span className="font-mono text-xs text-gray-500 mt-1">
                            {String(originalIndex + 1).padStart(2, '0')}
                          </span>

                          {/* Icon */}
                          <div className={cn(
                            "p-1.5 rounded",
                            // stepConfig.color.split(' ')[1] // Extract bg color
                          )}>
                            <Icon className={cn(
                              "w-4 h-4",
                              // stepConfig.color.split(' ')[0] // Extract text color
                            )} />
                          </div>

                          {/* Content */}
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className={cn(
                                "text-xs font-medium uppercase tracking-wide",
                                stepConfig.color.split(' ')[0]
                              )}>
                                {stepConfig.label}
                              </span>
                              {step.is_nl_generated && (
                                <Sparkles className="h-3 w-3 text-blue-500" aria-label="AI Generated" />
                              )}
                            </div>
                            {step.description && (
                              <p className="text-sm text-gray-700 mt-1" title={step.description}>
                                {step.description}
                              </p>
                            )}
                            {step.agent_reasoning && (
                              <p className="text-xs text-gray-500 mt-2 italic line-clamp-2" title={step.agent_reasoning}>
                                AI: {step.agent_reasoning}
                              </p>
                            )}
                            {step.status === 'failed' && step.error && (
                              <div className="mt-3 p-2 bg-red-100 rounded text-xs text-red-700">
                                {step.error.message || 'Step failed'}
                              </div>
                            )}
                          </div>

                          {/* Duration */}
                          <span className="text-xs text-gray-400 font-mono">
                            {formatDuration(step.duration || 0)}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right Panel - Video Player - Fills remaining width */}
          <div className="flex-1 flex flex-col bg-gray-900 rounded-t-lg shadow-sm overflow-hidden">
            <div className="flex-1 relative">
              {hasVideo ? (
                <UniversalReplayPlayer
                  ref={playerRef}
                  events={rrwebEvents}
                  frameManifest={frameManifest}
                  timeline={timeline?.entries || []}
                  runId={runId}
                  onStepChange={handleVideoStepChange}
                  className="h-full w-full"
                />
              ) : (
                <div className="h-full flex items-center justify-center">
                  <div className="text-center">
                    <AlertCircle className="w-12 h-12 mx-auto mb-3 text-gray-600" />
                    <p className="text-lg font-medium text-gray-300">No video replay available</p>
                    <p className="text-sm mt-1 text-gray-500">This test run does not have video recording enabled</p>
                  </div>
                </div>
              )}
            </div>
            {currentPlayingStep && (
              <div className="px-4 py-3 bg-gray-800 border-t border-gray-700">
                <p className="text-sm text-gray-300 text-center">
                  Currently playing: Step {manifest.steps.findIndex((s: any) => s.stepId === currentPlayingStep) + 1}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Fixed Debug Panel - Always 300px at bottom */}
        <div className="h-[300px] flex-shrink-0 bg-white border-t border-gray-200 flex flex-col">
          {/* Debug Panel Header */}
          <div className="h-12 px-4 flex items-center border-b border-gray-100 bg-gray-50">
            <Tabs value={activeDebugTab} onValueChange={setActiveDebugTab} className="w-full">
              <TabsList className="h-9">
                <TabsTrigger value="console" className="text-xs">
                  <Terminal className="w-3 h-3 mr-1" />
                  Console
                  {stepLogs.console.length > 0 && (
                    <Badge variant="secondary" className="ml-1 px-1 py-0 text-xs">
                      {stepLogs.console.length}
                    </Badge>
                  )}
                </TabsTrigger>
                <TabsTrigger value="network" className="text-xs">
                  <Wifi className="w-3 h-3 mr-1" />
                  Network
                  {stepLogs.network.length > 0 && (
                    <Badge variant="secondary" className="ml-1 px-1 py-0 text-xs">
                      {stepLogs.network.length}
                    </Badge>
                  )}
                </TabsTrigger>
                <TabsTrigger value="errors" className="text-xs">
                  <AlertTriangle className="w-3 h-3 mr-1" />
                  Errors
                  {selectedStep?.status === 'failed' && (
                    <Badge variant="destructive" className="ml-1 px-1 py-0 text-xs">
                      1
                    </Badge>
                  )}
                </TabsTrigger>
                {isNLTest && nlStepsWithReasoning > 0 && (
                  <TabsTrigger value="ai-reasoning" className="text-xs">
                    <Brain className="w-3 h-3 mr-1" />
                    AI Reasoning
                    <Badge variant="secondary" className="ml-1 px-1 py-0 text-xs">
                      {nlStepsWithReasoning}
                    </Badge>
                  </TabsTrigger>
                )}
                {selectedStep?.type === 'AI_NL' && selectedStep?.payload && (
                  <TabsTrigger value="ai-metrics" className="text-xs">
                    <Activity className="w-3 h-3 mr-1" />
                    AI Metrics
                  </TabsTrigger>
                )}
              </TabsList>
            </Tabs>
          </div>

          {/* Debug Panel Content - Fixed height minus header */}
          <div className="flex-1 overflow-hidden min-h-0">
            <Tabs value={activeDebugTab} onValueChange={setActiveDebugTab} className="h-full">
              <TabsContent value="console" className="h-full p-0 m-0 data-[state=active]:flex data-[state=active]:flex-col">
                {stepLogs.console.length > 0 ? (
                  <div className="flex-1 overflow-y-auto overflow-x-hidden">
                    <div className="p-4 font-mono text-sm">
                      <ConsoleViewer logs={stepLogs.console} />
                    </div>
                  </div>
                ) : (
                  <div className="flex-1 flex items-center justify-center text-gray-400">
                    <p className="text-sm">No console logs</p>
                  </div>
                )}
              </TabsContent>

              <TabsContent value="network" className="h-full p-0 m-0 data-[state=active]:flex data-[state=active]:flex-col">
                {stepLogs.network.length > 0 ? (
                  <div className="flex-1 overflow-y-auto overflow-x-hidden">
                    <div className="p-4">
                      <NetworkViewer
                        data={{
                          log: { entries: stepLogs.network }
                        }}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="flex-1 flex items-center justify-center text-gray-400">
                    <p className="text-sm">No network requests</p>
                  </div>
                )}
              </TabsContent>

              <TabsContent value="errors" className="h-full p-0 m-0 data-[state=active]:flex data-[state=active]:flex-col">
                {selectedStep?.status === 'failed' ? (
                  <div className="flex-1 overflow-y-auto overflow-x-hidden">
                    <div className="p-4">
                      <ErrorDetailsViewer step={selectedStep} />
                    </div>
                  </div>
                ) : (
                  <div className="flex-1 flex items-center justify-center text-gray-400">
                    <p className="text-sm">No errors in selected step</p>
                  </div>
                )}
              </TabsContent>

              {isNLTest && nlStepsWithReasoning > 0 && (
                <TabsContent value="ai-reasoning" className="h-full p-0 m-0 data-[state=active]:flex data-[state=active]:flex-col">
                  <div className="flex-1 overflow-y-auto overflow-x-hidden">
                    <div className="p-4 space-y-4">
                      {manifest.steps
                        .filter((step: any) => step.is_nl_generated && step.agent_reasoning)
                        .map((step: any) => (
                          <div
                            key={step.stepId}
                            className={cn(
                              "rounded-lg p-4 border transition-all",
                              selectedStep?.stepId === step.stepId
                                ? "border-gray-400 bg-gray-50"
                                : "border-gray-200 bg-gray-50"
                            )}
                          >
                            <div className="flex items-start gap-3">
                              <Brain className="h-4 w-4 text-blue-600 mt-0.5 flex-shrink-0" />
                              <div className="flex-1">
                                <h4 className="text-sm font-medium text-gray-900 mb-1">
                                  {step.description || step.type}
                                  {step.iteration_number && (
                                    <span className="text-xs text-gray-500 ml-2">
                                      (Iteration {step.iteration_number})
                                    </span>
                                  )}
                                </h4>
                                <p className="text-sm text-gray-700 whitespace-pre-wrap font-mono">
                                  {step.agent_reasoning}
                                </p>
                              </div>
                            </div>
                          </div>
                        ))}
                    </div>
                  </div>
                </TabsContent>
              )}

              {/* AI Step Metrics Tab */}
              {selectedStep?.type === 'AI_NL' && selectedStep?.payload && (
                <TabsContent value="ai-metrics" className="h-full p-0 m-0 data-[state=active]:flex data-[state=active]:flex-col">
                  <div className="flex-1 overflow-y-auto overflow-x-hidden">
                    <div className="p-4">
                      <div className="space-y-6">
                        <div>
                          <h3 className="flex items-center gap-2 font-medium text-sm text-gray-900 mb-4">
                            <Sparkles className="w-4 h-4 text-blue-600" />
                            AI Step Metrics
                          </h3>

                          <div className="grid grid-cols-2 gap-6">
                            <div className="space-y-1">
                              <span className="text-xs text-gray-500 uppercase tracking-wider">Mode</span>
                              <p className="font-medium text-gray-900">
                                {selectedStep.payload.mode === 'compiled' ? 'Compiled (Cached)' : 'AI (Dynamic)'}
                              </p>
                            </div>

                            {selectedStep.payload.mode === 'compiled' && selectedStep.payload.cacheMetadata && (
                              <>
                                <div className="space-y-1">
                                  <span className="text-xs text-gray-500 uppercase tracking-wider">Last Updated</span>
                                  <p className="font-medium text-gray-900">
                                    {new Date(selectedStep.payload.cacheMetadata.lastUpdated).toLocaleDateString()}
                                  </p>
                                </div>
                                <div className="space-y-1">
                                  <span className="text-xs text-gray-500 uppercase tracking-wider">AI Cost</span>
                                  <p className="font-medium text-gray-900">
                                    ${(selectedStep.payload.cacheMetadata.totalCost || 0).toFixed(4)}
                                  </p>
                                </div>
                                <div className="space-y-1">
                                  <span className="text-xs text-gray-500 uppercase tracking-wider">Generation Time</span>
                                  <p className="font-medium text-gray-900">
                                    {formatDuration(selectedStep.payload.cacheMetadata.totalDuration || 0)}
                                  </p>
                                </div>
                              </>
                            )}

                            {selectedStep.payload.actualAttempts && (
                              <div className="space-y-1">
                                <span className="text-xs text-gray-500 uppercase tracking-wider">Attempts</span>
                                <p className="font-medium text-gray-900">
                                  {selectedStep.payload.actualAttempts} / {selectedStep.payload.maxAttempts || 5}
                                </p>
                              </div>
                            )}

                            {selectedStep.payload.cachedSubsteps && (
                              <div className="space-y-1">
                                <span className="text-xs text-gray-500 uppercase tracking-wider">Cached Substeps</span>
                                <p className="font-medium text-gray-900">
                                  {selectedStep.payload.cachedSubsteps.length} steps
                                </p>
                              </div>
                            )}
                          </div>
                        </div>

                        {selectedStep.payload.cachedSubsteps && selectedStep.payload.cachedSubsteps.length > 0 && (
                          <div>
                            <h4 className="text-sm font-medium text-gray-900 mb-3">Substeps</h4>
                            <div className="space-y-2">
                              {selectedStep.payload.cachedSubsteps.map((substep: any, idx: number) => (
                                <div key={idx} className="flex items-center gap-3 p-2 bg-gray-50 rounded font-mono text-xs">
                                  <span className="text-gray-400 w-6">{String(idx + 1).padStart(2, '0')}.</span>
                                  <span className="font-semibold text-gray-700">{substep.verb || 'Unknown'}</span>
                                  <span className="text-gray-600 truncate flex-1">
                                    {substep.args?.targetDescription || substep.args?.url || substep.args?.value || 'Action'}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </TabsContent>
              )}
            </Tabs>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
}

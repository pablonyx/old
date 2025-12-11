'use client';

import { useState, useEffect, useMemo } from 'react';
import {
  FileText,
  Activity as ActivityIcon,
  Video,
  BarChart3,
  Edit,
  Check,
  X,
  Loader2,
  Clock,
  MousePointer,
  Globe,
  CheckCircle,
  AlertCircle,
  PlayCircle,
  Sparkles
} from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { Button } from '@/shared/ui/button';
import { Badge } from '@/shared/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import { Alert, AlertDescription } from '@/shared/ui/alert';
import { StepCard } from '@/features/runs';
import { DraftTest } from '@/features/ai/api';
import { formatRelativeTime, formatDuration } from '@/shared/utils/date';
import { ActivityStream, type Activity } from './ActivityStream';
import { AIRecordingPlayer } from './AIRecordingPlayer';

interface DraftDetailsModalProps {
  draft: DraftTest | null;
  isOpen: boolean;
  onClose: () => void;
  onPromote: (jobId: string) => void;
  onEdit?: (draft: DraftTest) => void;
}

interface StatusBadgeProps {
  status: string;
}

function StatusBadge({ status }: StatusBadgeProps) {
  const config: Record<string, { variant: any; icon: any; label: string }> = {
    pending: { variant: 'secondary', icon: Clock, label: 'Pending' },
    generating: { variant: 'secondary', icon: Loader2, label: 'Generating' },
    waiting_clarification: { variant: 'warning', icon: AlertCircle, label: 'Needs input' },
    completed: { variant: 'default', icon: CheckCircle, label: 'Ready' },
    failed: { variant: 'destructive', icon: X, label: 'Failed' },
    promoted: { variant: 'secondary', icon: Check, label: 'Promoted' },
  };

  const { variant, icon: Icon, label } = config[status] || config.pending;

  return (
    <Badge variant={variant} className="text-xs">
      <Icon className={`h-3 w-3 mr-1 ${status === 'generating' ? 'animate-spin' : ''}`} />
      {label}
    </Badge>
  );
}

// Convert exploration history to Activity format
function convertToActivities(draft: DraftTest): Activity[] {
  if (!draft.exploration_history) return [];

  let stepCounter = 0;

  return draft.exploration_history.map((item: any, index: number) => {
    const isTestStep = item.tool?.startsWith('test_step.');

    if (isTestStep) {
      stepCounter++;
    }

    return {
      id: `${index}`,
      type: isTestStep ? 'test_step' : 'exploration',
      timestamp: item.timestamp,
      action: item.tool,
      details: item.input || item.details,
      status: item.result?.success ? 'success' : item.result?.error ? 'failed' : 'pending',
      error: item.result?.error,
      stepNumber: isTestStep ? stepCounter : undefined,
    };
  });
}

// Calculate insights from draft data
function calculateInsights(draft: DraftTest) {
  const activities = convertToActivities(draft);
  const explorations = activities.filter(a => a.type === 'exploration');
  const testSteps = activities.filter(a => a.type === 'test_step');
  const errors = activities.filter(a => a.status === 'failed');

  // Count unique pages visited
  const pagesVisited = new Set(
    explorations
      .filter(a => a.action === 'exploration.navigate')
      .map(a => a.details?.url)
      .filter(Boolean)
  ).size;

  // Count interactions by type
  const interactionCounts: Record<string, number> = {};
  explorations.forEach(a => {
    const action = a.action?.replace('exploration.', '') || 'unknown';
    interactionCounts[action] = (interactionCounts[action] || 0) + 1;
  });

  return {
    totalDuration: draft.duration_ms || 0,
    pagesVisited,
    elementsInteracted: explorations.filter(a =>
      ['exploration.click', 'exploration.type', 'exploration.select'].includes(a.action || '')
    ).length,
    explorationActions: explorations.length,
    testStepsGenerated: testSteps.length,
    errorsEncountered: errors.length,
    interactionCounts,
    successRate: activities.length > 0
      ? Math.round((activities.filter(a => a.status === 'success').length / activities.length) * 100)
      : 0,
  };
}

export function DraftDetailsModal({ draft, isOpen, onClose, onPromote, onEdit }: DraftDetailsModalProps) {
  const [activeTab, setActiveTab] = useState('activity');
  const [isLoadingRecording] = useState(false);

  // Convert exploration history to activities
  const activities = useMemo(() =>
    draft ? convertToActivities(draft) : [],
    [draft]
  );

  // Calculate insights
  const insights = useMemo(() =>
    draft ? calculateInsights(draft) : null,
    [draft]
  );

  // Reset tab when modal opens
  useEffect(() => {
    if (isOpen) {
      setActiveTab(draft?.status === 'generating' ? 'activity' : 'steps');
    }
  }, [isOpen, draft?.status]);

  if (!draft) return null;

  const isCompleted = draft.status === 'completed';
  const hasRecording = !!draft.rrweb_url;

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-5xl max-h-[90vh] p-0 flex flex-col">
        {/* Clean Header */}
        <DialogHeader className="px-6 pt-6 pb-4 border-b">
          <div className="flex items-start justify-between">
            <div className="flex-1 pr-4">
              <div className="flex items-center gap-2 mb-2">
                <Sparkles className="h-5 w-5 text-purple-600" />
                <DialogTitle className="text-lg font-semibold">AI Generated Test</DialogTitle>
              </div>
              <p className="text-sm text-gray-600 line-clamp-2 mb-3">{draft.goal}</p>
              <div className="flex items-center gap-3 text-xs text-gray-500">
                <StatusBadge status={draft.status} />
                <span>{formatRelativeTime(draft.created_at)}</span>
                {draft.test_json && <span>{draft.test_json.steps.length} steps</span>}
                {draft.duration_ms && <span>{formatDuration(draft.duration_ms)}</span>}
              </div>
            </div>
            {isCompleted && (
              <div className="flex items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => onEdit?.(draft)}>
                  <Edit className="h-4 w-4 mr-1.5" />
                  Edit
                </Button>
                <Button size="sm" onClick={() => onPromote(draft.job_id)}>
                  <Check className="h-4 w-4 mr-1.5" />
                  Promote
                </Button>
              </div>
            )}
          </div>
        </DialogHeader>

        {/* Content */}
        <div className="flex-1 overflow-hidden">
          <Tabs value={activeTab} onValueChange={setActiveTab} className="h-full flex flex-col">
            <TabsList className="w-full justify-start border-b rounded-none h-10 p-0 bg-transparent px-6">
              <TabsTrigger
                value="activity"
                className="rounded-none border-b-2 border-transparent data-[state=active]:border-gray-900 data-[state=active]:bg-transparent px-4"
              >
                <ActivityIcon className="h-4 w-4 mr-2" />
                Activity
              </TabsTrigger>
              {isCompleted && (
                <>
                  <TabsTrigger
                    value="steps"
                    className="rounded-none border-b-2 border-transparent data-[state=active]:border-gray-900 data-[state=active]:bg-transparent px-4"
                  >
                    <FileText className="h-4 w-4 mr-2" />
                    Test Steps ({draft.test_json?.steps.length || 0})
                  </TabsTrigger>
                  <TabsTrigger
                    value="recording"
                    disabled={!hasRecording}
                    className="rounded-none border-b-2 border-transparent data-[state=active]:border-gray-900 data-[state=active]:bg-transparent px-4 disabled:opacity-50"
                  >
                    <Video className="h-4 w-4 mr-2" />
                    Recording
                  </TabsTrigger>
                  <TabsTrigger
                    value="insights"
                    className="rounded-none border-b-2 border-transparent data-[state=active]:border-gray-900 data-[state=active]:bg-transparent px-4"
                  >
                    <BarChart3 className="h-4 w-4 mr-2" />
                    Insights
                  </TabsTrigger>
                </>
              )}
            </TabsList>

            <div className="flex-1 overflow-y-auto">
              {/* Activity Tab */}
              <TabsContent value="activity" className="h-full m-0">
                <ActivityStream
                  activities={activities}
                  className="h-full border-0 rounded-none"
                  minimal={true}
                />
              </TabsContent>

              {/* Test Steps Tab */}
              <TabsContent value="steps" className="p-6 space-y-3">
                {draft.test_json?.steps.map((step, index) => (
                  <div key={index}>
                    <StepCard
                      step={step}
                      index={index}
                      isSelected={false}
                      onClick={() => {}}
                    />
                  </div>
                ))}
              </TabsContent>

              {/* Recording Tab */}
              <TabsContent value="recording" className="p-6">
                {hasRecording ? (
                  <div className="space-y-4">
                    <div className="aspect-video bg-gray-100 rounded-lg overflow-hidden">
                      {isLoadingRecording ? (
                        <div className="flex flex-col items-center justify-center h-full gap-3">
                          <Loader2 className="h-8 w-8 animate-spin text-gray-400" />
                          <p className="text-sm text-gray-500">Loading recording...</p>
                        </div>
                      ) : (
                        <AIRecordingPlayer
                          jobId={draft.job_id}
                          className="w-full h-full"
                          timeline={activities.map(a => ({
                            timestamp: a.timestamp,
                            description: a.action || a.content || 'Action'
                          }))}
                        />
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center py-16 text-gray-400">
                    <Video className="h-12 w-12 mb-3 opacity-50" />
                    <p className="text-base">No recording available</p>
                  </div>
                )}
              </TabsContent>

              {/* Insights Tab */}
              <TabsContent value="insights" className="p-6 space-y-6">
                {insights && (
                  <>
                    {/* Key Metrics */}
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                      <Card className="border-gray-200">
                        <CardContent className="p-4">
                          <div className="text-2xl font-semibold text-gray-900">
                            {formatDuration(insights.totalDuration)}
                          </div>
                          <p className="text-xs text-gray-500 mt-1">Generation Time</p>
                        </CardContent>
                      </Card>

                      <Card className="border-gray-200">
                        <CardContent className="p-4">
                          <div className="text-2xl font-semibold text-gray-900">
                            {insights.pagesVisited}
                          </div>
                          <p className="text-xs text-gray-500 mt-1">Pages Explored</p>
                        </CardContent>
                      </Card>

                      <Card className="border-gray-200">
                        <CardContent className="p-4">
                          <div className="text-2xl font-semibold text-gray-900">
                            {insights.testStepsGenerated}
                          </div>
                          <p className="text-xs text-gray-500 mt-1">Test Steps</p>
                        </CardContent>
                      </Card>

                      <Card className="border-gray-200">
                        <CardContent className="p-4">
                          <div className="text-2xl font-semibold text-gray-900">
                            {insights.successRate}%
                          </div>
                          <p className="text-xs text-gray-500 mt-1">Success Rate</p>
                        </CardContent>
                      </Card>
                    </div>

                    {/* Interaction Breakdown */}
                    <Card className="border-gray-200">
                      <CardHeader className="pb-3">
                        <CardTitle className="text-sm font-medium">Exploration Breakdown</CardTitle>
                      </CardHeader>
                      <CardContent>
                        <div className="space-y-3">
                          {Object.entries(insights.interactionCounts)
                            .sort(([, a], [, b]) => b - a)
                            .map(([action, count]) => (
                              <div key={action} className="flex items-center justify-between">
                                <div className="flex items-center gap-2">
                                  {action === 'navigate' && <Globe className="h-3.5 w-3.5 text-gray-400" />}
                                  {action === 'click' && <MousePointer className="h-3.5 w-3.5 text-gray-400" />}
                                  {action === 'screenshot' && <PlayCircle className="h-3.5 w-3.5 text-gray-400" />}
                                  <span className="text-sm capitalize text-gray-700">{action}</span>
                                </div>
                                <span className="text-sm font-medium text-gray-900">{count}</span>
                              </div>
                            ))}
                        </div>
                      </CardContent>
                    </Card>

                    {/* Errors */}
                    {insights.errorsEncountered > 0 && (
                      <Alert variant="destructive">
                        <AlertCircle className="h-4 w-4" />
                        <AlertDescription>
                          {insights.errorsEncountered} error{insights.errorsEncountered !== 1 ? 's' : ''} occurred during generation
                        </AlertDescription>
                      </Alert>
                    )}
                  </>
                )}
              </TabsContent>
            </div>
          </Tabs>
        </div>
      </DialogContent>
    </Dialog>
  );
}

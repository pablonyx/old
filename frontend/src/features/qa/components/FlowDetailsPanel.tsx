'use client';

import {
  FileText,
  Play,
  Clock,
  TrendingUp,
  Hash,
  Calendar,
  List,
  CheckCircle,
  XCircle
} from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/shared/ui/sheet';
import { Button } from '@/shared/ui/button';
import { Badge } from '@/shared/ui/badge';
import { Separator } from '@/shared/ui/separator';
import { ScrollArea } from '@/shared/ui/scroll-area';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { FileAttachments } from './FileAttachments';
import { FlowWithMetrics } from '../types';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { http as api } from '@/shared/api/client';

interface FlowDetailsPanelProps {
  flow: FlowWithMetrics;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRunSwarm?: () => void;
}

export function FlowDetailsPanel({ flow, open, onOpenChange, onRunSwarm }: FlowDetailsPanelProps) {
  const queryClient = useQueryClient();

  const updateFlowMutation = useMutation({
    mutationFn: async (data: { file_ids: number[] }) => {
      const response = await api.patch(`/api/v1/user-flows/${flow.id}`, data);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['flows'] });
    },
  });

  const handleFileUpdate = (fileIds: number[]) => {
    updateFlowMutation.mutate({ file_ids: fileIds });
  };

  const getStepTypeIcon = (type: string) => {
    switch (type.toLowerCase()) {
      case 'navigate':
        return '🔗';
      case 'click':
        return '👆';
      case 'type':
        return '⌨️';
      case 'wait':
        return '⏱️';
      case 'assert':
      case 'ai_assertion':
        return '✓';
      default:
        return '•';
    }
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-[400px] sm:w-[540px]">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            <FileText className="h-5 w-5" />
            {flow.title}
          </SheetTitle>
          {flow.description && (
            <SheetDescription>{flow.description}</SheetDescription>
          )}
        </SheetHeader>

        <div className="mt-6 space-y-6">
          {/* Actions */}
          <div className="flex gap-2">
            <Button onClick={onRunSwarm} className="flex-1">
              <Play className="h-4 w-4 mr-2" />
              Run Swarm Test
            </Button>
            <Button variant="outline">
              Convert to Test
            </Button>
          </div>

          <Tabs defaultValue="overview" className="w-full">
            <TabsList className="grid grid-cols-3 w-full">
              <TabsTrigger value="overview">Overview</TabsTrigger>
              <TabsTrigger value="steps">Steps</TabsTrigger>
              <TabsTrigger value="files">Files</TabsTrigger>
            </TabsList>

            <TabsContent value="overview" className="space-y-6 mt-6">
              {/* Metrics */}
              <div>
                <h3 className="text-sm font-medium mb-3">Performance Metrics</h3>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <p className="text-sm text-muted-foreground">Success Rate</p>
                    <p className="text-2xl font-bold flex items-center gap-2">
                      {flow.success_rate !== null && flow.success_rate !== undefined ? (
                        <>
                          {Math.round(flow.success_rate * 100)}%
                          {flow.success_rate > 0.9 ? (
                            <CheckCircle className="h-5 w-5 text-green-600" />
                          ) : flow.success_rate > 0.7 ? (
                            <TrendingUp className="h-5 w-5 text-yellow-600" />
                          ) : (
                            <XCircle className="h-5 w-5 text-destructive" />
                          )}
                        </>
                      ) : (
                        'N/A'
                      )}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <p className="text-sm text-muted-foreground">Avg Duration</p>
                    <p className="text-2xl font-bold">
                      {flow.avg_duration_ms ?
                        `${(flow.avg_duration_ms / 1000).toFixed(1)}s` :
                        'N/A'
                      }
                    </p>
                  </div>
                </div>
              </div>

              <Separator />

              {/* Details */}
              <div className="space-y-3">
                <h3 className="text-sm font-medium">Details</h3>
                <div className="space-y-2 text-sm">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground flex items-center gap-1">
                      <List className="h-4 w-4" />
                      Steps
                    </span>
                    <span className="font-medium">{flow.step_count || 0}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground flex items-center gap-1">
                      <Hash className="h-4 w-4" />
                      Flow ID
                    </span>
                    <span className="font-mono text-xs">{flow.id.slice(0, 8)}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground flex items-center gap-1">
                      <Calendar className="h-4 w-4" />
                      Created
                    </span>
                    <span>{formatDistanceToNow(new Date(flow.created_at), { addSuffix: true })}</span>
                  </div>
                  {flow.last_run_at && (
                    <div className="flex items-center justify-between">
                      <span className="text-muted-foreground flex items-center gap-1">
                        <Clock className="h-4 w-4" />
                        Last Run
                      </span>
                      <span>
                        Never
                        {/* {formatDistanceToNow(new Date(flow.last_run_at), { addSuffix: true })} */}
                        </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Source Tests */}
              {flow.source_test_ids && flow.source_test_ids.length > 0 && (
                <>
                  <Separator />
                  <div>
                    <h3 className="text-sm font-medium mb-2">Source Tests</h3>
                    <div className="flex flex-wrap gap-2">
                      {flow.source_test_ids.map((testId) => (
                        <Badge key={testId} variant="secondary">
                          Test #{testId}
                        </Badge>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </TabsContent>

            <TabsContent value="steps" className="mt-6">
              {flow.steps_json && flow.steps_json.length > 0 ? (
                <ScrollArea className="h-[400px] pr-4">
                  <div className="space-y-2">
                    {flow.steps_json.map((step: any, index: number) => (
                      <div
                        key={index}
                        className="flex items-start gap-3 p-2 rounded-lg hover:bg-muted/50"
                      >
                        <span className="text-lg mt-0.5">{getStepTypeIcon(step.action)}</span>
                        <div className="flex-1 space-y-1">
                          <p className="text-sm font-medium">{step.hint || step.action}</p>
                          {step.selector && (
                            <p className="text-xs text-muted-foreground font-mono">
                              {step.selector}
                            </p>
                          )}
                          {step.value && (
                            <p className="text-xs text-muted-foreground">
                              Value: {step.value}
                            </p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </ScrollArea>
              ) : (
                <p className="text-sm text-muted-foreground text-center py-8">
                  No steps available for this flow.
                </p>
              )}
            </TabsContent>

            <TabsContent value="files" className="mt-6">
              <FileAttachments
                flowId={flow.id}
                fileIds={flow.file_ids || []}
                onUpdate={handleFileUpdate}
              />
            </TabsContent>
          </Tabs>
        </div>
      </SheetContent>
    </Sheet>
  );
}

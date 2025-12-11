'use client';

import { useState, useEffect, useCallback } from 'react';
import { Loader2, X, Send, HelpCircle, Sparkles } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/shared/ui/dialog';
import { Button } from '@/shared/ui/button';
import { Textarea } from '@/shared/ui/textarea';
import { RadioGroup, RadioGroupItem } from '@/shared/ui/radio-group';
import { Label } from '@/shared/ui/label';
import { Alert, AlertDescription } from '@/shared/ui/alert';
import { useTestGenWebSocket } from '@/features/studio/hooks/useTestGenWebSocket';
import { ActivityStream, Activity, ActivityType } from './ActivityStream';
import { formatDuration } from '@/shared/utils/date';

interface LiveGenerationViewProps {
  jobId: string;
  goal: string;
  onClose?: () => void;
  onComplete?: (result: any) => void;
}

interface GenerationStats {
  startTime: number;
  iteration: number;
  maxIterations: number;
  testStepsCount: number;
  explorationCount: number;
}

export function LiveGenerationView({ jobId, goal, onClose, onComplete }: LiveGenerationViewProps) {
  const [activities, setActivities] = useState<Activity[]>([]);
  const [stats, setStats] = useState<GenerationStats>({
    startTime: Date.now(),
    iteration: 0,
    maxIterations: 50,
    testStepsCount: 0,
    explorationCount: 0,
  });
  const [isGenerating, setIsGenerating] = useState(true);
  const [clarification, setClarification] = useState<{
    question: string;
    options?: string[];
    context?: string;
  } | null>(null);
  const [clarificationAnswer, setClarificationAnswer] = useState('');
  const [selectedOption, setSelectedOption] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [elapsedTime, setElapsedTime] = useState(0);

  // Update elapsed time
  useEffect(() => {
    const interval = setInterval(() => {
      setElapsedTime(Date.now() - stats.startTime);
    }, 1000);
    return () => clearInterval(interval);
  }, [stats.startTime]);

  // Add activity helper
  const addActivity = useCallback((type: ActivityType, data: Partial<Activity>) => {
    const activity: Activity = {
      id: `${Date.now()}-${Math.random()}`,
      type,
      timestamp: new Date().toISOString(),
      ...data,
    };

    setActivities(prev => [...prev, activity]);

    // Update stats
    if (type === 'test_step') {
      setStats(prev => ({ ...prev, testStepsCount: prev.testStepsCount + 1 }));
    } else if (type === 'exploration') {
      setStats(prev => ({ ...prev, explorationCount: prev.explorationCount + 1 }));
    }

    return activity;
  }, []);

  // Process event from either persisted history or WebSocket
  const processEvent = useCallback((event: any) => {
    switch (event.event) {
      case 'agent_action':
        if (event.data?.is_exploration) {
          addActivity('exploration', {
            action: event.data.action,
            details: event.data.details,
          });
        } else if (event.data?.is_test_step) {
          const stepCount = activities.filter(a => a.type === 'test_step').length + 1;
          addActivity('test_step', {
            action: event.data.details?.type || event.data.action,
            details: event.data.details,
            stepNumber: stepCount,
          });
        }
        break;

      case 'agent_reasoning':
        const text = event.data?.reasoning || event.text;
        if (text) {
          addActivity('reasoning', { content: text });
        }
        break;

      case 'runner_status':
        if (event.data?.status === 'failed') {
          addActivity('error', {
            error: event.data.error || 'Command execution failed',
            details: event.data.data,
          });
        }
        break;

      case 'iteration_start':
        setStats(prev => ({ ...prev, iteration: event.iteration || 0 }));
        break;

      case 'clarification_needed':
        setClarification({
          question: event.data?.question || event.question,
          options: event.data?.options || event.options,
          context: event.data?.context || event.context,
        });
        setIsGenerating(false);
        break;

      case 'complete':
        setIsGenerating(false);
        addActivity('reasoning', {
          content: '✅ Test generation completed successfully!',
        });
        if (onComplete) {
          onComplete(event);
        }
        break;

      case 'error':
        setIsGenerating(false);
        setError(event.message || event.error || 'Unknown error');
        addActivity('error', {
          error: event.message || event.error,
          suggestion: 'Try refreshing the page or starting a new generation.',
        });
        break;
    }
  }, [addActivity, activities, onComplete]);

  // Fetch persisted events on mount
  useEffect(() => {
    const fetchPersistedEvents = async () => {
      try {
        const response = await fetch(`/api/v1/ai/live/${jobId}/events`);
        if (response.ok) {
          const events = await response.json();

          // Process each event in order
          events.forEach((event: any) => processEvent(event));

          // If we got a complete event, we're done
          const hasComplete = events.some((e: any) => e.event === 'complete');
          if (hasComplete) {
            setIsGenerating(false);
          }
        }
      } catch (error) {
        console.error('Failed to fetch persisted events:', error);
      }
    };

    fetchPersistedEvents();
  }, [jobId, processEvent]);

  // WebSocket connection
  const { sendMessage } = useTestGenWebSocket(jobId, {
    onAgentAction: (data) => processEvent({ event: 'agent_action', data }),
    onAgentReasoning: (text) => processEvent({ event: 'agent_reasoning', text }),
    onRunnerStatus: (status) => processEvent({ event: 'runner_status', data: status }),
    onIterationStart: (data: any) => processEvent({ event: 'iteration_start', ...data }),
    onIterationComplete: () => {}, // Handled by activities
    onClarificationNeeded: (request) => processEvent({ event: 'clarification_needed', ...request }),
    onComplete: (data) => processEvent({ event: 'complete', ...data }),
    onError: (error) => processEvent({ event: 'error', error }),
  });

  // Handle clarification submission
  const handleClarificationSubmit = () => {
    const answer = clarification?.options ? selectedOption : clarificationAnswer;
    if (!answer.trim()) return;

    sendMessage({
      event: 'clarification_answer',
      answer: answer,
    });

    // Clear clarification state
    setClarification(null);
    setClarificationAnswer('');
    setSelectedOption('');
    setIsGenerating(true);

    // Add activity
    addActivity('clarification', {
      content: `Answered: "${answer}"`,
    });
  };

  return (
    <>
      <div className="flex flex-col h-full max-w-4xl mx-auto">
        {/* Clean Header */}
        <div className="px-6 py-4 border-b">
          <div className="flex items-start justify-between">
            <div className="flex-1 pr-4">
              <div className="flex items-center gap-2 mb-1">
                <Sparkles className="h-5 w-5 text-purple-600" />
                <h2 className="text-lg font-semibold">AI Test Generation</h2>
              </div>
              <p className="text-sm text-gray-600 line-clamp-1">{goal}</p>
            </div>
            {onClose && (
              <Button
                variant="ghost"
                size="icon"
                onClick={onClose}
                className="h-8 w-8"
              >
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>

          {/* Minimal Status Line */}
          <div className="flex items-center gap-4 mt-3 text-xs text-gray-500">
            <div className="flex items-center gap-1">
              {isGenerating ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <div className="h-3 w-3 bg-green-500 rounded-full" />
              )}
              <span>{isGenerating ? 'Generating' : 'Complete'}</span>
            </div>
            <span>Iteration {stats.iteration}</span>
            <span>{formatDuration(elapsedTime)}</span>
          </div>
        </div>

        {/* Main Content - Activity Stream */}
        <div className="flex-1 min-h-0">
          <ActivityStream
            activities={activities}
            isLive={isGenerating}
            className="h-full border-0 rounded-none"
            minimal={true}
          />
        </div>

        {/* Error Alert */}
        {error && (
          <div className="px-6 py-3 border-t bg-red-50">
            <Alert variant="destructive" className="mb-0">
              <AlertDescription className="text-sm">{error}</AlertDescription>
            </Alert>
          </div>
        )}
      </div>

      {/* Clarification Dialog */}
      <Dialog open={!!clarification} onOpenChange={() => setClarification(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <HelpCircle className="h-5 w-5 text-blue-600" />
              AI needs your help
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <p className="text-sm text-gray-700 font-medium">{clarification?.question}</p>

            {clarification?.context && (
              <div className="p-3 bg-gray-50 rounded-lg">
                <p className="text-xs text-gray-600">{clarification.context}</p>
              </div>
            )}

            {clarification?.options ? (
              <RadioGroup value={selectedOption} onValueChange={setSelectedOption}>
                <div className="space-y-2">
                  {clarification.options.map((option) => (
                    <div key={option} className="flex items-center space-x-2">
                      <RadioGroupItem value={option} id={option} />
                      <Label htmlFor={option} className="text-sm font-normal cursor-pointer">
                        {option}
                      </Label>
                    </div>
                  ))}
                </div>
              </RadioGroup>
            ) : (
              <Textarea
                placeholder="Type your answer..."
                value={clarificationAnswer}
                onChange={(e) => setClarificationAnswer(e.target.value)}
                className="min-h-[80px]"
                autoFocus
              />
            )}
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setClarification(null)}
            >
              Cancel
            </Button>
            <Button
              onClick={handleClarificationSubmit}
              disabled={clarification?.options ? !selectedOption : !clarificationAnswer.trim()}
            >
              <Send className="h-4 w-4 mr-2" />
              Send Answer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

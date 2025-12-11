'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { Button } from '@/shared/ui/button';
import { Label } from '@/shared/ui/label';
import { RadioGroup, RadioGroupItem } from '@/shared/ui/radio-group';
import { AlertCircle, Loader2, Sparkles } from 'lucide-react';
import { Alert, AlertDescription } from '@/shared/ui/alert';
import { useMutation } from '@tanstack/react-query';
import { createDemoScoutRun, synthesizeDemoFlows } from '../demo/demoApi';
import { DEMO_MODE } from '@/lib/constants';

interface FlowSynthesisDialogProps {
  isOpen: boolean;
  onClose: () => void;
  suiteId?: number;
}

export function FlowSynthesisDialog({ isOpen, onClose, suiteId }: FlowSynthesisDialogProps) {
  const router = useRouter();
  const [flowType, setFlowType] = useState<'end-to-end' | 'features' | 'integration'>('end-to-end');
  const [error, setError] = useState('');

  const { mutate: synthesizeFlows, isPending } = useMutation({
    mutationFn: async (runId: string) => {
      // Map flow type to appropriate parameters
      const flowParams = {
        'end-to-end': { max_flows: 10, min_confidence: 0.8 },
        'features': { max_flows: 25, min_confidence: 0.7 },
        'integration': { max_flows: 15, min_confidence: 0.75 }
      };

      const params = flowParams[flowType];

      // Always use demo API for flow synthesis in this demo
      const result = await synthesizeDemoFlows(runId, params);
      if (!result) {
        throw new Error('Demo mode is required for flow synthesis');
      }
      return result;
    },
    onSuccess: () => {
      // Don't wait for synthesis to complete
      // The flows will appear as they're generated
    },
    onError: (err: any) => {
      setError(err.message || 'Failed to synthesize flows');
    },
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    try {
      let scoutRunId: string = '';

      // Always use demo mode for flow synthesis in this demo
      // In production, this would create a real scout run or use existing data
      const scoutRun = await createDemoScoutRun({
        entry_url: 'https://demo.app',
        max_pages: 50
      });
      if (!scoutRun) {
        throw new Error('Demo mode is required for flow synthesis');
      }
      scoutRunId = scoutRun.id;

      // Start synthesis in background and close modal immediately
      synthesizeFlows(scoutRunId);

      // Navigate to flows tab with synthesizing indicator
      if (suiteId) {
        router.push(`/qa/suites/${suiteId}?tab=flows&synthesizing=true`);
      } else {
        router.push('/qa?tab=flows&synthesizing=true');
      }

      // Close modal and reset
      onClose();
      setFlowType('end-to-end');
      setError('');
    } catch {
      setError('Failed to start flow synthesis');
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="h-5 w-5" />
              Synthesize Flows
            </DialogTitle>
            <DialogDescription>
              Our AI will analyze your application and discover user flows automatically.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Flow Discovery Type</Label>
              <RadioGroup value={flowType} onValueChange={(value: any) => setFlowType(value)} disabled={isPending}>
                <div className="space-y-2">
                  <div className="flex items-center space-x-2 p-3 rounded-lg border cursor-pointer hover:bg-accent">
                    <RadioGroupItem value="end-to-end" id="end-to-end" />
                    <Label htmlFor="end-to-end" className="flex-1 cursor-pointer">
                      <div className="font-medium">End-to-End Flows</div>
                      <div className="text-xs text-muted-foreground">
                        Complete user journeys from start to finish (e.g., &quot;Create an assistant&quot;, &quot;Send a message&quot;)
                      </div>
                    </Label>
                  </div>
                  <div className="flex items-center space-x-2 p-3 rounded-lg border cursor-pointer hover:bg-accent">
                    <RadioGroupItem value="features" id="features" />
                    <Label htmlFor="features" className="flex-1 cursor-pointer">
                      <div className="font-medium">Features</div>
                      <div className="text-xs text-muted-foreground">
                        Individual feature workflows (e.g., &quot;Create a search tool&quot;, &quot;Index a document&quot;)
                      </div>
                    </Label>
                  </div>
                  <div className="flex items-center space-x-2 p-3 rounded-lg border cursor-pointer hover:bg-accent">
                    <RadioGroupItem value="integration" id="integration" />
                    <Label htmlFor="integration" className="flex-1 cursor-pointer">
                      <div className="font-medium">Integration Flows</div>
                      <div className="text-xs text-muted-foreground">
                        Cross-feature interactions (e.g., &quot;Turn on document processing and send a message&quot;)
                      </div>
                    </Label>
                  </div>
                </div>
              </RadioGroup>
            </div>

            {error && (
              <Alert variant="destructive">
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}

            {!DEMO_MODE && (
              <Alert>
                <AlertCircle className="h-4 w-4" />
                <AlertDescription>
                  Demo mode is required for flow synthesis. Please enable demo mode from the toggle in the header.
                </AlertDescription>
              </Alert>
            )}
{/*
            {isPending && (
              <Alert>
                <Loader2 className="h-4 w-4 animate-spin" />
                <AlertDescription>
                  Synthesizing flows...
                </AlertDescription>
              </Alert>
            )} */}
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Synthesizing...
                </>
              ) : (
                <>
                  <Sparkles className="mr-2 h-4 w-4" />
                  Synthesize
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

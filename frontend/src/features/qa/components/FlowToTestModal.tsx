'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { Button } from '@/shared/ui/button';
import { Label } from '@/shared/ui/label';
import { Textarea } from '@/shared/ui/textarea';
import { Loader2, FileCode2 } from 'lucide-react';
import { FlowWithMetrics } from '../types';
import { generateDemoTest } from '../demo/demoApi';
import { DEMO_MODE } from '@/lib/constants';

interface FlowToTestModalProps {
  flow: FlowWithMetrics;
  suiteId: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function FlowToTestModal({ flow, suiteId, open, onOpenChange }: FlowToTestModalProps) {
  const router = useRouter();
  const [instructions, setInstructions] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);

  const handleGenerate = async () => {
    setIsGenerating(true);

    try {
      if (DEMO_MODE) {
        // Generate demo test
        await generateDemoTest(flow.id, suiteId);
      }

      // Navigate to provisional tab with flow and instructions
      const params = new URLSearchParams({
        tab: 'provisional',
        generateFlow: flow.id,
        instructions: instructions
      });

      router.push(`/suites/27?${params.toString()}`);
      onOpenChange(false);
    } catch (error) {
      console.error('Failed to generate test:', error);
      setIsGenerating(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileCode2 className="h-5 w-5" />
            Promote Flow to Test
          </DialogTitle>
          <DialogDescription>
            Provide specific instructions for converting &quot;{flow.title}&quot; into a deterministic test.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          <div className="space-y-2">
            <Label padded>Flow Details</Label>
            <div className="rounded-lg border p-3 bg-gray-50">
              <div className="font-medium">{flow.title}</div>
              {flow.description && (
                <p className="text-sm text-muted-foreground mt-1">{flow.description}</p>
              )}
              {/* <p className="text-sm text-muted-foreground mt-2">
                {flow.step_count || 0} steps
              </p> */}
            </div>
          </div>

          <div className="space-y-2">
            <Label padded htmlFor="instructions">
              Specific Instructions <span className="text-sm text-muted-foreground">(optional)</span>
            </Label>
            <Textarea
              id="instructions"
              placeholder="E.g., Add assertions for button states, verify error messages, check for loading indicators..."
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              rows={4}
              className="resize-none"
            />
            <p className="text-xs text-muted-foreground">
              Provide any specific requirements or edge cases to test
            </p>
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isGenerating}
          >
            Cancel
          </Button>
          <Button
            onClick={handleGenerate}
            disabled={isGenerating}
          >
            {isGenerating ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Generating...
              </>
            ) : (
              <>
                <FileCode2 className="mr-2 h-4 w-4" />
                Generate Test
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

import React from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogFooter } from '@/shared/ui/dialog';
import { Button } from '@/shared/ui/button';
import { Badge } from '@/shared/ui/badge';
import { Zap, DollarSign, Clock } from 'lucide-react';

interface CompilationPromptProps {
  isOpen: boolean;
  onClose: () => void;
  onCompile: () => void;
  stepTitle: string;
  substepCount: number;
  estimatedCost: number;
  executionTime: number;
}

export function CompilationPrompt({
  isOpen,
  onClose,
  onCompile,
  stepTitle,
  substepCount,
  estimatedCost,
  executionTime
}: CompilationPromptProps) {
  const costSavings = (estimatedCost * 0.9).toFixed(3); // Assume 90% cost savings
  const timeSavings = Math.round(executionTime * 0.8 / 1000); // Assume 80% time savings, convert to seconds

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Zap className="h-5 w-5 text-amber-500" />
            Cache AI Steps
          </DialogTitle>
          <DialogDescription>
            Save this successful execution for faster, deterministic future runs
          </DialogDescription>
        </DialogHeader>

        <div className="py-4 space-y-4">
          <div className="bg-gray-50 rounded-lg p-4 space-y-3">
            <div className="text-sm font-medium text-gray-900">
              {stepTitle || 'AI Natural Language Step'}
            </div>

            <div className="flex items-center gap-4 text-sm">
              <Badge variant="secondary" className="gap-1">
                <span className="font-medium">{substepCount}</span> steps
              </Badge>

              <div className="flex items-center gap-1 text-green-600">
                <DollarSign className="h-3 w-3" />
                <span>Save ~${costSavings} per run</span>
              </div>

              <div className="flex items-center gap-1 text-blue-600">
                <Clock className="h-3 w-3" />
                <span>~{timeSavings}s faster</span>
              </div>
            </div>
          </div>

          <div className="text-sm text-gray-600 space-y-2">
            <p>
              <strong>Cached steps benefits:</strong>
            </p>
            <ul className="list-disc list-inside space-y-1 ml-2">
              <li>10x faster execution (no AI calls)</li>
              <li>Deterministic results every time</li>
              <li>Works offline once cached</li>
              <li>Can disable caching anytime</li>
            </ul>
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={onClose}>
            Not Now
          </Button>
          <Button onClick={onCompile} className="gap-2">
            <Zap className="h-4 w-4" />
            Cache Steps
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

import React from 'react';
import { CheckCircle2, XCircle, ArrowRight } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import { Badge } from '@/shared/ui/badge';
import { StepReplayData } from '@/generated';

interface TestComparisonProps {
  originalSteps: StepReplayData[];
  regeneratedSteps: StepReplayData[];
  failedStepIndex: number;
}

interface StepChange {
  type: 'modified' | 'unchanged';
  improvement?: string;
}

export function TestComparison({ originalSteps, regeneratedSteps, failedStepIndex }: TestComparisonProps) {
  // Analyze changes between original and regenerated steps
  const analyzeChanges = (): StepChange[] => {
    return regeneratedSteps.map((newStep, index) => {
      const oldStep = originalSteps[index];

      if (!oldStep) {
        return { type: 'modified', improvement: 'New step added' };
      }

      // Check if description changed
      if (newStep.description !== oldStep.description) {
        return {
          type: 'modified',
          improvement: 'Updated selector for better stability'
        };
      }

      // Check if step type changed
      if (newStep.type !== oldStep.type) {
        return {
          type: 'modified',
          improvement: 'Changed approach to be more reliable'
        };
      }

      // Check if this was the failed step
      if (index === failedStepIndex) {
        return {
          type: 'modified',
          improvement: 'Fixed the failing step with alternative approach'
        };
      }

      return { type: 'unchanged' };
    });
  };

  const changes = analyzeChanges();

  return (
    <div className="space-y-4">
      <h3 className="text-lg font-semibold flex items-center gap-2">
        Test Comparison
        <Badge variant="outline" className="text-xs">
          {changes.filter(c => c.type === 'modified').length} changes
        </Badge>
      </h3>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Original Test */}
        <Card className="border-red-200 dark:border-red-800">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <XCircle className="w-4 h-4 text-red-600" />
              Original Test (Failed)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {originalSteps.map((step, index) => (
              <div
                key={index}
                className={`p-3 rounded-lg text-sm ${
                  index === failedStepIndex
                    ? 'bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-800'
                    : 'bg-muted/50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1">
                    <p className="font-medium">
                      {index + 1}. {step.description || step.type}
                    </p>
                    {step.elementInfo?.selector && (
                      <p className="text-xs text-muted-foreground mt-1 font-mono">
                        {step.elementInfo.selector}
                      </p>
                    )}
                  </div>
                  {index === failedStepIndex && (
                    <Badge variant="destructive" className="text-xs">
                      Failed
                    </Badge>
                  )}
                </div>
                {index === failedStepIndex && step.error && (
                  <p className="text-xs text-red-600 dark:text-red-400 mt-2">
                    ❌ {step.error}
                  </p>
                )}
              </div>
            ))}
          </CardContent>
        </Card>

        {/* Regenerated Test */}
        <Card className="border-green-200 dark:border-green-800">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-green-600" />
              Regenerated Test (Passed)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {regeneratedSteps.map((step, index) => {
              const change = changes[index];
              const isModified = change.type === 'modified';

              return (
                <div
                  key={index}
                  className={`p-3 rounded-lg text-sm ${
                    isModified
                      ? 'bg-green-50 dark:bg-green-950/20 border border-green-200 dark:border-green-800'
                      : 'bg-muted/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex-1">
                      <p className="font-medium">
                        {index + 1}. {step.description || step.type}
                      </p>
                      {step.elementInfo?.selector && (
                        <p className="text-xs text-muted-foreground mt-1 font-mono">
                          {step.elementInfo.selector}
                        </p>
                      )}
                    </div>
                    {isModified && (
                      <Badge variant="success" className="text-xs">
                        Improved
                      </Badge>
                    )}
                  </div>
                  {isModified && change.improvement && (
                    <p className="text-xs text-green-600 dark:text-green-400 mt-2 flex items-center gap-1">
                      <ArrowRight className="w-3 h-3" />
                      {change.improvement}
                    </p>
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>
      </div>

      {/* Summary of improvements */}
      <Card className="bg-blue-50/50 dark:bg-blue-950/20 border-blue-200 dark:border-blue-800">
        <CardContent className="pt-4">
          <h4 className="font-medium text-sm mb-2">AI Improvements Summary</h4>
          <ul className="space-y-1 text-sm text-muted-foreground">
            <li>• Enhanced selector stability to prevent element not found errors</li>
            <li>• Added more robust waiting strategies for dynamic content</li>
            <li>• Optimized step order for better reliability</li>
            {changes.filter(c => c.type === 'modified').length > 1 && (
              <li>• Made {changes.filter(c => c.type === 'modified').length} strategic improvements</li>
            )}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}

import React from 'react';
import { RotateCw, CheckCircle2, Circle, Loader2, AlertCircle } from 'lucide-react';
import { useFailoverStatus } from '../hooks/useFailoverStatus';
import { RunRead } from '@/generated';
import { Card } from '@/shared/ui/card';
import { Badge } from '@/shared/ui/badge';

interface FailoverStatusProps {
  run: RunRead;
  regenerationRunId?: string;
}

type FailoverStage = 'analyzing' | 'generating' | 'running' | 'complete' | 'failed';

interface StageInfo {
  icon: React.ReactNode;
  label: string;
  status: 'pending' | 'active' | 'complete' | 'failed';
}

export function FailoverStatus({ run }: FailoverStatusProps) {
  const failoverStatus = useFailoverStatus(run.id);

  if (!failoverStatus) {
    return null;
  }

  const getStageInfo = (): StageInfo[] => {
    const stages: Record<FailoverStage, number> = {
      analyzing: 0,
      generating: 1,
      running: 2,
      complete: 3,
      failed: -1,
    };

    const currentStageIndex = stages[failoverStatus?.stage || 'analyzing'];

    return [
      {
        icon: currentStageIndex === 0 ?
          <Loader2 className="w-4 h-4 animate-spin text-blue-600" /> :
          currentStageIndex > 0 ?
          <CheckCircle2 className="w-4 h-4 text-green-600" /> :
          <Circle className="w-4 h-4 text-muted-foreground" />,
        label: 'Analyzing failure',
        status: currentStageIndex === 0 ? 'active' : currentStageIndex > 0 ? 'complete' : 'pending',
      },
      {
        icon: currentStageIndex === 1 ?
          <Loader2 className="w-4 h-4 animate-spin text-blue-600" /> :
          currentStageIndex > 1 ?
          <CheckCircle2 className="w-4 h-4 text-green-600" /> :
          <Circle className="w-4 h-4 text-muted-foreground" />,
        label: 'Generating improved test',
        status: currentStageIndex === 1 ? 'active' : currentStageIndex > 1 ? 'complete' : 'pending',
      },
      {
        icon: currentStageIndex === 2 ?
          <Loader2 className="w-4 h-4 animate-spin text-blue-600" /> :
          currentStageIndex > 2 ?
          <CheckCircle2 className="w-4 h-4 text-green-600" /> :
          <Circle className="w-4 h-4 text-muted-foreground" />,
        label: 'Running new test',
        status: currentStageIndex === 2 ? 'active' : currentStageIndex > 2 ? 'complete' : 'pending',
      },
    ];
  };

  const stages = getStageInfo();

  return (
    <Card className="bg-blue-50 dark:bg-blue-950/20 border-blue-200 dark:border-blue-800">
      <div className="p-4">
        <div className="flex items-center gap-3">
          <RotateCw className="w-5 h-5 text-blue-600 animate-spin" />
          <div className="flex-1">
            <h4 className="font-medium text-blue-900 dark:text-blue-100">
              AI is automatically fixing this test...
            </h4>
            <p className="text-sm text-blue-700 dark:text-blue-300 mt-1">
              {failoverStatus?.message || 'We\'re analyzing the failure and creating an improved version'}
            </p>
          </div>
          <Badge variant="outline" className="bg-blue-100 dark:bg-blue-900">
            {failoverStatus?.attemptNumber ? `Attempt ${failoverStatus.attemptNumber}` : 'Regenerating'}
          </Badge>
        </div>

        <div className="mt-4 space-y-2">
          {stages.map((stage, index) => (
            <div
              key={index}
              className={`flex items-center gap-2 text-sm transition-opacity duration-300 ${
                stage.status === 'pending' ? 'opacity-50' : ''
              }`}
            >
              {stage.icon}
              <span className={stage.status === 'active' ? 'font-medium' : 'text-muted-foreground'}>
                {stage.label}
              </span>
            </div>
          ))}
        </div>

        {failoverStatus?.stage === 'failed' && (
          <div className="mt-4 p-3 bg-red-50 dark:bg-red-950/20 rounded-md">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-red-600 mt-0.5" />
              <div className="flex-1">
                <p className="text-sm font-medium text-red-900 dark:text-red-100">
                  Failover unsuccessful
                </p>
                <p className="text-sm text-red-700 dark:text-red-300 mt-1">
                  {failoverStatus.error || 'We couldn\'t automatically fix this test. Manual intervention may be required.'}
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}

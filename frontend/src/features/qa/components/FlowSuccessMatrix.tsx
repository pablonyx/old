'use client';

import { } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/ui/card';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/shared/ui/tooltip';
import { AlertCircle, CheckCircle, Loader2, XCircle } from 'lucide-react';
import { useFlowSuccessMatrix } from '../hooks/useFlowSuccessMatrix';

interface FlowSuccessMatrixProps {
  swarmJobId: string;
}

export function FlowSuccessMatrix({ swarmJobId }: FlowSuccessMatrixProps) {
  const { data: matrix, isLoading, error } = useFlowSuccessMatrix(swarmJobId);

  if (isLoading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Flow Success Matrix</CardTitle>
          <CardDescription>Loading execution results...</CardDescription>
        </CardHeader>
        <CardContent className="flex items-center justify-center py-8">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </CardContent>
      </Card>
    );
  }

  if (error || !matrix) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Flow Success Matrix</CardTitle>
          <CardDescription>Unable to load matrix data</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const getCellColor = (stats: any) => {
    if (!stats || stats.total_runs === 0) {
      return 'bg-gray-100 dark:bg-gray-800';
    }

    const successRate = stats.successful_runs / stats.total_runs;

    if (successRate === 1) {
      return 'bg-green-100 dark:bg-green-900 text-green-800 dark:text-green-100';
    } else if (successRate >= 0.8) {
      return 'bg-yellow-100 dark:bg-yellow-900 text-yellow-800 dark:text-yellow-100';
    } else if (successRate >= 0.5) {
      return 'bg-orange-100 dark:bg-orange-900 text-orange-800 dark:text-orange-100';
    } else {
      return 'bg-red-100 dark:bg-red-900 text-red-800 dark:text-red-100';
    }
  };

  const getCellIcon = (stats: any) => {
    if (!stats || stats.total_runs === 0) {
      return null;
    }

    const successRate = stats.successful_runs / stats.total_runs;

    if (successRate === 1) {
      return <CheckCircle className="h-4 w-4" />;
    } else if (successRate === 0) {
      return <XCircle className="h-4 w-4" />;
    } else {
      return <AlertCircle className="h-4 w-4" />;
    }
  };

  const personaDisplayNames: Record<string, string> = {
    'speed_demon': 'Speed Demon 🏃',
    'careful_reader': 'Careful Reader 📖',
    'mobile_thumb': 'Mobile Thumb 👍',
    'chaos_user': 'Chaos User 🎲',
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Flow Success Matrix</CardTitle>
        <CardDescription>
          Success rates for each flow across different user personas
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <th className="text-left p-2 font-medium text-sm">Flow</th>
                {matrix.personas.map((persona: string) => (
                  <th key={persona} className="text-center p-2 font-medium text-sm min-w-[120px]">
                    {personaDisplayNames[persona] || persona}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {matrix.flows.map((flow: any) => (
                <tr key={flow.id} className="border-t">
                  <td className="p-2">
                    <div className="space-y-1">
                      <p className="font-medium text-sm">{flow.title}</p>
                      <p className="text-xs text-muted-foreground">{flow.description}</p>
                    </div>
                  </td>
                  {matrix.personas.map((persona: string) => {
                    const stats = matrix.matrix[flow.id]?.[persona];

                    return (
                      <td key={`${flow.id}-${persona}`} className="p-2">
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <div
                                className={cn(
                                  "rounded-lg p-3 text-center cursor-pointer transition-all hover:scale-105",
                                  getCellColor(stats)
                                )}
                              >
                                <div className="flex items-center justify-center gap-1">
                                  {getCellIcon(stats)}
                                  {stats && stats.total_runs > 0 && (
                                    <span className="font-semibold text-sm">
                                      {Math.round((stats.successful_runs / stats.total_runs) * 100)}%
                                    </span>
                                  )}
                                  {(!stats || stats.total_runs === 0) && (
                                    <span className="text-xs text-muted-foreground">-</span>
                                  )}
                                </div>
                              </div>
                            </TooltipTrigger>
                            <TooltipContent>
                              {stats && stats.total_runs > 0 ? (
                                <div className="space-y-1">
                                  <p className="font-semibold">{flow.title}</p>
                                  <p className="text-sm">Persona: {personaDisplayNames[persona]}</p>
                                  <div className="text-xs space-y-1 pt-1 border-t">
                                    <p>Success: {stats.successful_runs}/{stats.total_runs}</p>
                                    <p>Avg Duration: {Math.round(stats.avg_duration_ms / 1000)}s</p>
                                    {stats.total_errors > 0 && (
                                      <p className="text-red-600">Errors: {stats.total_errors}</p>
                                    )}
                                    {stats.total_rage_clicks > 0 && (
                                      <p className="text-orange-600">Rage clicks: {stats.total_rage_clicks}</p>
                                    )}
                                  </div>
                                </div>
                              ) : (
                                <p>No runs yet for this combination</p>
                              )}
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {matrix.flows.length === 0 && (
          <div className="text-center py-8 text-muted-foreground">
            No flows have been executed yet
          </div>
        )}
      </CardContent>
    </Card>
  );
}

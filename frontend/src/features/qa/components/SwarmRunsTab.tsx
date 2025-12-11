'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  Clock,
  Bug,
  CheckCircle,
  XCircle,
  AlertCircle,
  StopCircle,
  RefreshCw
} from 'lucide-react';
import { formatDistanceToNow, format } from 'date-fns';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/ui/card';
import { Button } from '@/shared/ui/button';
import { Badge } from '@/shared/ui/badge';
import { Progress } from '@/shared/ui/progress';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { ActiveSwarmRun, CompletedSwarmRun } from '../types';
import { qaColors } from '../utils/colors';

interface SwarmRunsTabProps {
  suiteId: number;
  activeSwarms?: ActiveSwarmRun[];
  completedSwarms?: CompletedSwarmRun[];
}

export function SwarmRunsTab({
  suiteId,
  activeSwarms: initialActive = [],
  completedSwarms: initialCompleted = []
}: SwarmRunsTabProps) {
  const [activeTab, setActiveTab] = useState(initialActive.length > 0 ? 'active' : 'completed');

  // Poll for active swarms
  const { data: activeSwarms = initialActive } = useQuery({
    queryKey: ['active-swarms', suiteId],
    queryFn: async () => {
      // This would be a real endpoint in production
      return initialActive;
    },
    refetchInterval: initialActive.length > 0 ? 5000 : false, // Poll every 5s if there are active swarms
  });

  const getStatusIcon = (status: string) => {
    switch (status.toLowerCase()) {
      case 'running':
        return <Activity className="h-4 w-4 text-blue-600 animate-pulse" />;
      case 'completed':
      case 'finished':
        return <CheckCircle className={`h-4 w-4 ${qaColors.successIcon}`} />;
      case 'failed':
        return <XCircle className="h-4 w-4 text-destructive" />;
      default:
        return <AlertCircle className={`h-4 w-4 ${qaColors.warningIcon}`} />;
    }
  };

  const getStatusBadge = (status: string) => {
    const variant = status.toLowerCase() === 'running' ? 'default' :
                   status.toLowerCase() === 'completed' || status.toLowerCase() === 'finished' ? 'secondary' :
                   status.toLowerCase() === 'failed' ? 'destructive' : 'outline';

    return <Badge variant={variant}>{status}</Badge>;
  };

  return (
    <div className="space-y-4">
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="active" className="flex items-center gap-2">
            Active
            {activeSwarms.length > 0 && (
              <Badge variant="default" className="ml-1">
                {activeSwarms.length}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="completed">
            Completed
          </TabsTrigger>
        </TabsList>

        <TabsContent value="active" className="mt-4">
          {activeSwarms.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center h-64 space-y-4">
                <Activity className="h-12 w-12 text-muted-foreground" />
                <p className="text-muted-foreground">No active swarm runs</p>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-4">
              {activeSwarms.map((swarm) => (
                <Card key={swarm.swarm_job_id}>
                  <CardHeader>
                    <div className="flex items-center justify-between">
                      <div className="space-y-1">
                        <CardTitle className="text-lg flex items-center gap-2">
                          {getStatusIcon(swarm.status)}
                          {swarm.flow_title}
                        </CardTitle>
                        <CardDescription>
                          Started {formatDistanceToNow(new Date(swarm.started_at), { addSuffix: true })}
                        </CardDescription>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button variant="outline" size="sm">
                          <StopCircle className="h-4 w-4 mr-1" />
                          Stop
                        </Button>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div>
                      <div className="flex items-center justify-between text-sm mb-2">
                        <span className="text-muted-foreground">
                          Progress: {swarm.completed_iterations}/{swarm.total_iterations} iterations
                        </span>
                        <span className="font-medium">{Math.round(swarm.progress_percent)}%</span>
                      </div>
                      <Progress value={swarm.progress_percent} className="h-2" />
                    </div>

                    <div className="grid grid-cols-3 gap-4 text-sm">
                      <div>
                        <p className="text-muted-foreground">Duration</p>
                        <p className="font-medium flex items-center gap-1">
                          <Clock className="h-4 w-4" />
                          {swarm.duration_minutes}m
                        </p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">Bugs Found</p>
                        <p className="font-medium flex items-center gap-1">
                          <Bug className="h-4 w-4" />
                          {swarm.bugs_found}
                        </p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">Est. Time</p>
                        <p className="font-medium">
                          ~{Math.round((swarm.duration_minutes / swarm.progress_percent) * 100 - swarm.duration_minutes)}m
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        <TabsContent value="completed" className="mt-4">
          {initialCompleted.length === 0 ? (
            <Card>
              <CardContent className="flex flex-col items-center justify-center h-64 space-y-4">
                <CheckCircle className="h-12 w-12 text-muted-foreground" />
                <p className="text-muted-foreground">No completed swarm runs</p>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-4">
              {initialCompleted.map((swarm) => (
                <Card key={swarm.swarm_job_id}>
                  <CardHeader>
                    <div className="flex items-center justify-between">
                      <div className="space-y-1">
                        <CardTitle className="text-lg flex items-center gap-2">
                          {getStatusIcon(swarm.status)}
                          Swarm Run
                        </CardTitle>
                        <CardDescription>
                          {format(new Date(swarm.started_at), 'MMM d, yyyy h:mm a')} -
                          {format(new Date(swarm.finished_at), 'h:mm a')}
                        </CardDescription>
                      </div>
                      <div className="flex items-center gap-2">
                        {getStatusBadge(swarm.status)}
                        <Button variant="outline" size="sm">
                          <RefreshCw className="h-4 w-4 mr-1" />
                          Re-run
                        </Button>
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent>
                    <div className="grid grid-cols-4 gap-4 text-sm">
                      <div>
                        <p className="text-muted-foreground">Flows</p>
                        <p className="font-medium">{swarm.flow_ids.length}</p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">Iterations</p>
                        <p className="font-medium">{swarm.total_iterations}</p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">Success Rate</p>
                        <p className="font-medium flex items-center gap-1">
                          {swarm.success_rate > 0.9 ? (
                            <CheckCircle className={`h-4 w-4 ${qaColors.successIcon}`} />
                          ) : swarm.success_rate > 0.7 ? (
                            <AlertCircle className={`h-4 w-4 ${qaColors.warningIcon}`} />
                          ) : (
                            <XCircle className="h-4 w-4 text-destructive" />
                          )}
                          {Math.round(swarm.success_rate * 100)}%
                        </p>
                      </div>
                      <div>
                        <p className="text-muted-foreground">Bugs Found</p>
                        <p className="font-medium flex items-center gap-1">
                          <Bug className="h-4 w-4" />
                          {swarm.bugs_found}
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

'use client';

import { useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/ui/card';
import { Progress } from '@/shared/ui/progress';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { ScrollArea } from '@/shared/ui/scroll-area';
import {
  Pause,
  StopCircle,
  Zap,
  Smartphone,
  BookOpen,
  Shuffle,
  AlertCircle,
  CheckCircle
} from 'lucide-react';
import { useSwarmJob } from '../hooks/useSwarmJobs';
import { cn } from '@/lib/utils';
import { getPersonaColors, qaColors } from '../utils/colors';

interface SwarmExecutionPanelProps {
  swarmJobId: string;
}

interface BugEvent {
  id: string;
  flow_name: string;
  persona: string;
  error: string;
  severity: 'high' | 'medium' | 'low';
  timestamp: string;
}

const PERSONA_ICONS = {
  speed_demon: Zap,
  mobile_thumb: Smartphone,
  careful_reader: BookOpen,
  chaos_user: Shuffle,
};

const PERSONA_COLORS = {
  speed_demon: getPersonaColors('speed_demon').text,
  mobile_thumb: 'text-blue-500',
  careful_reader: getPersonaColors('careful_reader').text,
  chaos_user: getPersonaColors('chaos_user').text,
};

export function SwarmExecutionPanel({ swarmJobId }: SwarmExecutionPanelProps) {
  const { data: swarmJob, refetch } = useSwarmJob(swarmJobId);
  const [bugEvents, setBugEvents] = useState<BugEvent[]>([]);
  const [personaProgress, setPersonaProgress] = useState<Record<string, number>>({});

  // WebSocket for real-time updates
  useEffect(() => {
    if (!swarmJobId) return;

    const ws = new WebSocket(`${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/api/v1/ws/swarm/${swarmJobId}`);

    ws.onmessage = (event) => {
      const data = JSON.parse(event.data);

      if (data.type === 'progress') {
        setPersonaProgress(prev => ({
          ...prev,
          [data.persona]: data.progress,
        }));
      } else if (data.type === 'bug_found') {
        setBugEvents(prev => [{
          id: `bug-${Date.now()}`,
          flow_name: data.flow_name,
          persona: data.persona,
          error: data.error,
          severity: data.severity,
          timestamp: new Date().toISOString(),
        }, ...prev].slice(0, 50)); // Keep last 50 bugs
      }
    };

    ws.onerror = (error) => {
      console.error('WebSocket error:', error);
    };

    return () => {
      ws.close();
    };
  }, [swarmJobId]);

  // Auto-refresh job status
  useEffect(() => {
    if (swarmJob?.status === 'running') {
      const interval = setInterval(() => {
        refetch();
      }, 5000);
      return () => clearInterval(interval);
    }
  }, [swarmJob?.status, refetch]);

  if (!swarmJob) {
    return <div>Loading...</div>;
  }

  const isRunning = swarmJob.status === 'running';
  const overallProgress = Object.values(personaProgress).reduce((a, b) => a + b, 0) /
    (Object.keys(personaProgress).length || 1);

  return (
    <Card className="h-full">
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>Swarm Execution</CardTitle>
            <CardDescription>
              Testing {swarmJob.flow_count || 0} flows with {swarmJob.agent_count} agents
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Badge variant={isRunning ? 'default' : 'success'}>
              {swarmJob.status}
            </Badge>
            {isRunning && (
              <>
                <Button size="sm" variant="outline">
                  <Pause className="h-4 w-4" />
                </Button>
                <Button size="sm" variant="destructive">
                  <StopCircle className="h-4 w-4" />
                </Button>
              </>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Overall Progress */}
        <div className="space-y-2">
          <div className="flex items-center justify-between text-sm">
            <span>Overall Progress</span>
            <span className="font-medium">{Math.round(overallProgress)}%</span>
          </div>
          <Progress value={overallProgress} />
        </div>

        {/* Persona Progress */}
        <div className="space-y-3">
          <h4 className="text-sm font-medium">Persona Progress</h4>
          {Object.entries(personaProgress).map(([persona, progress]) => {
            const Icon = PERSONA_ICONS[persona as keyof typeof PERSONA_ICONS];
            const color = PERSONA_COLORS[persona as keyof typeof PERSONA_COLORS];

            return (
              <div key={persona} className="space-y-1">
                <div className="flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2">
                    {Icon && <Icon className={cn("h-4 w-4", color)} />}
                    <span className="capitalize">{persona.replace('_', ' ')}</span>
                  </span>
                  <span className="font-medium">{Math.round(progress)}%</span>
                </div>
                <Progress value={progress} className="h-1.5" />
              </div>
            );
          })}
        </div>

        {/* Live Bug Feed */}
        <div className="space-y-2">
          <h4 className="text-sm font-medium flex items-center justify-between">
            Live Bug Discovery
            <Badge variant="secondary">
              {bugEvents.length} bugs found
            </Badge>
          </h4>
          <ScrollArea className="h-48 rounded-md border p-2">
            {bugEvents.length === 0 ? (
              <div className="text-center text-sm text-muted-foreground py-4">
                No bugs discovered yet...
              </div>
            ) : (
              <div className="space-y-2">
                {bugEvents.map((bug) => {
                  const Icon = PERSONA_ICONS[bug.persona as keyof typeof PERSONA_ICONS];
                  return (
                    <div
                      key={bug.id}
                      className="text-xs p-2 rounded-lg bg-muted/50 space-y-1"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-medium flex items-center gap-1">
                          {Icon && <Icon className="h-3 w-3" />}
                          {bug.flow_name}
                        </span>
                        <Badge
                          variant={
                            bug.severity === 'high' ? 'destructive' :
                            bug.severity === 'medium' ? 'warning' :
                            'secondary'
                          }
                          className="text-xs"
                        >
                          {bug.severity}
                        </Badge>
                      </div>
                      <p className="text-muted-foreground line-clamp-2">
                        {bug.error}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </ScrollArea>
        </div>

        {/* Stats */}
        {!isRunning && (
          <div className="grid grid-cols-2 gap-2 pt-2">
            <Card>
              <CardContent className="p-3">
                <div className="flex items-center gap-2">
                  <CheckCircle className={`h-4 w-4 ${qaColors.successIcon}`} />
                  <div>
                    <p className="text-xs text-muted-foreground">Success Rate</p>
                    <p className="text-lg font-semibold">
                      {swarmJob.success_rate || 0}%
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-3">
                <div className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 text-red-500" />
                  <div>
                    <p className="text-xs text-muted-foreground">Total Bugs</p>
                    <p className="text-lg font-semibold">
                      {swarmJob.total_bugs || bugEvents.length}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

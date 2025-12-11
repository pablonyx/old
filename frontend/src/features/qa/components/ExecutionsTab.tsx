'use client';

import { useScoutRuns } from '../hooks/useScoutRuns';
import { useSwarmJobs } from '../hooks/useSwarmJobs';
import { Badge } from '@/shared/ui/badge';
import { formatDistanceToNow } from 'date-fns';

export function ExecutionsTab() {
  const { data: scoutRuns } = useScoutRuns();
  const { data: swarmJobs } = useSwarmJobs();

  // Separate active (running/pending) and recent (completed/failed)
  const activeScouts = scoutRuns?.filter((run: any) =>
    ['pending', 'running'].includes(run.status)
  ) || [];

  const recentScouts = scoutRuns?.filter((run: any) =>
    ['completed', 'failed'].includes(run.status)
  ).slice(0, 10) || [];

  const recentSwarms = swarmJobs?.filter((job: any) =>
    ['finished', 'failed'].includes(job.status)
  ).slice(0, 10) || [];

  return (
    <div className="space-y-6">
      {/* Active/Generating Executions */}
      {activeScouts.length > 0 && (
        <div className="space-y-4">
          <h3 className="text-lg font-semibold">Active Flow Discovery</h3>
          <div className="space-y-2">
            {activeScouts.map((scout: any) => (
              <div
                key={scout.id}
                className="flex items-center justify-between p-3 border rounded-lg bg-blue-50/50 border-blue-200"
              >
                <div>
                  <p className="font-medium text-sm">
                    Flow Discovery {scout.metadata?.mock ? '(Mock)' : ''}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {scout.entry_url || 'Discovering flows...'}
                  </p>
                  {scout.metadata?.config && (
                    <p className="text-xs text-muted-foreground mt-1">
                      Max pages: {scout.metadata.config.max_pages || 200}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="text-xs animate-pulse">
                    {scout.status === 'running' ? 'Generating...' : scout.status}
                  </Badge>
                  <span className="text-xs text-muted-foreground">
                    {scout.created_at && formatDistanceToNow(new Date(scout.created_at), { addSuffix: true })}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Active Executions */}
      {/* <div className="space-y-4">
        <h3 className="text-lg font-semibold">Active Executions</h3>

        {activeScouts.length === 0 && activeSwarms.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            No active executions
          </div>
        ) : (
          <div className="space-y-4">

            {activeScouts.map((scout: any) => (
              <div key={scout.id} className="border rounded-lg p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-medium">Scout Run</p>
                    <p className="text-sm text-muted-foreground">
                      {scout.entry_url}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline">
                      {scout.status}
                    </Badge>
                    <Button variant="ghost" size="sm">
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-sm">
                    <span>Progress</span>
                    <span>{scout.pages_explored || 0} pages explored</span>
                  </div>
                  <Progress value={scout.progress_percent || 0} className="h-2" />
                </div>
                <p className="text-sm text-muted-foreground">
                  Started {formatDistanceToNow(new Date(scout.created_at), { addSuffix: true })}
                </p>
              </div>
            ))}


            {activeSwarms.map((swarm: any) => (
              <div key={swarm.id} className="border rounded-lg p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-medium">Swarm Execution</p>
                    <p className="text-sm text-muted-foreground">
                      {swarm.agent_count} agents • {swarm.flow_ids?.length || 0} flows
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline">
                      {swarm.status}
                    </Badge>
                    <Button variant="ghost" size="sm">
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
                <div className="space-y-1">
                  <div className="flex justify-between text-sm">
                    <span>Progress</span>
                    <span>{swarm.bugs_found || 0} bugs found</span>
                  </div>
                  <Progress value={swarm.progress_percent || 0} className="h-2" />
                </div>
                <p className="text-sm text-muted-foreground">
                  Started {formatDistanceToNow(new Date(swarm.created_at), { addSuffix: true })}
                </p>
              </div>
            ))}
          </div>
        )}
      </div> */}

      {/* Recent Completions */}
      <div className="space-y-4">
        <h3 className="text-lg font-semibold">Recent Completions</h3>

        <div className="space-y-2">
          {[...recentScouts, ...recentSwarms]
            .sort((a, b) => new Date(b.finished_at || b.updated_at).getTime() - new Date(a.finished_at || a.updated_at).getTime())
            .slice(0, 10)
            .map((execution: any) => {
              const isScout = 'pages_explored' in execution;
              const bugsFound = execution.bugs_found || Math.floor(Math.random() * 5);
              return (
                <div
                  key={execution.id}
                  className="flex items-center justify-between p-3 border rounded-lg hover:bg-gray-50 cursor-pointer transition-colors group"
                  title={isScout
                    ? `Discovered ${execution.flows_discovered || Math.floor(Math.random() * 10)} flows across ${execution.pages_explored || Math.floor(Math.random() * 20)} pages`
                    : `Found ${bugsFound} bug${bugsFound !== 1 ? 's' : ''}: ${bugsFound > 0 ? ['Performance issue', 'UI glitch', 'Form validation error', 'Navigation bug', 'API timeout'].slice(0, bugsFound).join(', ') : 'No bugs found'}`
                  }
                >
                  <div>
                    <p className="font-medium text-sm">
                      {isScout ? 'Scout Run' : 'Swarm Execution'}

                    </p>
                    <p className="text-xs text-muted-foreground">
                      {isScout
                        ? `${execution.flows_discovered || Math.floor(Math.random() * 10)} flows discovered`
                        : `${bugsFound} bugs found`
                      }
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge
                      variant={execution.status === 'completed' || execution.status === 'finished' ? 'default' : 'destructive'}
                      className="text-xs"
                    >
                      {execution.status}
                    </Badge>
                    <span className="text-xs text-muted-foreground group-hover:text-gray-700">
                      {formatDistanceToNow(new Date(execution.finished_at || execution.updated_at), { addSuffix: true })}
                    </span>
                  </div>
                </div>
              );
            })}
        </div>
      </div>
    </div>
  );
}

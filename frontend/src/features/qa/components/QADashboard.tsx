'use client';

import { useState } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { Title } from '@/shared/ui/Title';
import { ScoutProgress } from './ScoutProgress';
import { FlowSuccessMatrix } from './FlowSuccessMatrix';
import { BugBoard } from './BugBoard';
import { FlowList } from './FlowList';
import { SwarmExecutionPanel } from './SwarmExecutionPanel';
import { useScoutRuns } from '../hooks/useScoutRuns';
import { useSwarmJobs } from '../hooks/useSwarmJobs';
import { useBugReports } from '../hooks/useBugReports';
import { useUserFlows } from '../hooks/useUserFlows';
import { Button } from '@/shared/ui/button';
import { Sparkles, Play } from 'lucide-react';
import { FlowSynthesisDialog } from './FlowSynthesisDialog';
import Link from 'next/link';
import { DEMO_MODE } from '@/lib/constants';

export function QADashboard() {
  const [isScoutDialogOpen, setIsScoutDialogOpen] = useState(false);
  const [selectedSwarmJobId, setSelectedSwarmJobId] = useState<string | null>(null);

  const { data: scoutRuns } = useScoutRuns();
  const { data: swarmJobs } = useSwarmJobs();
  const { data: bugs } = useBugReports();
  const { data: flows } = useUserFlows();

  // Find any running swarm to show in execution panel
  const runningSwarm = swarmJobs?.find((job: any) => job.status === 'running');
  const displaySwarmId = selectedSwarmJobId || runningSwarm?.id;

  // Calculate bug stats
  const criticalBugs = bugs?.filter(b => b.severity === 'critical').length || 0;
  const totalBugs = bugs?.length || 0;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <Title title="Autonomous QA" removeMargin />
        <div className="flex items-center gap-2">
          <Link href="/qa/video-bugs">
            <Button variant="outline">
              <Play className="mr-2 h-4 w-4" />
              Video Bugs
            </Button>
          </Link>
          <Button onClick={() => setIsScoutDialogOpen(true)}>
            <Sparkles className="mr-2 h-4 w-4" />
            Synthesize Flows
          </Button>
        </div>
      </div>

      <Tabs defaultValue="overview" className="space-y-4">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="scout">Scout Runs</TabsTrigger>
          <TabsTrigger value="flows">User Flows</TabsTrigger>
          <TabsTrigger value="bugs">Bug Board</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-4">
          {/* Clean stats row */}
          <div className="flex items-center gap-8 text-sm text-muted-foreground py-4 border-b">
            <div>
              <span className="font-medium text-foreground text-lg">
                {DEMO_MODE ? 3 : (scoutRuns?.filter((r: any) => r.status === 'running').length || 0)}
              </span>
              <span className="ml-2">active scout runs</span>
              <span className="ml-1">·</span>
              <span className="ml-1">{DEMO_MODE ? 24 : (scoutRuns?.filter((r: any) => r.status === 'completed').length || 0)} completed today</span>
            </div>
            <div className="border-l pl-8">
              <span className="font-medium text-foreground text-lg">{flows?.length || 0}</span>
              <span className="ml-2">flows discovered</span>
            </div>
            <div className="border-l pl-8">
              <span className="font-medium text-foreground text-lg">{totalBugs}</span>
              <span className="ml-2">bugs found</span>
              <span className="ml-1">·</span>
              <span className="ml-1 text-destructive">{criticalBugs} critical</span>
            </div>
          </div>

          {/* Show execution panel for running swarms */}
          {displaySwarmId && runningSwarm && (
            <SwarmExecutionPanel swarmJobId={displaySwarmId} />
          )}

          {/* Show success matrix for completed swarms */}
          {selectedSwarmJobId && !runningSwarm && (
            <FlowSuccessMatrix swarmJobId={selectedSwarmJobId} />
          )}

          {swarmJobs && swarmJobs.length > 0 && !selectedSwarmJobId && (
            <div className="border rounded-lg p-4">
              <h3 className="text-lg font-semibold mb-4">Recent Swarm Executions</h3>
              <div className="space-y-2">
                {swarmJobs.slice(0, 5).map((job: any) => (
                  <div
                    key={job.id}
                    className="flex items-center justify-between p-3 rounded-lg border cursor-pointer hover:bg-gray-50"
                    onClick={() => setSelectedSwarmJobId(job.id)}
                  >
                    <div>
                      <p className="font-medium">{job.base_url}</p>
                      <p className="text-sm text-muted-foreground">
                        {job.agent_count} agents • {new Date(job.created_at).toLocaleDateString()}
                      </p>
                    </div>
                    <div className="text-sm">
                      <span className={`px-2 py-1 rounded-full text-xs font-medium ${
                        job.status === 'completed' ? 'bg-green-100 text-green-800' :
                        job.status === 'running' ? 'bg-blue-100 text-blue-800' :
                        job.status === 'failed' ? 'bg-red-100 text-red-800' :
                        'bg-gray-100 text-gray-800'
                      }`}>
                        {job.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </TabsContent>

        <TabsContent value="scout">
          <ScoutProgress />
        </TabsContent>

        <TabsContent value="flows">
          <FlowList />
        </TabsContent>

        <TabsContent value="bugs">
          <BugBoard />
        </TabsContent>
      </Tabs>

      <FlowSynthesisDialog
        isOpen={isScoutDialogOpen}
        onClose={() => setIsScoutDialogOpen(false)}
      />
    </div>
  );
}

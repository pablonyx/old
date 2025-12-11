'use client';

import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import {
  AlertCircle,
  Settings,
  Globe
} from 'lucide-react';

import { DashboardLayout } from '@/shared/ui/dashboard-layout';
import { Button } from '@/shared/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { Badge } from '@/shared/ui/badge';
import { Title } from '@/shared/ui/Title';
import { http as api } from '@/shared/api/client';
import { FlowsTab } from '../components/FlowsTab';
import { SwarmRunsTab } from '../components/SwarmRunsTab';
import { BugsBoard } from '../components/BugsBoard';
import { QASuiteDashboard } from '../types';

export default function SuiteDashboardPage() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const suiteId = params.id as string;
  const defaultTab = searchParams.get('tab') || 'flows';

  const { data: dashboard, isLoading, error } = useQuery({
    queryKey: ['qa-suite-dashboard', suiteId],
    queryFn: async () => {
      const response = await api.get<QASuiteDashboard>(`/api/v1/qa/suites/${suiteId}/dashboard`);
      return response.data;
    },
  });

  if (isLoading) {
    return (
      <DashboardLayout
        breadcrumbs={[
          { label: 'QA', href: '/qa' },
          { label: 'Suites', href: '/qa/suites' },
          { label: 'Loading...', href: '#' },
        ]}
      >
        <div className="flex items-center justify-center h-64">
          <div className="text-muted-foreground">Loading dashboard...</div>
        </div>
      </DashboardLayout>
    );
  }

  if (error || !dashboard) {
    return (
      <DashboardLayout
        breadcrumbs={[
          { label: 'QA', href: '/qa' },
          { label: 'Suites', href: '/qa/suites' },
          { label: 'Error', href: '#' },
        ]}
      >
        <div className="flex items-center justify-center h-64">
          <div className="text-destructive">Failed to load dashboard</div>
        </div>
      </DashboardLayout>
    );
  }

  const { suite, metrics } = dashboard;
  const hasIssues = (metrics.critical_bugs || 0) > 0 || (metrics.high_bugs || 0) > 0;

  return (
    <DashboardLayout
      breadcrumbs={[
        { label: 'QA', href: '/qa' },
        { label: 'Suites', href: '/qa/suites' },
        { label: suite.name, href: `/qa/suites/${suite.id}` },
      ]}
    >
      <div className="space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <Title title={suite.name} removeMargin />
            {suite.description && (
              <p className="text-muted-foreground mt-2">{suite.description}</p>
            )}
            {suite.base_url && (
              <div className="flex items-center gap-2 text-sm text-muted-foreground mt-2">
                <Globe className="h-4 w-4" />
                <span>{suite.base_url}</span>
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            {hasIssues && (
              <Badge variant="destructive">
                <AlertCircle className="h-3 w-3 mr-1" />
                Issues Found
              </Badge>
            )}
            <Button
              onClick={() => router.push(`/suites/${suiteId}`)}
            >
              <Settings className="mr-2 h-4 w-4" />
              Settings
            </Button>
          </div>
        </div>



        {/* Main Content Tabs */}
        <Tabs defaultValue={defaultTab} className="space-y-4">
          <TabsList>
            <TabsTrigger value="flows">Flows</TabsTrigger>
            <TabsTrigger value="swarms">Swarm Runs</TabsTrigger>
            <TabsTrigger value="bugs">Bugs</TabsTrigger>
          </TabsList>

          <TabsContent value="flows" className="space-y-4">
            <FlowsTab suiteId={parseInt(suiteId)} />
          </TabsContent>

          <TabsContent value="swarms" className="space-y-4">
            <SwarmRunsTab
              suiteId={parseInt(suiteId)}
              activeSwarms={dashboard.active_swarms}
              completedSwarms={dashboard.recent_completed_swarms}
            />
          </TabsContent>

          <TabsContent value="bugs" className="space-y-4">
            <BugsBoard
              suiteId={parseInt(suiteId)}
              bugs={dashboard.recent_bugs}
            />
          </TabsContent>
        </Tabs>
      </div>
    </DashboardLayout>
  );
}

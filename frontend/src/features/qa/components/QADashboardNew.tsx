'use client';

import { useState } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { Title } from '@/shared/ui/Title';
import { FlowsTabNew } from './FlowsTabNew';
import { ExecutionsTab } from './ExecutionsTab';
import { BugDiscoveryTable } from './BugDiscoveryTable';
import { useBugReports } from '../hooks/useBugReports';
import { Button } from '@/shared/ui/button';
import { Sparkles, Download } from 'lucide-react';
import { FlowDiscoveryDialogNew } from './FlowDiscoveryDialogNew';

export function QADashboardNew() {
  const [isDiscoveryDialogOpen, setIsDiscoveryDialogOpen] = useState(false);
  const { data: bugs, isLoading: bugsLoading } = useBugReports();

  return (
    <div className="space-y-4">
      {/* Beta Warning - Only show in production */}
      {process.env.NODE_ENV === 'production' && (
        <div className="bg-gradient-to-r from-blue-50 to-indigo-50 border border-blue-200/50 rounded-lg p-4 mb-4">
          <div className="flex items-center gap-2">
            <svg className="w-5 h-5 text-blue-600 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z" />
            </svg>
            <div>
              <p className="text-sm font-medium text-blue-900">Beta Feature</p>
              <p className="text-sm text-blue-800">Autonomous QA is currently in beta. Features and functionality may change.</p>
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center mt-6 justify-between">
        <Title title="Autonomous QA" removeMargin />
        <div className="flex items-center gap-2">
          <Button onClick={() => setIsDiscoveryDialogOpen(true)}>
            <Sparkles className="mr-2 h-4 w-4" />
            Discover Flows
          </Button>
          <Button variant="outline">
            <Download className="mr-2 h-4 w-4" />
            Import Flow
          </Button>
        </div>
      </div>

      <Tabs defaultValue="flows" className="space-y-4">
        <TabsList>
          <TabsTrigger value="flows">Flows</TabsTrigger>
          <TabsTrigger value="executions">Executions</TabsTrigger>
          <TabsTrigger value="bugs">Bugs</TabsTrigger>
        </TabsList>

        <TabsContent value="flows" className="mt-4">
          <FlowsTabNew />
        </TabsContent>

        <TabsContent value="executions" className="mt-4">
          <ExecutionsTab />
        </TabsContent>

        <TabsContent value="bugs" className="mt-4">
          <BugDiscoveryTable bugs={bugs || []} isLoading={bugsLoading} />
        </TabsContent>
      </Tabs>

      <FlowDiscoveryDialogNew
        isOpen={isDiscoveryDialogOpen}
        onClose={() => setIsDiscoveryDialogOpen(false)}
      />
    </div>
  );
}

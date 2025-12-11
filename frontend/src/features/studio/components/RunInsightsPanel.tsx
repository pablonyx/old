'use client';
import React from 'react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@shared/ui/tabs';
import { List, Network, AlertTriangle, Database } from 'lucide-react';
import { useRunLogs, useRunNetwork, useRunVariables } from '../context/RunSession';
import { LogsPane } from './LogsPane';
import { NetworkTimeline } from './NetworkTimeline';
import { ErrorsPane } from './ErrorsPane';
import { VariablesPane } from './VariablesPane';

export default function RunInsightsPanel() {
  const logs = useRunLogs();
  const net  = useRunNetwork();
  const variables = useRunVariables();

  // Memoize error filtering to avoid recalculating on every render
  const errors = React.useMemo(() => {
    return logs.filter((log: any) => {
      // Check for error-level logs
      if (log.level === 'error') return true;

      // Check for failed/error command status events
      if (log.event === 'command_status' && (log.status === 'failed' || log.status === 'error')) {
        return true;
      }

      // Also include any log that has errorDetails
      if (log.errorDetails) return true;

      return false;
    });
  }, [logs]);

  return (
    <Tabs defaultValue="logs" className="h-full flex flex-col overflow-hidden">
      {/* header with right-aligned tabs */}
      <div className="border-b bg-white/95 px-4 py-3 flex items-center justify-between flex-shrink-0">
        <h3 className="text-sm font-medium text-gray-900">Run Insights</h3>
        <TabsList aria-label="Run insights" className="bg-gray-100 p-1">
          <TabsTrigger
            value="logs"
            className="px-3 py-1.5 text-xs font-medium rounded-md data-[state=active]:bg-white data-[state=active]:shadow-sm transition-all"
          >
            <List className="w-3.5 h-3.5 mr-1.5" />
            Logs
            {logs.length > 0 && (
              <span className="ml-1.5 rounded-full bg-gray-600 text-white text-[9px] px-1.5 py-0.5 min-w-[16px] text-center">
                {logs.length}
              </span>
            )}
          </TabsTrigger>

          <TabsTrigger
            value="errors"
            className="px-3 py-1.5 text-xs font-medium rounded-md data-[state=active]:bg-white data-[state=active]:shadow-sm transition-all"
          >
            <AlertTriangle className="w-3.5 h-3.5 mr-1.5" />
            Errors
            {errors.length > 0 && (
              <span className="ml-1.5 rounded-full bg-red-500 text-white text-[9px] px-1.5 py-0.5 min-w-[16px] text-center">
                {errors.length}
              </span>
            )}
          </TabsTrigger>

          <TabsTrigger
            value="network"
            className="px-3 py-1.5 text-xs font-medium rounded-md data-[state=active]:bg-white data-[state=active]:shadow-sm transition-all"
          >
            <Network className="w-3.5 h-3.5 mr-1.5" />
            Network
            {net.length > 0 && (
              <span className="ml-1.5 rounded-full bg-blue-500 text-white text-[9px] px-1.5 py-0.5 min-w-[16px] text-center">
                {net.length}
              </span>
            )}
          </TabsTrigger>

          <TabsTrigger
            value="variables"
            className="px-3 py-1.5 text-xs font-medium rounded-md data-[state=active]:bg-white data-[state=active]:shadow-sm transition-all"
          >
            <Database className="w-3.5 h-3.5 mr-1.5" />
            Variables
            {variables.length > 0 && (
              <span className="ml-1.5 rounded-full bg-green-500 text-white text-[9px] px-1.5 py-0.5 min-w-[16px] text-center">
                {variables.length}
              </span>
            )}
          </TabsTrigger>
        </TabsList>
      </div>

      {/* content panes */}
      <TabsContent value="logs" className="flex-1 overflow-auto m-0">
        <LogsPane logs={logs} />

      </TabsContent>
      <TabsContent value="errors" className="flex-1 overflow-auto m-0">
        <ErrorsPane errors={errors} />
      </TabsContent>
      <TabsContent value="network" className="flex-1 overflow-auto m-0">
        <NetworkTimeline events={net} />
      </TabsContent>
      <TabsContent value="variables" className="flex-1 overflow-auto m-0">
        <VariablesPane variables={variables} />
      </TabsContent>
    </Tabs>
  );
}

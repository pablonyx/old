'use client';

import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { makeClient } from '@/shared/api/client';
import { RunsApi } from '@/generated';
import { SuiteRunDetailPage } from './SuiteRunDetailPage';
import { DashboardLayout } from '@/shared/ui/dashboard-layout';
import { BasicLoader } from '@/shared/ui/loader';

const runsApi = makeClient(RunsApi);

interface SuiteRunDetailWrapperProps {
  suiteRunId: string;
}

export function SuiteRunDetailWrapper({ suiteRunId }: SuiteRunDetailWrapperProps) {
  // First, fetch the suite run to get the suite_id
  const { data: suiteRun, isLoading, error } = useQuery({
    queryKey: ['suite-run-basic', suiteRunId],
    queryFn: async () => {
      // Get the list of suite runs and find the one we need
      const runs = await runsApi.listSuiteRunsApiV1RunsSuiteRunsGet({ limit: 1000 });
      const run = runs.find(r => r.id === suiteRunId);
      if (!run) {
        throw new Error('Suite run not found');
      }
      return run;
    },
    enabled: !!suiteRunId
  });

  if (isLoading) {
    return (
      <DashboardLayout>
        <div className="flex justify-center py-8">
          <BasicLoader size={32} />
        </div>
      </DashboardLayout>
    );
  }

  if (error || !suiteRun || !suiteRun.suite_id) {
    return (
      <DashboardLayout>
        <div className="text-center py-8">
          <p className="text-gray-500">
            {error ? 'Error loading suite run' : 'Suite run not found'}
          </p>
        </div>
      </DashboardLayout>
    );
  }

  // Now render the actual detail page with the suite ID
  return <SuiteRunDetailPage suiteId={suiteRun.suite_id} suiteRunId={suiteRunId} />;
}

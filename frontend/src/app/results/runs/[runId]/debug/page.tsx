'use client';

import { RunDebugView } from '@/features/runs/components/RunDebugView';

interface PageProps {
  params: {
    runId: string;
  };
}

export default function RunDebugPage({ params }: PageProps) {
  return <RunDebugView runId={params.runId} />;
}

'use client';

import { useParams } from 'next/navigation';
import { ReplayPage } from '@/features/replay/components/ReplayPage';

export default function RunReplayPage() {
  const params = useParams();
  const runId = params.runId as string;

  return <ReplayPage runId={runId} />;
}

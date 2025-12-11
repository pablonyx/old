'use client';

import { useParams } from 'next/navigation';
import { RunDetailPage } from '@/features/results/components';

export default function TestRunDetail() {
  const params = useParams();
  const runId = params?.id as string;

  return <RunDetailPage runId={runId} />;
}

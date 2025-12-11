'use client';

import { useParams } from 'next/navigation';
import { RunDetailPage } from '@/features/results/components';

export default function RunDetail() {
  const params = useParams();
  const runId = params?.runId as string;

  return <RunDetailPage runId={runId} />;
}

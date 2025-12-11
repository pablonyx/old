'use client';

import { useParams } from 'next/navigation';
import { SuiteRunDetailWrapper } from '@/features/results/components';

export default function SuiteRunDetail() {
  const params = useParams();
  const suiteRunId = params?.id as string;

  // Use a wrapper component that will fetch the suite run
  // and extract the suite ID from it
  return <SuiteRunDetailWrapper suiteRunId={suiteRunId} />;
}

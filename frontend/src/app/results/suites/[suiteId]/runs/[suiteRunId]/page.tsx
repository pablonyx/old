import { SuiteRunDetailPage } from '@/features/results/components';

export default function Page({ params }: { params: { suiteId: string; suiteRunId: string } }) {
  return <SuiteRunDetailPage suiteId={parseInt(params.suiteId, 10)} suiteRunId={params.suiteRunId} />;
}

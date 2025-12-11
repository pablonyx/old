import { BugDetailWrapper } from '@/features/qa/components/BugDetailWrapper';

interface BugDetailPageProps {
  params: {
    bugId: string;
  };
}

export default function BugDetailPage({ params }: BugDetailPageProps) {
  return <BugDetailWrapper bugId={params.bugId} />;
}

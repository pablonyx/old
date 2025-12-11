'use client';

import { useRouter } from 'next/navigation';
import { BugDetailView } from './BugDetailView';
import { useBugReports } from '../hooks/useBugReports';
import { DEMO_MODE, DEMO_PREFILLED_MODE } from '@/lib/constants';
import { BugReportRead, BugSeverityEnum, BugEvidenceTypeEnum } from '@/generated';
import { DashboardLayout } from '@/shared/ui/dashboard-layout';

interface BugDetailWrapperProps {
  bugId: string;
}

export function BugDetailWrapper({ bugId }: BugDetailWrapperProps) {
  const router = useRouter();
  const { data: bugs, isLoading } = useBugReports();

  const bug = bugs?.find(b => b.id === bugId);
  const bugIds = bugs?.map(b => b.id) || [];
  const currentIndex = bugIds.indexOf(bugId);
  const hasPrevious = currentIndex > 0;
  const hasNext = currentIndex < bugIds.length - 1;

  const handleNavigate = (direction: 'previous' | 'next') => {
    if (direction === 'previous' && hasPrevious) {
      router.push(`/qa/bugs/${bugIds[currentIndex - 1]}`);
    } else if (direction === 'next' && hasNext) {
      router.push(`/qa/bugs/${bugIds[currentIndex + 1]}`);
    }
  };

  if (isLoading) {
    return (
      <DashboardLayout
        breadcrumbs={[
          { label: 'Autonomous QA', href: '/qa' },
          { label: 'Bugs', href: '/qa' },
          { label: '...' }
        ]}
      >
        <div className="flex items-center justify-center h-96">
          <p className="text-gray-500">Loading bug details...</p>
        </div>
      </DashboardLayout>
    );
  }

  if (!bug) {
    // In demo mode, create a fake bug to display
    if (DEMO_MODE || DEMO_PREFILLED_MODE) {
      const demoBug: BugReportRead = {
        id: bugId,
        swarm_job_id: 'demo-swarm-123',
        suite_id: 1,
        flow_id: 'demo-flow-456',
        agent_name: 'QA Agent #3',
        url: 'https://example.com/checkout',
        description: 'The checkout button becomes unresponsive after entering invalid credit card information multiple times. Users must refresh the page to continue with their purchase.',
        severity: BugSeverityEnum.High,
        occurrence_count: 5,
        error_type: 'UI Interaction Error',
        reproduction_steps: [
          'Navigate to the checkout page',
          'Add items to cart',
          'Enter invalid credit card number (e.g., 1234 5678 9012 3456)',
          'Click "Submit Payment" button',
          'Repeat steps 3-4 three times',
          'Observe that the submit button no longer responds to clicks'
        ],
        first_seen_at: new Date(Date.now() - 24 * 60 * 60 * 1000), // 1 day ago
        created_at: new Date(Date.now() - 24 * 60 * 60 * 1000),
        updated_at: new Date(),
        bug_evidence: [
          {
            id: 'evidence-1',
            bug_report_id: bugId,
            type: BugEvidenceTypeEnum.Screenshot,
            url: 'https://s3.example.com/screenshots/checkout-error.png',
            meta: {
              width: 1920,
              height: 1080,
              description: 'Checkout page with unresponsive submit button'
            },
            created_at: new Date()
          },
          {
            id: 'evidence-2',
            bug_report_id: bugId,
            type: BugEvidenceTypeEnum.Console,
            url: '',
            meta: {
              level: 'error',
              message: 'TypeError: Cannot read property "submit" of null',
              timestamp: new Date().toISOString()
            },
            created_at: new Date()
          }
        ]
      };

      return (
        <DashboardLayout
          breadcrumbs={[
            { label: 'Autonomous QA', href: '/qa' },
            { label: 'Bugs', href: '/qa' },
            { label: 'Bug Details' }
          ]}
        >
          <BugDetailView
            bug={demoBug}
            onNavigate={handleNavigate}
            hasPrevious={false}
            hasNext={false}
          />
        </DashboardLayout>
      );
    }

    return (
      <DashboardLayout
        breadcrumbs={[
          { label: 'Autonomous QA', href: '/qa' },
          { label: 'Bugs', href: '/qa' },
          { label: 'Bug not found' }
        ]}
      >
        <div className="flex items-center justify-center h-96">
          <p className="text-gray-500">Bug not found</p>
        </div>
      </DashboardLayout>
    );
  }

  return (
    <DashboardLayout
      breadcrumbs={[
        { label: 'Autonomous QA', href: '/qa' },
        { label: 'Bugs', href: '/qa' },
        { label: `Bug #${bug.id.slice(0, 8)}` }
      ]}
    >
      <BugDetailView
        bug={bug}
        onNavigate={handleNavigate}
        hasPrevious={hasPrevious}
        hasNext={hasNext}
      />
    </DashboardLayout>
  );
}

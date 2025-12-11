'use client';

import { DashboardLayout } from '@/shared/ui/dashboard-layout';
import { QADashboardNew } from '../components/QADashboardNew';

export default function QAPage() {
  return (
    <DashboardLayout
      breadcrumbs={[
        { label: 'Autonomous QA', href: '/qa' },
      ]}
    >
      <QADashboardNew />
    </DashboardLayout>
  );
}

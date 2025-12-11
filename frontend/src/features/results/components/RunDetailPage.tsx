'use client';

import React from 'react';
import { ModernUnifiedResultsView } from './ModernUnifiedResultsView';

interface RunDetailPageProps {
  runId: string;
}

export function RunDetailPage({ runId }: RunDetailPageProps) {
  return <ModernUnifiedResultsView runId={runId} />;
}

'use client';

import { useParams, redirect } from 'next/navigation';

export default function RunReplayPage() {
  const params = useParams<{ id: string }>();
  const runId = params.id as string;

  // Redirect to the unified view
  redirect(`/results/test-runs/${runId}`);
}

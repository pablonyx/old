'use client';

import { useParams, redirect } from 'next/navigation';

export default function RunDebugPage() {
  const params = useParams<{ id: string }>();

  // Redirect to the unified view
  redirect(`/results/test-runs/${params.id}`);
}

'use client';

import { DraftStepsProvider } from '../context/DraftSteps';
import { RunSessionProvider } from '../context/RunSession';
import Studio from './Studio';
import { useState } from 'react';

interface StudioWithContextProps {
  slug?: string;
  startUrl?: string | null;
  initialDraftSteps?: any[];
  initialAuthSteps?: any[];
  authModule?: any;
}

export default function StudioWithContext({
  slug,
  startUrl,
  initialDraftSteps,
  initialAuthSteps,
  authModule,
}: StudioWithContextProps) {
  // State for execution, will be passed down
  // const [executionState, setExecutionState] = useState<'idle' | 'executing'>('idle');
  const [saveDialogOpen, setSaveDialogOpen] = useState<boolean>(false);

  return (
    <RunSessionProvider>
      <DraftStepsProvider
        initialSlug={slug}
        initialDraftSteps={initialDraftSteps}
        initialAuthSteps={initialAuthSteps}
      >

        <div className="flex flex-col h-screen">
          <Studio
            startUrl={startUrl}
            initialLocalSteps={initialDraftSteps}
            initialAuthSteps={initialAuthSteps}
            authModule={authModule}
            saveDialogOpen={saveDialogOpen}
            setSaveDialogOpen={setSaveDialogOpen}
          />
        </div>
      </DraftStepsProvider>
    </RunSessionProvider>
  );
}

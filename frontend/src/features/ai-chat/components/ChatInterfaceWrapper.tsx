"use client";

import dynamic from 'next/dynamic';
import { Suspense } from 'react';
import { Loader2 } from 'lucide-react';

// Dynamically import ChatInterface with no SSR
const ChatInterface = dynamic(
  () => import('./ChatInterface'),
  {
    ssr: false,
    loading: () => (
      <div className="flex items-center justify-center h-full">
        <Loader2 className="animate-spin text-gray-400" size={24} />
      </div>
    )
  }
);

interface StepMeta {
  type: string;
  initialPayload?: Record<string, any>;
}

interface ChatInterfaceWrapperProps {
  studioSessionId: string;
  testId?: number;
  onClose?: () => void;
  onAddStep?: (stepMeta: StepMeta) => void;
}

export default function ChatInterfaceWrapper(props: ChatInterfaceWrapperProps) {
  return (
    <Suspense fallback={
      <div className="flex items-center justify-center h-full">
        <Loader2 className="animate-spin text-gray-400" size={24} />
      </div>
    }>
      <ChatInterface {...props} />
    </Suspense>
  );
}

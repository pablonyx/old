'use client';

import { QueryProvider } from '@/shared/context';
import { SessionProvider } from '@/shared/context/session-context';
import { ThemeProvider } from 'next-themes';
import { CustomToaster } from '@/shared/ui/custom-toaster';
import { PostHogProvider } from '@/components/PostHogProvider';
import { InvitesModal } from '@/features/invites/components';

interface ProvidersProps {
  children: React.ReactNode;
  initialSession?: any;
}

export function Providers({ children, initialSession }: ProvidersProps) {
  return (
    <ThemeProvider attribute="class" defaultTheme="light">
      <PostHogProvider>
        <QueryProvider>
          <SessionProvider initialData={initialSession}>
            {children}
            <InvitesModal />
            <CustomToaster position="top-right" />
          </SessionProvider>
        </QueryProvider>
      </PostHogProvider>
    </ThemeProvider>
  );
}

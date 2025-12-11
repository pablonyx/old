import './globals.css';
import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import { AuthGuard } from './auth-guard';
import { getCurrentUserServer } from '@/lib/ssApi';
import { Providers } from './providers';
import { ErrorBoundary } from '@/components/ErrorBoundary';

const inter = Inter({ subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'Keystone - AI Web Testing Platform',
  description: 'AI-powered end-to-end testing platform with self-healing tests',
};

export const dynamic = 'force-dynamic';

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Try to get the user session server-side
  let initialSession;
  try {
    initialSession = await getCurrentUserServer();
  } catch (error) {
    console.error('Error fetching initial session:', error);
    // Continue without initial data on error
  }

  return (
    <html lang="en" suppressHydrationWarning>
      <body className={inter.className}>
        <ErrorBoundary>
          <Providers initialSession={initialSession}>
            <AuthGuard>
              <div vaul-drawer-wrapper="" className="bg-background">
                {children}
              </div>
            </AuthGuard>
          </Providers>
        </ErrorBoundary>
      </body>
    </html>
  );
}

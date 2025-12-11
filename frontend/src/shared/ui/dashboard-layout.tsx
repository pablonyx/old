'use client';
import { Sidebar } from '@/shared/ui/sidebar';
import { Breadcrumb } from '@/shared/ui/breadcrumb';
import { Menu as MenuIcon } from 'lucide-react';
import { useState, useEffect } from 'react';
import { cn } from '@shared/utils';
import { FeedbackWidget } from '@/features/feedback';


interface BreadcrumbItem {
  label: string;
  href?: string;
}

interface DashboardLayoutProps {
  children: React.ReactNode;
  title?: string;
  breadcrumbs?: BreadcrumbItem[];
  noPadding?: boolean;
}

export function DashboardLayout({
  children,
  title,
  breadcrumbs,
  noPadding = false,
}: DashboardLayoutProps) {
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  // Close sidebar when pressing escape key
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMobileSidebarOpen(false);
      }
    };

    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, []);

  return (
    <div className="flex h-screen w-screen overflow-hidden overscroll-hidden bg-neutral-50">
      {/* Sidebar – visible on md+ */}
      <aside className="z-20 hidden !w-[240px] flex-none md:block">
        <Sidebar />
      </aside>

      {/* Mobile sidebar overlay - shown when toggled */}
      <div
        className={cn(
          'fixed inset-0 z-40 bg-black/50 transition-opacity duration-300 md:hidden',
          isMobileSidebarOpen ? 'opacity-100' : 'pointer-events-none opacity-0'
        )}
        onClick={() => setIsMobileSidebarOpen(false)}
      ></div>

      {/* Mobile sidebar */}
      <div
        className={cn(
          'fixed inset-y-0 left-0 z-40 w-64 transform bg-white transition-transform duration-300 ease-out md:hidden',
          isMobileSidebarOpen ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        <Sidebar />
      </div>

      {/* Main content column */}
      <div className="flex h-full flex-grow flex-col overflow-hidden">
        {/* Main header */}
        <header className="sticky top-0 z-10 border-gray-200 bg-neutral-50 md:hidden">
          <div className="flex h-14 items-center justify-between px-2">
            <button
              type="button"
              className="inline-flex h-10 w-10 items-center justify-center rounded-md p-0 hover:bg-gray-100 md:hidden"
              onClick={() => setIsMobileSidebarOpen(!isMobileSidebarOpen)}
            >
              <MenuIcon size={20} />
            </button>

            <div className="font-medium md:hidden">
              {title || 'Dashboard'}
            </div>

            <div className="w-10" />
          </div>
        </header>

        {/* Main content */}
        <main className="mr-2 mt-2 -mb-2 flex flex-col flex-grow overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-lg">
          {/* Page title - desktop */}
          {(title || breadcrumbs) && (
            <div className="flex h-12 flex-shrink-0 items-center justify-between border-b border-neutral-200 px-4 md:px-6">
              <div className="flex items-center">
                {breadcrumbs ? (
                  <Breadcrumb items={breadcrumbs} />
                ) : (
                  title && <h1 className="text-sm font-[550] text-neutral-900">{title}</h1>
                )}
              </div>
            </div>
          )}

          {/* Scrollable content area */}
          <div className={cn(
            "flex-grow overflow-y-auto",
            !noPadding && "px-4 py-2 md:px-6"
          )}>
            <div className={cn(
              "mx-auto",
              !noPadding ? "max-w-6xl mt-2" : "h-full"
            )}>
              {children}
            </div>
          </div>
        </main>
      </div>

      {/* Feedback Widget */}
      <FeedbackWidget />
    </div>
  );
}

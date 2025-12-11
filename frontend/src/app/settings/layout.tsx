'use client';

import { DashboardLayout } from '@/shared/ui/dashboard-layout';
import { usePathname } from 'next/navigation';

// Map pathname segments to page titles
const pathnameToTitle: Record<string, string> = {
  '/settings/user': 'User Settings',
  '/settings/organization': 'Organization Settings',
  '/settings/members': 'Team Members',
  '/settings/variables': 'Environment Variables',
  '/settings/organization/new': 'Create Organization',
};

// const tabs = [
//   { name: "User", href: "/settings/user" },
//   { name: "Organization", href: "/settings/organization" },
//   { name: "Team Members", href: "/settings/members" },
//   // { name: "Billing", href: "/settings/billing" },
// ];

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  return (
    <DashboardLayout
      title={pathnameToTitle[pathname] || 'Settings'}

    >
      <div className="space-y-6 py-4">
        {/* <div className="border-b border-gray-200">
          <nav className="flex space-x-8" aria-label="Settings tabs">
            {tabs.map((tab) => {
              const isActive = pathname === tab.href;
              return (
                <Link
                  key={tab.name}
                  href={tab.href}
                  className={cn(
                    "py-4 px-1 border-b-2 font-medium text-sm",
                    isActive
                      ? "border-blue-500 text-blue-600"
                      : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300"
                  )}
                  aria-current={isActive ? "page" : undefined}
                >
                  {tab.name}
                </Link>
              );
            })}
          </nav>
        </div> */}

        {children}
      </div>
    </DashboardLayout>
  );
}

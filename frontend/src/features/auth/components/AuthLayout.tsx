'use client';

import Link from 'next/link';

interface AuthLayoutProps {
  children: React.ReactNode;
}

export const AuthLayout = ({ children }: AuthLayoutProps) => {
  return (
    <div className="flex min-h-screen flex-col bg-gray-50">
      <header className="border-b border-gray-200 bg-white p-4">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4">
          <Link href="/" className="flex items-center">
            {/* Replace with your actual logo */}
            <div className="h-8 w-8 rounded bg-blue-600"></div>
            <span className="ml-2 text-xl font-semibold">Platform</span>
          </Link>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-12">
        {children}
      </main>

      <footer className="border-t border-gray-200 bg-white p-4 text-center text-sm text-gray-500">
        <div className="mx-auto max-w-7xl px-4">
          <p>&copy; {new Date().getFullYear()} Your Company. All rights reserved.</p>
        </div>
      </footer>
    </div>
  );
};

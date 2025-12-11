'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useGoogleLogin, magicAuthApiV1AuthMagicGet } from '@/features/auth/hooks';

export default function LoginPage() {;
  const { googleLogin } = useGoogleLogin();


  return (
    <div className="flex h-screen">
      {/* LEFT COLUMN — form */}
      <section className="flex-1 flex items-center justify-center px-8 lg:px-16">
        <div className="w-full max-w-md">
          {/* Logo */}
          <div className="flex justify-center">
            <Image className="w-40 h-40" src="/logo.png" alt="Keystone" width={120} height={40} />
          </div>

          <h1 className="text-4xl font-semibold text-neutral-900 text-center">Stress-Free Testing</h1>
          <p className="mt-3 text-base text-neutral-600 text-center">
            Welcome to the future of software quality.
          </p>

          {/* Google button */}
          <button
            className="mt-10 w-full h-12 border border-neutral-300 flex items-center justify-center gap-3 rounded-lg hover:bg-neutral-50 transition-colors"
            onClick={googleLogin}
            type="button"
          >
            <svg className="w-5 h-5" viewBox="0 0 24 24">
              <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
              <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
              <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
              <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
            </svg>
            <span className="text-sm font-medium text-neutral-700">Sign in with Google</span>
          </button>

          <div className="relative my-8">
            <div className="absolute inset-0 flex items-center">
              <div className="w-full border-t border-neutral-200"></div>
            </div>
            <div className="relative flex justify-center text-xs uppercase">
              <span className="bg-white px-4 text-neutral-500">OR</span>
            </div>
          </div>



          <button
            onClick={magicAuthApiV1AuthMagicGet}
            className="w-full h-12 bg-neutral-900  text-sm text-white rounded-lg hover:bg-neutral-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors font-medium"
          >
           Sign in with Magic Link
          </button>


          <p className="mt-8 text-center text-sm text-neutral-500">
            Don&apos;t have an account?{' '}
            <Link href="https://tally.so/r/w7zyML" className="font-medium text-neutral-900 hover:underline">
              Sign up
            </Link>
          </p>


        </div>
      </section>
      {/* RIGHT COLUMN — hero image (dark mode) */}
      <aside className="hidden lg:block w-2/5 bg-neutral-900">
        <div className="h-full flex items-center justify-center p-12">
          <div className="max-w-lg">
            <h2 className="text-3xl font-bold text-white mb-6">
              Autonomous testing that actually works
            </h2>
            <p className="text-lg text-neutral-200 leading-relaxed">
              Build, run, and maintain E2E tests without the complexity.
              Keystone makes testing as simple as describing what you want to test.
            </p>
          </div>
        </div>
      </aside>
    </div>
  );
}

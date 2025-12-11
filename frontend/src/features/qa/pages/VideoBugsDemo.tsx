'use client';

import { useState } from 'react';
import { VideoBugGrid } from '../components/VideoBugGrid';
import { VideoBugDetail } from '../components/VideoBugDetail';
import { getDemoBugDetail } from '../utils/generateDemoBugs';
import { BugSummary, BugDetail } from '../types/video-bugs';
import { Button } from '@/shared/ui/button';
import { RefreshCw, Sparkles, ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import { useVideoBugs } from '../hooks/useVideoBugs';
import { DEMO_MODE } from '@/lib/constants';
import Link from 'next/link';
import { qaColors } from '../utils/colors';

export default function VideoBugsDemo() {
  const [selectedBug, setSelectedBug] = useState<BugDetail | null>(null);
  const { data: bugs = [], isLoading, refetch } = useVideoBugs();

  const handleBugClick = (bug: BugSummary) => {
    const detailedBug = getDemoBugDetail(bug.id, bugs);
    if (detailedBug) {
      setSelectedBug(detailedBug);
    }
  };

  const handleRefresh = () => {
    refetch();
    toast.success('Demo data refreshed!');
  };

  if (selectedBug) {
    return (
      <div className="h-screen flex flex-col">
        <VideoBugDetail
          bug={selectedBug}
          onClose={() => setSelectedBug(null)}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <div className="bg-white border-b">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="py-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <Link href="/qa">
                  <Button variant="ghost" size="sm">
                    <ArrowLeft className="h-4 w-4 mr-1" />
                    Back to QA
                  </Button>
                </Link>
                <h1 className="text-3xl font-bold text-gray-900">Video Bug Tracking</h1>
                {DEMO_MODE && (
                  <div className={`flex items-center gap-2 px-3 py-1 ${qaColors.demoMode} rounded-full text-sm font-medium`}>
                    <Sparkles className="h-4 w-4" />
                    Demo Mode
                  </div>
                )}
              </div>
              <Button
                variant="outline"
                onClick={handleRefresh}
                disabled={isLoading}
              >
                <RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
            </div>
            <p className="mt-2 text-gray-600">
              Experience debugging like never before. Click any bug to watch the exact moment it occurred.
            </p>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <VideoBugGrid
          bugs={bugs}
          onBugClick={handleBugClick}
          isLoading={isLoading}
        />
      </div>

      {/* Demo Info Banner */}
      {DEMO_MODE && !isLoading && bugs.length > 0 && (
        <div className="fixed bottom-4 right-4 max-w-sm bg-blue-50 border border-blue-200 rounded-lg p-4 shadow-lg">
          <div className="flex items-start gap-3">
            <div className="flex-shrink-0">
              <svg className="h-5 w-5 text-blue-400" viewBox="0 0 20 20" fill="currentColor">
                <path fillRule="evenodd" d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a1 1 0 000 2v3a1 1 0 001 1h1a1 1 0 100-2v-3a1 1 0 00-1-1H9z" clipRule="evenodd" />
              </svg>
            </div>
            <div className="text-sm text-blue-700">
              <p className="font-medium mb-1">Demo Mode Active</p>
              <p>This is simulated data showcasing the video bug tracking feature. In production, these would be real bugs captured during test execution with actual rrweb recordings.</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

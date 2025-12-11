'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { formatDistanceToNow } from 'date-fns';
import { ChevronLeft, CheckCircle2, GitBranch } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { VideoBugDetail } from './VideoBugDetail';
import { BugReport } from '../hooks/useBugReports';
import { CreateTicketModal } from './CreateTicketModal';
import { MarkResolvedModal } from './MarkResolvedModal';
import Image from 'next/image';

interface BugReportWithAnalysis extends BugReport {
  ai_analysis?: {
    expected_behavior: string;
    actual_behavior: string;
    impact: string;
    suggested_fix: string;
  };
}

interface BugDetailViewProps {
  bug: BugReportWithAnalysis;
  onNavigate?: (direction: 'previous' | 'next') => void;
  hasPrevious?: boolean;
  hasNext?: boolean;
}

export function BugDetailView({ bug, onNavigate, hasPrevious = false, hasNext = false }: BugDetailViewProps) {
  const router = useRouter();
  const [isCreateTicketModalOpen, setIsCreateTicketModalOpen] = useState(false);
  const [isMarkResolvedModalOpen, setIsMarkResolvedModalOpen] = useState(false);

  const handleNavigation = (direction: 'previous' | 'next') => {
    if (onNavigate) {
      onNavigate(direction);
    }
  };

  const hasVideo = bug?.bug_evidence?.some(e => e.type === 'rrweb');
  const screenshots = bug?.bug_evidence?.filter(e => e.type === 'screenshot') || [];
  const consoleErrors = bug?.bug_evidence?.filter(e => e.type === 'console') || [];

  // If this bug has video evidence, use the VideoBugDetail component
  if (hasVideo) {
    // Transform bug data to match VideoBugDetail format
    const videoBugData = {
      ...bug,
      rrweb_events: [], // Would be loaded from evidence URL
      steps: bug.reproduction_steps?.map((step, idx) => ({
        timestamp: Date.now() + idx * 1000,
        title: step,
        status: idx === bug.reproduction_steps!.length - 1 ? 'failed' : 'success'
      })) || [],
      network_requests: [],
      console_logs: consoleErrors.map(e => e.meta),
      dom_snapshots: [],
      last_seen_at: (bug.updated_at instanceof Date ? bug.updated_at.toISOString() : bug.updated_at) ||
                    (bug.created_at instanceof Date ? bug.created_at.toISOString() : bug.created_at) ||
                    new Date().toISOString()
    };

    return (
      <div className="space-y-4">
        <Button
          variant="ghost"
          onClick={() => router.push('/qa')}
          className="mb-4"
        >
          <ChevronLeft className="mr-2 h-4 w-4" />
          Back to bugs
        </Button>

        <VideoBugDetail bug={videoBugData as any} onClose={() => router.push('/qa')} />
      </div>
    );
  }

  // Otherwise, show our custom detail view
  return (
    <div className="space-y-8">
      {/* Header with actions */}
      <div className="flex items-start justify-between mt-6">
        <div className="flex-1">
          <h1 className="text-3xl font-semibold text-gray-900">
            {bug.description}
          </h1>
          <p className="text-sm text-gray-600 mt-2 font-mono">{bug.url}</p>
        </div>
        <div className="flex items-center gap-2 ml-8">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setIsCreateTicketModalOpen(true)}
          >
            <GitBranch className="h-4 w-4 mr-2" />
            Create Ticket
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setIsMarkResolvedModalOpen(true)}
          >
            <CheckCircle2 className="h-4 w-4 mr-2" />
            Mark Resolved
          </Button>
        </div>
      </div>

      {/* Video/Screenshot - Hero Section */}
      <div className="relative rounded-lg overflow-hidden bg-gradient-to-br from-gray-900 to-gray-800" style={{ aspectRatio: '16/9', maxHeight: '400px' }}>
        {hasVideo ? (
          <div className="relative w-full h-full flex items-center justify-center">
            {/* Gradient overlay */}
            <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-transparent" />

            {/* Play button and content */}
            <div className="relative z-10 text-center space-y-6">
              <button className="group">
                <div className="w-20 h-20 mx-auto bg-white/90 rounded-full flex items-center justify-center transition-all group-hover:bg-white group-hover:scale-105">
                  <svg className="w-10 h-10 text-gray-900 ml-1" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                </div>
              </button>
              <p className="text-white/90 text-sm font-medium">Click to play recording</p>
            </div>

            {/* Timeline preview at bottom */}
            <div className="absolute bottom-0 left-0 right-0 p-4">
              <div className="relative h-1 bg-white/20 rounded-full">
                <div className="absolute top-0 w-px h-3 bg-red-500" style={{ left: '85%' }}>
                  <div className="absolute -top-6 left-1/2 -translate-x-1/2 bg-red-500 text-white text-xs px-2 py-1 rounded whitespace-nowrap">
                    Error occurred
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : screenshots.length > 0 ? (
          <div className="relative w-full h-full bg-gray-50">
            <Image
              src={screenshots[0].url}
              alt="Bug screenshot"
              fill
              className="object-contain"
              onError={(e) => {
                (e.target as HTMLImageElement).src = 'https://via.placeholder.com/1920x1080/f9fafb/e5e7eb?text=Screenshot+Evidence';
              }}
            />
          </div>
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-gray-50">
            <div className="text-center">
              <p className="text-gray-400 text-sm">No visual evidence available</p>
            </div>
          </div>
        )}
      </div>

      {/* Two Column Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-12">
        {/* Steps to Reproduce */}
        <div>
          <h2 className="text-sm font-medium text-gray-900 mb-6 uppercase tracking-wide">
            Steps to Reproduce
          </h2>
          <ol className="space-y-3">
            {bug.reproduction_steps?.map((step, idx) => (
              <li key={idx} className="flex gap-4 text-sm">
                <span className="text-gray-400 font-mono text-sm mt-0.5">{idx + 1}.</span>
                <span className="text-gray-700 leading-relaxed">{step}</span>
              </li>
            )) || (
              <li className="text-sm text-gray-500">No steps available</li>
            )}
          </ol>
        </div>

        {/* Key Details */}
        <div>
          <h2 className="text-sm font-medium text-gray-900 mb-6 uppercase tracking-wide">
            Key Details
          </h2>
          <div className="space-y-3 text-sm text-gray-600">
            <div className="flex justify-between py-2 border-b border-gray-100">
              <span>First seen</span>
              <span className="font-mono font-medium text-gray-900">
                {formatDistanceToNow(bug.first_seen_at, { addSuffix: true })}
              </span>
            </div>
            <div className="flex justify-between py-2 border-b border-gray-100">
              <span>Occurrences</span>
              <span className="font-mono font-medium text-gray-900">{bug.occurrence_count || 1}</span>
            </div>
            {bug.error_type && (
              <div className="flex justify-between py-2 border-b border-gray-100">
                <span>Type</span>
                <span className="font-mono font-medium text-gray-900">{bug.error_type}</span>
              </div>
            )}
            <div className="flex justify-between py-2 border-b border-gray-100">
              <span>Severity</span>
              <span className="font-mono font-medium text-gray-900 capitalize">{bug.severity}</span>
            </div>
          </div>
        </div>
      </div>

      {/* AI Analysis - Single line if available */}
      {bug.ai_analysis?.suggested_fix && (
        <div className="border-t border-gray-100 pt-8">
          <p className="text-sm text-gray-600">
            <span className="font-medium text-gray-900">Analysis:</span> {bug.ai_analysis.suggested_fix}
          </p>
        </div>
      )}

      {/* Navigation */}
      <div className="flex items-center justify-between pt-8">
        <button
          onClick={() => handleNavigation('previous')}
          disabled={!hasPrevious}
          className="text-sm text-gray-600 hover:text-gray-900 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          ← Previous
        </button>

        <div className="flex gap-1.5">
          <div className="w-2 h-2 rounded-full bg-gray-900" />
          <div className="w-2 h-2 rounded-full bg-gray-300" />
          <div className="w-2 h-2 rounded-full bg-gray-300" />
        </div>

        <button
          onClick={() => handleNavigation('next')}
          disabled={!hasNext}
          className="text-sm text-gray-600 hover:text-gray-900 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          Next →
        </button>
      </div>

      {/* Modals */}
      <CreateTicketModal
        isOpen={isCreateTicketModalOpen}
        onClose={() => setIsCreateTicketModalOpen(false)}
        bug={bug}
      />
      <MarkResolvedModal
        isOpen={isMarkResolvedModalOpen}
        onClose={() => setIsMarkResolvedModalOpen(false)}
        bug={bug}
      />
    </div>
  );
}

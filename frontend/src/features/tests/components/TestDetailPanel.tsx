'use client';

import { useEffect, useRef } from 'react';
import { X, Play, Edit, MoreHorizontal } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { ScrollArea } from '@/shared/ui/scroll-area';
import { useTest, useRunTest } from '../hooks';
import { TestListItem } from '@/generated';
import { ProfessionalStepsSection } from './ProfessionalStepsSection';
import { TestRunsSection } from './TestRunsSection';
import { useRouter } from 'next/navigation';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '@/shared/ui/dropdown-menu';

interface TestDetailPanelProps {
  testSlug: string | null;
  onClose: () => void;
  onEdit?: (test: TestListItem) => void;
}

export function TestDetailPanel({
  testSlug,
  onClose,
  onEdit,
}: TestDetailPanelProps) {
  // Don't render anything if no test is selected
  const panelRef = useRef<HTMLDivElement>(null);
  const router = useRouter();

  // Fetch test data
  const { data: testData, isLoading } = useTest(testSlug || '');
  const runTestMutation = useRunTest();

  // Handle escape key and click outside
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };

    const handleClickOutside = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        onClose();
      }
    };

    if (testSlug) {
      document.addEventListener('keydown', handleEscape);
      document.addEventListener('mousedown', handleClickOutside);
    }

    return () => {
      document.removeEventListener('keydown', handleEscape);
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [testSlug, onClose]);

  // Handle test run
  const handleRunTest = () => {
    if (testData?.test?.id) {
      runTestMutation.mutate({
        testId: Number(testData.test.id),
        payload: { trigger: 'manual' }
      });
      // Success toast is handled by the mutation hook
    }
  };

  // Handle edit
  const handleEdit = () => {
    if (testData?.test && onEdit) {
      onEdit(testData.test as unknown as TestListItem);
    }
  };

  // Handle step click - navigate to Studio
  const handleStepClick = (stepIndex: number) => {
    if (testData?.test?.slug) {
      router.push(`/studio/${testData.test.slug}?step=${stepIndex}`);
    }
  };

  if (!testSlug) return null;

  return (
    <>
      {/* Backdrop */}
      <div className="fixed inset-0 bg-black/20 z-40" />

      {/* Panel */}
      <div
        ref={panelRef}
        className="fixed right-0 top-0 bottom-0 w-96 bg-white border-l border-gray-200 z-50 flex flex-col shadow-xl"
      >
        {/* Header */}
        <div className="flex-shrink-0 p-6 border-b border-gray-100">
          <div className="flex items-start justify-between mb-2">
            <h2 className="text-lg font-semibold text-gray-900 pr-4">
              {testData?.test?.name || 'Loading...'}
            </h2>
            <Button
              variant="ghost"
              size="sm"
              onClick={onClose}
              className="h-8 w-8 p-0 text-gray-400 hover:text-gray-600"
            >
              <X className="h-4 w-4" />
            </Button>
          </div>

          {testData?.test && (
            <div className="flex items-center gap-2 text-sm text-gray-600">
              <span>{testData.test.base_url?.url || 'No URL'}</span>
              <span>•</span>
              {testData.test.is_auth_module && <span>Auth Module</span>}
              {testData.test.is_step_module && <span>Step Module</span>}
              {testData.test.is_setup_module && <span>Setup Module</span>}
              {testData.test.is_teardown_module && <span>Teardown Module</span>}
              {!testData.test.is_auth_module &&
               !testData.test.is_step_module &&
               !testData.test.is_setup_module &&
               !testData.test.is_teardown_module && (
                <span>Regular Test</span>
              )}
              <span>•</span>
              <span>{testData.steps?.length || 0} steps</span>
            </div>
          )}
        </div>

        {/* Content */}
        <ScrollArea className="flex-1">
          <div className="p-6 space-y-8">
            {isLoading ? (
              <div className="flex items-center justify-center py-12">
                <div className="h-8 w-8 animate-spin rounded-full border-4 border-gray-200 border-t-gray-600" />
              </div>
            ) : testData ? (
              <>
                {/* Steps Section */}
                <ProfessionalStepsSection
                  steps={testData.steps || []}
                  onStepClick={handleStepClick}
                />

                {/* Recent Runs Section */}
                <TestRunsSection
                  testId={testData.test?.id}
                  lastRunAt={testData.test?.last_run_at}
                  duration={testData.test?.duration}
                  status={testData.test?.status}
                  runCount={testData.test?.runCount}
                />
              </>
            ) : (
              <div className="text-center py-12 text-gray-500">
                Test not found
              </div>
            )}
          </div>
        </ScrollArea>

        {/* Actions Footer */}
        {testData?.test && (
          <div className="flex-shrink-0 p-6 border-t border-gray-100">
            <div className="flex items-center justify-center gap-3">
              <Button
                onClick={handleRunTest}
                disabled={runTestMutation.isPending}
                className="flex-1"
              >
                <Play className="h-4 w-4 mr-2" />
                Run Test
              </Button>

              <Button
                variant="outline"
                onClick={handleEdit}
                className="flex-1"
              >
                <Edit className="h-4 w-4 mr-2" />
                Edit
              </Button>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" size="sm" className="h-10 w-10 p-0">
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => router.push(`/studio/${testData.test?.slug}`)}>
                    Open in Studio
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => router.push(`/tests/${testData.test?.slug}`)}>
                    View Details
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={handleEdit}>
                    Edit Test Details
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

'use client';

import { useState, useEffect } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { TestListItem } from '@/generated';
import { TestConfigStatusBadge } from './TestConfigStatus';
import { Table, TableBody, TableHead, TableHeader, TableRow, TableCell } from '@shared/ui/table';
import { Button } from '@shared/ui/button';
import {
  Play,
  Trash2,
  MoreHorizontal,
  FileEdit,
  Loader2,
  ArrowUp,
  ExternalLink
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '@shared/ui/dropdown-menu';
import { toast } from 'sonner';
import { useRunTest, useTests } from '../hooks';
import { getDemoFlow } from '@/features/qa/demo/demoApi';
import { DEMO_MODE } from '@/lib/constants';

interface ProvisionalTestsTabProps {
  suiteId: number;
  onPromote?: (testId: number) => void;
}

// Configuration for which test to use as provisional
const PROVISIONAL_TEST_SLUG = 'test'; // This can be configured to any test slug in the suite

export function ProvisionalTestsTab({ suiteId, onPromote }: ProvisionalTestsTabProps) {
  const [isGenerating, setIsGenerating] = useState(false);
  const [showTest, setShowTest] = useState(false);
  const [flowName, setFlowName] = useState('');
  const [flowDescription, setFlowDescription] = useState('');
  const [provisionalTest, setProvisionalTest] = useState<TestListItem | null>(null);
  const searchParams = useSearchParams();
  const router = useRouter();
  const runTestMutation = useRunTest();

  // Fetch tests from the suite to find our provisional test
  const { data: tests = [] } = useTests({ suite_id: suiteId });

  // Find the test to use as provisional based on slug
  useEffect(() => {
    if (tests.length > 0) {
      const testToUse = tests.find(t => t.slug === PROVISIONAL_TEST_SLUG) || tests[0];
      if (testToUse) {
        setProvisionalTest(testToUse);
      }
    }
  }, [tests]);

  // Check if we're coming from flow generation
  useEffect(() => {
    const generateFlowId = searchParams.get('generateFlow');
    if (generateFlowId) {
      // Show generating animation
      setIsGenerating(true);
      setShowTest(false);

      // Fetch flow details to get the name
      if (DEMO_MODE) {
        getDemoFlow(generateFlowId).then(flow => {
          if (flow) {
            setFlowName(flow.title);
            setFlowDescription(flow.description);
          }
        });
      }

      // Simulate generation time (40 seconds)
      setTimeout(() => {
        setIsGenerating(false);
        setShowTest(true);
      }, 2000);

      // Clear URL params
      const newParams = new URLSearchParams(searchParams);
      newParams.delete('generateFlow');
      newParams.delete('instructions');
      router.replace(`/suites/${suiteId}?tab=provisional`);
    } else {
      // If no generation param, just show existing provisional tests
      setShowTest(true);
    }
  }, [searchParams, suiteId, router]);

  const handleRunTest = async (test: TestListItem) => {
    try {
      await runTestMutation.mutateAsync({
        testId: parseInt(test.id),
        payload: { trigger: 'manual', expand_scenarios: true }
      });
      toast.success('Test run started');
    } catch {
      toast.error('Failed to run test');
    }
  };

  const handlePromote = async (test: TestListItem) => {
    if (onPromote) {
      onPromote(parseInt(test.id));
      window.open("http://localhost:3000/suites/27", "_self")
      toast.success('Test promoted successfully');

      // Remove the provisional test from view and redirect to tests tab
      setShowTest(false);

      // Navigate to tests tab
      const newParams = new URLSearchParams(searchParams);
      newParams.set('tab', 'tests');
      newParams.delete('generateFlow');
      newParams.delete('instructions');
      router.push(`/suites/${suiteId}?${newParams.toString()}`);
    }
  };

  if (!showTest && !isGenerating) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center">
        <div className="text-sm text-gray-500">
          No provisional tests yet. Generate tests from discovered flows to see them here.
        </div>
      </div>
    );
  }

  if (!provisionalTest && !isGenerating) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center">
        <div className="text-sm text-gray-500">
          No tests available in this suite to use as provisional.
        </div>
      </div>
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow isHeader>
          <TableHead className="pr-6">Name</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {isGenerating && (
          <TableRow>
            <TableCell className="px-6 whitespace-nowrap">
              <div className="flex flex-col">
                <div className="flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                  <span className="text-sm font-medium text-gray-900">
                    {flowName || 'Generating test from flow...'}
                  </span>
                  <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-gray-100 text-gray-600">
                    Generating
                  </span>
                </div>
                <div className="mt-1 text-xs text-gray-500">
                  {flowDescription || 'AI is analyzing the flow and creating test steps'}
                </div>
              </div>
            </TableCell>
            <TableCell className="px-6 whitespace-nowrap">
              <div className="flex items-center gap-1.5">
                <div className="h-2 w-2 bg-blue-600 rounded-full animate-pulse" />
                <span className="text-xs text-gray-500">In Progress</span>
              </div>
            </TableCell>
            <TableCell className="px-6 whitespace-nowrap">
              <span className="text-xs text-gray-400">Actions available after generation</span>
            </TableCell>
          </TableRow>
        )}
        {showTest && provisionalTest && !isGenerating && (
          <TableRow>
            <TableCell className="px-6 whitespace-nowrap">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  // Navigate to studio for the provisional test
                  window.location.href = `/studio/${provisionalTest.slug}`;
                }}
                className="group flex flex-col text-left w-full"
              >
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-gray-900 group-hover:underline">
                    {flowName || provisionalTest.name}
                  </span>
                  <ExternalLink className="h-3 w-3 text-gray-400 opacity-0 group-hover:opacity-100 transition-opacity" />
                  <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-amber-100 text-amber-800">
                    Provisional
                  </span>
                </div>
                <div className="mt-1 text-xs text-gray-500">
                  {flowDescription || provisionalTest.description || 'Test generated from discovered flow'}
                </div>
              </button>
            </TableCell>
            <TableCell className="px-6 whitespace-nowrap">
              <TestConfigStatusBadge
                firstSavedAt={provisionalTest.first_saved_at ? provisionalTest.first_saved_at.toISOString() : null}
                hasDraft={provisionalTest.has_draft || false}
                updatedAt={provisionalTest.updated_at ? provisionalTest.updated_at.toISOString() : null}
                executionMode={provisionalTest.execution_mode}
                hasBusinessLogicDescription={!!provisionalTest.business_logic_description}
              />
            </TableCell>
            <TableCell className="px-6 whitespace-nowrap">
              <div className="flex items-center gap-2">
                {/* <a href={`/studio/${provisionalTest.slug}`}>
                    <Button variant="outline" size="sm" className="gap-1">
                      Studio
                      <ExternalLink className="h-3 w-3" />
                    </Button>
                  </a> */}
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => handlePromote(provisionalTest)}
                  className="gap-1"
                >
                  <ArrowUp className="h-3 w-3" />
                  Promote
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="sm">
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => handleRunTest(provisionalTest)}>
                      <Play className="mr-2 h-4 w-4" />
                      Run Test
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={(event) => {
                      if (event.metaKey || event.ctrlKey) {
                        window.open(`/studio/${provisionalTest.slug}`, '_blank');
                      } else {
                        window.location.href = `/studio/${provisionalTest.slug}`;
                      }
                    }}>
                      <FileEdit className="mr-2 h-4 w-4" />
                      Edit in Studio
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="text-red-600">
                      <Trash2 className="mr-2 h-4 w-4" />
                      Discard
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </TableCell>
          </TableRow>
        )}
      </TableBody>
    </Table>
  );
}

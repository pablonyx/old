import { useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ListFilter, BarChart2, GitBranch, Sparkles, Globe, Variable } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@shared/ui/tabs';
import { Card, CardContent } from '@shared/ui/card';


// Import hooks and types
import { useDeleteSuite, useRunSuite, useRemoveTestFromSuite } from '@/features/suites/hooks';
import type { SuiteWithInfo } from '@/generated';

// Import components
import { SuiteHeader } from './SuiteHeader';
import { TestList } from '@/features/tests/components/TestList';
import { DeleteSuiteDialog } from './DeleteSuiteDialog';
import { SuiteModal } from './suite-modal';
import { TestModal } from '@/features/tests/components/TestModal';
import type { TestListItem } from '@/generated';
import { ExecutionMode } from '@/generated';
import { SuiteRunHistoryTable } from '@/components/suites/run-history-table';
import { ScheduleModal } from '@/features/schedules/components/schedule-modal';
import { DependencyGraph } from './DependencyGraph';
import { ProvisionalTestsTab } from '@/features/tests/components/ProvisionalTestsTab';
// import { AITestGenerationModal } from '@/features/ai/components/AITestGenerationModal';
import { getTestExecutionPlan } from '@/features/tests/api';
import { BrowserSettings } from './BrowserSettings';
import { graphColors } from '../utils/graph-colors';
import { SuiteVariablesTab } from '@/features/test-suites/components/SuiteVariablesTab';

interface SuiteDetailProps {
  id: number;
  suite: SuiteWithInfo;
  tests: TestListItem[];
  onRefetch?: () => void;
}

export function SuiteDetail({ id, suite, tests, onRefetch }: SuiteDetailProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const suiteId = id;

  // Get tab from URL params
  const defaultTab = searchParams.get('tab') || 'tests';

  // State for dialogs
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [isSuiteModalOpen, setIsSuiteModalOpen] = useState(false);
  const [testModalMode, setTestModalMode] = useState<'create' | 'edit' | null>(null);
  // const [showAIGenerationModal, setShowAIGenerationModal] = useState(false);
  const [editingTest, setEditingTest] = useState<TestListItem | null>(null);
  const [showScheduleModal, setShowScheduleModal] = useState(false);
  const [executionPlan, setExecutionPlan] = useState<number[][]>([]);

  // Mutation hooks
  const deleteSuiteMutation = useDeleteSuite();
  // const updateSuiteMutation = useUpdateSuite(suiteId); // TODO: Remove if not needed
  const runSuiteMutation = useRunSuite();
  const removeTestMutation = useRemoveTestFromSuite(suiteId);

  // Fetch execution plan when tests are loaded
  useEffect(() => {
    if (tests && tests.length > 0) {
      const testIds = tests.map(t => parseInt(t.id));
      getTestExecutionPlan(testIds)
        .then(plan => setExecutionPlan(plan))
        .catch(err => console.error('Failed to fetch execution plan:', err));
    }
  }, [tests]);

  // Handle delete suite
  const handleDeleteSuite = async () => {
    try {
      await deleteSuiteMutation.mutateAsync(suiteId);
      router.push('/suites');
    } catch (err) {
      console.error('Error deleting suite:', err);
    }
  };

  // Handle run suite
  const handleRunSuite = async () => {
    try {
      await runSuiteMutation.mutateAsync({ suiteId, runOptions: { trigger: 'manual' } });
    } catch (err) {
      console.error('Error running suite:', err);
      // TODO: Add toast notification for error
    }
  };

  // Handle remove test from suite
  const handleRemoveTest = async (testId: string) => {
    try {
      await removeTestMutation.mutateAsync(parseInt(testId));
    } catch (err) {
      console.error('Error removing test:', err);
    }
  };



  return (
    <div className="space-y-6">
      <SuiteHeader
        suite={suite}
        onEdit={() => setIsSuiteModalOpen(true)}
        onDelete={() => setShowDeleteDialog(true)}
        onRun={handleRunSuite}
        onAddTest={() => setTestModalMode('create')}
        onSchedule={() => setShowScheduleModal(true)}
        runLoading={runSuiteMutation.isPending}
      />

      <Tabs defaultValue={defaultTab} className="mt-6">
        <TabsList className="gap-6 rounded-none border-b border-neutral-200 bg-transparent p-0">
          <TabsTrigger value="tests" className="rounded-none !shadow-none px-0 py-2 text-sm font-medium text-neutral-700 data-[state=active]:border-b-2 data-[state=active]:border-blue-600 data-[state=active]:text-neutral-900 data-[state=active]:bg-transparent">
            <ListFilter className="mr-2 h-4 w-4" />
            Tests
          </TabsTrigger>
          <TabsTrigger value="provisional" className="rounded-none !shadow-none px-0 py-2 text-sm font-medium text-neutral-700 data-[state=active]:border-b-2 data-[state=active]:border-blue-600 data-[state=active]:text-neutral-900 data-[state=active]:bg-transparent">
            <Sparkles className="mr-2 h-4 w-4" />
            Provisional
          </TabsTrigger>
          <TabsTrigger value="results" className="rounded-none !shadow-none px-0 py-2 text-sm font-medium text-neutral-700 data-[state=active]:border-b-2 data-[state=active]:border-blue-600 data-[state=active]:text-neutral-900 data-[state=active]:bg-transparent">
            <BarChart2 className="mr-2 h-4 w-4" />
            Runs
          </TabsTrigger>
          <TabsTrigger value="dependencies" className="rounded-none !shadow-none px-0 py-2 text-sm font-medium text-neutral-700 data-[state=active]:border-b-2 data-[state=active]:border-blue-600 data-[state=active]:text-neutral-900 data-[state=active]:bg-transparent">
            <GitBranch className="mr-2 h-4 w-4" />
            Dependencies
          </TabsTrigger>
          <TabsTrigger value="browser-settings" className="rounded-none !shadow-none px-0 py-2 text-sm font-medium text-neutral-700 data-[state=active]:border-b-2 data-[state=active]:border-blue-600 data-[state=active]:text-neutral-900 data-[state=active]:bg-transparent">
            <Globe className="mr-2 h-4 w-4" />
            Browser Settings
          </TabsTrigger>
          <TabsTrigger value="variables" className="rounded-none !shadow-none px-0 py-2 text-sm font-medium text-neutral-700 data-[state=active]:border-b-2 data-[state=active]:border-blue-600 data-[state=active]:text-neutral-900 data-[state=active]:bg-transparent">
            <Variable className="mr-2 h-4 w-4" />
            Variables
          </TabsTrigger>
        </TabsList>

        <TabsContent value="tests" className="mt-4">
          <Card>
            <CardContent className="p-0">
              <TestList
                tests={tests}
                onDelete={(test) => handleRemoveTest(test.id)}
                onEditDetails={(test) => {
                  setEditingTest(test);
                  setTestModalMode('edit');
                }}
                onTestClick={(test) => {
                  router.push(`/tests/${test.slug}`)
                }}
                onCreateTest={() => setTestModalMode('create')}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="provisional" className="mt-4">
          <Card>
            <CardContent className="p-0">
              <ProvisionalTestsTab
                suiteId={suiteId}
                onPromote={async (_testId: number) => {
                  // In a real app, this would move the test from provisional to regular tests
                  onRefetch?.();
                }}
              />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="results" className="mt-4">
          <Card>
            <CardContent className="p-0">
              <SuiteRunHistoryTable suiteId={suiteId} />
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="dependencies" className="mt-4">
          <Card>
            <CardContent className="p-6">
              <div className="space-y-4">
                <div>
                  <h3 className="text-lg font-semibold mb-2">Test Execution Flow</h3>
                  <p className="text-sm text-gray-600 mb-4">
                    This graph shows how tests depend on each other and their execution order.
                    Tests in the same vertical column can run in parallel.
                  </p>
                </div>
                <DependencyGraph
                  tests={tests}
                  executionPlan={executionPlan}
                  onNodeClick={(testId) => {
                    const test = tests.find(t => parseInt(t.id) === testId);
                    if (test?.slug) {
                      router.push(`/tests/${test.slug}`);
                    }
                  }}
                />
                <div className="flex items-center gap-6 text-sm text-gray-600">
                  <div className="flex items-center gap-2">
                    <div className={`w-4 h-4 ${graphColors.authModule.legendBg} rounded`}></div>
                    <span>Auth Module</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className={`w-4 h-4 ${graphColors.dependency.legendBg} rounded`}></div>
                    <span>Dependency Test</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className={`w-4 h-4 ${graphColors.test.legendBg} rounded`}></div>
                    <span>Regular Test</span>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="browser-settings" className="mt-4">
          <BrowserSettings suiteId={suiteId} />
        </TabsContent>

        <TabsContent value="variables" className="mt-4">

          <SuiteVariablesTab suiteId={String(suiteId)} />
        </TabsContent>
      </Tabs>

      {/* Dialogs */}
      <DeleteSuiteDialog
        open={showDeleteDialog}
        onOpenChange={setShowDeleteDialog}
        onConfirm={handleDeleteSuite}
        suiteName={suite.name}
      />

      {isSuiteModalOpen && (
        <SuiteModal
          isOpen={isSuiteModalOpen}
          onClose={() => setIsSuiteModalOpen(false)}
          onSuccess={() => {
            setIsSuiteModalOpen(false);
            onRefetch?.();
          }}
          existingSuite={suite}
        />
      )}

      {testModalMode && (
        <TestModal
          isOpen={!!testModalMode}
          onClose={() => {
            setTestModalMode(null);
            setEditingTest(null);
          }}
          mode={testModalMode}
          test={editingTest || undefined}
          hideBaseUrlSelector={true}
          onSubmit={async (
            name: string,
            url: string,
            description: string,
            authModuleId?: number,
            baseUrlId?: number,
            fileIds?: string[],
            isAuthModule?: boolean,
            dependencyIds?: number[],
            businessLogicDescription?: string,
            isDevBranchTest?: boolean,
            expectedRedirectUrl?: string,
            suiteId?: number,
            generateWithAI?: boolean,
            isStepModule?: boolean,
            isSetupModule?: boolean,
            isTeardownModule?: boolean,
            loginStartUrl?: string,
            executionMode?: ExecutionMode
          ) => {
            try {
              if (generateWithAI) {
                // Use AI test generation
                const { generateTestWithAI } = await import('@/features/ai/api');
                await generateTestWithAI({
                  goal: name.trim(),
                  base_url: url,
                  suite_id: suiteId || suiteId,
                  business_logic: businessLogicDescription?.trim() || undefined,
                });

                setTestModalMode(null);
                // Refresh the page to show the new provisional test
                onRefetch?.();

                // TODO: Show a notification that test generation has started
              } else {
                // Handle regular test creation
                const slug = name
                  .trim()
                  .toLowerCase()
                  .replace(/[^a-z0-9]+/g, '-')
                  .replace(/(^-|-$)+/g, '');

                const payload = {
                  slug,
                  name: name.trim(),
                  description: description.trim() || undefined,
                  business_logic_description: businessLogicDescription?.trim() || undefined,
                  default_tags: [],
                  auth_module_id: authModuleId,
                  base_url_id: baseUrlId,
                  file_ids: fileIds,
                  is_auth_module: isAuthModule || false,
                  is_step_module: isStepModule || false,
                  is_setup_module: isSetupModule || false,
                  is_teardown_module: isTeardownModule || false,
                  dependency_ids: dependencyIds || [],
                  is_dev_branch_test: isDevBranchTest || false,
                  expected_redirect_url: expectedRedirectUrl,
                  login_start_url: loginStartUrl,
                  suite_id: suiteId || suiteId, // Use passed suite ID or default to current suite
                  execution_mode: executionMode || ExecutionMode.Steps,
                };

                const { createTest } = await import('@/features/tests/api');
                const response = await createTest(payload as any);
                setTestModalMode(null);

                // For natural language tests, navigate to test details instead of studio
                if (executionMode === ExecutionMode.NaturalLanguage) {
                  // Close modal and refresh the test list
                  onRefetch?.();
                  // Could also navigate to test details page if it exists
                  // router.push(`/tests/${response.slug}`);
                } else {
                  router.push(`/studio/${response.slug}`);
                }
              }
            } catch (err) {
              console.error('Failed to create test:', err);
            }
          }}
          defaultSuiteId={suiteId}
        />
      )}

      {/* EditTestModal is now integrated into TestModal */}

      {/* Schedule Modal */}
      {showScheduleModal && (
        <ScheduleModal
          isOpen={showScheduleModal}
          onClose={() => setShowScheduleModal(false)}
          defaultSuiteId={suiteId}
        />
      )}

      {/* AI Test Generation Modal */}
      {/* {showAIGenerationModal && (
        <AITestGenerationModal
          isOpen={showAIGenerationModal}
          onClose={() => {
            setShowAIGenerationModal(false);
            // Refresh to show new provisional tests
            refetch();
          }}
          suiteId={suiteId}
          // defaultBaseUrl={''}
        />
      )} */}
    </div>
  );
}

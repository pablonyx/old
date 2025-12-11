import { useEffect, useRef, useState } from 'react';
import { X, Play, Copy, Check, Edit, Trash2, Clock, Link2, Hash } from 'lucide-react';
import { ScrollArea } from '@shared/ui/scroll-area';
import { cn } from '@shared/utils';
import { useTest, useRunTest, useDeleteTest } from '@/features/tests/hooks';
import { useSuites, useAddTestsToSuite } from '@/features/suites/hooks';
import { toast } from 'sonner';
import { useRouter } from 'next/navigation';
import { SuiteWithInfo, ExecutionMode } from '@/generated';
import { DeleteTestDialog } from './steps/DeleteTestDialog';
import { AddToSuiteDialog } from './steps/AddToSuiteDialog';
import { RunHistoryTable } from './RunHistoryTable';
import { TestScenarioTables } from './steps/TestScenarioTables';
import { Button } from '@shared/ui/button';
import { Badge } from '@shared/ui/badge';

interface TestDrawerProps {
  slug: string;
  open: boolean;
  onClose: () => void;
}

export function TestDrawer({ slug, open, onClose }: TestDrawerProps) {
  const drawerRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [showAddToSuiteDialog, setShowAddToSuiteDialog] = useState(false);
  const [selectedSuite, setSelectedSuite] = useState<number | null>(null);

  // Fetch test data
  const { data: testData, isLoading } = useTest(slug);
  const { data: allSuitesData = [] } = useSuites();

  // State for test's suites
  const [suites, setSuites] = useState<SuiteWithInfo[]>([]);

  // Mutation hooks
  const runTestMutation = useRunTest();
  const deleteTestMutation = useDeleteTest();
  const addToSuiteMutation = useAddTestsToSuite(Number(selectedSuite));

  // Process suites that contain this test
  useEffect(() => {
    if (testData?.test?.id && allSuitesData.length > 0) {
      const testId = Number(testData.test.id);
      const testSuites = allSuitesData.filter((suite: SuiteWithInfo) =>
        suite.test_ids && suite.test_ids.includes(testId)
    );

      setSuites(testSuites);
    }
  }, [testData?.test?.id, allSuitesData]);

  // Handle escape key
  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && open) {
        onClose();
      }
    };

    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [open, onClose]);

  // Handle click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (drawerRef.current && !drawerRef.current.contains(e.target as Node)) {
        onClose();
      }
    };

    if (open) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [open, onClose]);

  // Copy URL to clipboard
  const handleCopyUrl = () => {
    const url = testData?.test?.base_url?.url;
    if (url) {
      navigator.clipboard.writeText(url);
      setCopiedUrl(true);
      toast.success('URL copied to clipboard');
      setTimeout(() => setCopiedUrl(false), 2000);
    }
  };

  // Run test
  const handleRunTest = () => {
    if (testData?.test?.id) {
      runTestMutation.mutate({
        testId: Number(testData.test.id),
        payload: { trigger: 'manual' }
      });
    }
  };

  // Handle delete test
  const handleDeleteTest = async () => {
    if (!testData?.test?.id) return;

    try {
      await deleteTestMutation.mutateAsync(Number(testData.test.id));
      onClose();
      // Optionally refresh the parent component
    } catch {
      // Error handling is managed by the hook
    } finally {
      setShowDeleteDialog(false);
    }
  };


  // Handle add to suite
  const handleAddToSuite = async () => {
    if (!testData?.test?.id || !selectedSuite) return;

    try {
      addToSuiteMutation.mutate(
        [Number(testData.test.id)],
        {
          onSuccess: () => {
            const addedSuite = allSuitesData.find(s => s.id === selectedSuite);
            if (addedSuite && !suites.some(s => s.id === selectedSuite)) {
              setSuites([...suites, addedSuite]);
            }
            setShowAddToSuiteDialog(false);
            setSelectedSuite(null);
          }
        }
      );
    } catch (err) {
      toast.error('Error', {
        description: err instanceof Error ? err.message : 'Failed to add test to suite',
      });
    }
  };

  const test = testData?.test;
  const availableSuites = allSuitesData.filter(
    suite => !suites.some(s => s.id === suite.id)
  );

  return (
    <>
      {/* Backdrop */}
      <div
        className={cn(
          'fixed inset-0 bg-black/80 transition-opacity z-40',
          open ? 'opacity-100' : 'opacity-0 pointer-events-none'
        )}
        aria-hidden="true"
      />

      {/* Drawer */}
      <div
        ref={drawerRef}
        className={cn(
          'fixed right-0 top-0 h-full w-full sm:w-[480px] bg-background border-l z-50',
          'transform transition-transform duration-300 ease-in-out',
          open ? 'translate-x-0' : 'translate-x-full'
        )}
      >
        {isLoading ? (
          <div className="flex items-center justify-center h-full">
            <div className="h-8 w-8 animate-spin rounded-full border-2 border-muted border-t-primary" />
          </div>
        ) : test ? (
          <div className="flex flex-col h-full">
            {/* Header */}
            <div className="flex items-center justify-between p-4 border-b">
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-semibold">{test.name}</h2>
                {test.execution_mode === ExecutionMode.NaturalLanguage && (
                  <Badge className="bg-indigo-100 text-indigo-800 hover:bg-indigo-100">
                    NL
                  </Badge>
                )}
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={onClose}
                className="h-8 w-8"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            {/* Test Info */}
            <div className="p-4 space-y-4 border-b">
              {test.description && (
                <p className="text-sm text-muted-foreground">{test.description}</p>
              )}

              <div className="grid gap-3 text-sm">
                {test.base_url?.url && (
                  <div className="flex items-center gap-2">
                    <Link2 className="h-4 w-4 text-muted-foreground" />
                    <button
                      onClick={handleCopyUrl}
                      className="flex-1 text-left font-mono text-xs truncate hover:text-foreground transition-colors"
                    >
                      {test.base_url.url}
                    </button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6"
                      onClick={handleCopyUrl}
                    >
                      {copiedUrl ? (
                        <Check className="h-3 w-3" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                    </Button>
                  </div>
                )}

                {test.default_tags && test.default_tags.length > 0 && (
                  <div className="flex items-center gap-2">
                    <Hash className="h-4 w-4 text-muted-foreground" />
                    <div className="flex gap-1 flex-wrap">
                      {test.default_tags.map((tag: string) => (
                        <Badge key={tag} variant="secondary" className="text-xs">
                          {tag}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="flex gap-2 pt-2">
                {test.execution_mode !== ExecutionMode.NaturalLanguage ? (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => router.push(`/studio/${test.slug}`)}
                    className="flex-1"
                  >
                    <Edit className="h-4 w-4 mr-2" />
                    Edit Test
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      // TODO: Implement edit description dialog for NL tests
                      toast.info('Edit description coming soon');
                    }}
                    className="flex-1"
                  >
                    <Edit className="h-4 w-4 mr-2" />
                    Edit Description
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setShowDeleteDialog(true)}
                  className="text-destructive hover:text-destructive"
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>

            {/* Content */}
            <ScrollArea className="flex-1">
              <div className="divide-y">
                {/* Run History Section */}
                <div className="p-4">
                  <div className="flex items-center gap-2 mb-4">
                    <Clock className="h-4 w-4 text-muted-foreground" />
                    <h3 className="font-medium">Run History</h3>
                  </div>
                  {!testData?.test?.id ? (
                    <div className="text-center py-8 text-muted-foreground">
                      <p className="text-sm">No runs yet</p>
                      <p className="text-xs mt-1">Run this test to see results here</p>
                    </div>
                  ) : (
                    <RunHistoryTable slug={slug} />
                  )}
                </div>

                {/* Scenarios Section */}
                <div className="p-4">
                  <TestScenarioTables testId={testData?.test?.id ? Number(testData.test.id) : 0} />
                </div>
              </div>
            </ScrollArea>

            {/* Footer */}
            <div className="p-4 border-t bg-muted/30">
              <Button
                className="w-full"
                onClick={handleRunTest}
                disabled={runTestMutation.isPending}
              >
                <Play className="h-4 w-4 mr-2" />
                {runTestMutation.isPending ? 'Running...' : 'Run Test'}
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex items-center justify-center h-full">
            <p className="text-muted-foreground">Test not found</p>
          </div>
        )}
      </div>

      {/* Dialogs */}
      <DeleteTestDialog
        open={showDeleteDialog}
        onOpenChange={setShowDeleteDialog}
        onConfirm={handleDeleteTest}
      />

      <AddToSuiteDialog
        open={showAddToSuiteDialog}
        onOpenChange={setShowAddToSuiteDialog}
        availableSuites={availableSuites}
        selectedSuite={selectedSuite}
        onSelectSuite={setSelectedSuite}
        onConfirm={handleAddToSuite}
        isPending={addToSuiteMutation.isPending}
      />
    </>
  );
}

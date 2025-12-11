'use client';

import { DashboardLayout } from '@/shared/ui/dashboard-layout';
import { useState } from 'react';
import { SearchInput } from '@shared/ui/search-input';
import { Button } from '@shared/ui/button';
import { AlertCircle, Trash2, MoreHorizontal, Play, Edit } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@shared/ui/dropdown-menu';
import { SuiteModal, SuiteExportDropdown } from '@/features/suites/components';
import Link from 'next/link';
import { ConfirmationModal } from '@shared/ui/confirmation-modal';
import { Table, TableBody, TableHead, TableHeader, TableRow, TableCell } from '@shared/ui/table';
import {
  useSuites,
  useDeleteSuite,
  useDeleteMultipleSuites,
  useRunSuite
} from '@/features/suites/hooks';
import { Suite as SuiteModel } from '@/features/suites/models';

import { EmptyState } from '@/shared/ui/empty-state';
import { SuiteWithInfo } from '@/generated';
import { Title } from '@/shared/ui/Title';



export default function SuitesPage() {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedSuites, setSelectedSuites] = useState<number[]>([]);
  const [page, setPage] = useState(0);
  const pageSize = 20;
  const [isSuiteModalOpen, setIsSuiteModalOpen] = useState(false);
  const [currentSuite, setCurrentSuite] = useState<SuiteModel | undefined>(undefined);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [suiteToDelete, setSuiteToDelete] = useState<number | null>(null);
  const [isDeleteMultipleModalOpen, setIsDeleteMultipleModalOpen] = useState(false);

  // Use the useSuites hook for data fetching
  const {
    data: suites = [] as SuiteWithInfo[],
    isLoading,
    error,
    refetch
  } = useSuites({
    skip: page * pageSize,
    limit: pageSize,
    search: searchTerm || undefined
  });

  // Use hooks for suite operations
  const deleteSuiteMutation = useDeleteSuite();
  const deleteMultipleSuitesMutation = useDeleteMultipleSuites();
  const runSuiteMutation = useRunSuite();


  // Handle search changes
  const handleSearchChange = (value: string) => {
    setSearchTerm(value);
    setPage(0);
  };

  // Handle pagination
  const handlePreviousPage = () => {
    if (page > 0) setPage(page - 1);
  };

  const handleNextPage = () => {
    if ((page + 1) * pageSize < suites.length) {
      setPage(page + 1);
    }
  };

  // Handle opening the create suite modal
  const handleCreateSuite = () => {
    setCurrentSuite(undefined);
    setIsSuiteModalOpen(true);
  };

  // Handle opening the edit suite modal
  const handleEditSuite = (suite: SuiteModel | SuiteWithInfo) => {
    // Convert SuiteWithInfo to SuiteModel format if needed
    const suiteModel: SuiteModel = {
      ...suite,
      description: suite.description || undefined,
      base_url: suite.base_url || undefined,
      created_at: suite.created_at instanceof Date ? suite.created_at.toISOString() : suite.created_at,
      updated_at: suite.updated_at instanceof Date ? suite.updated_at.toISOString() : suite.updated_at || undefined
    };
    setCurrentSuite(suiteModel);
    setIsSuiteModalOpen(true);
  };

  // Handle deleting a suite
  const handleDeleteSuite = async (suiteId: number) => {
    setSuiteToDelete(suiteId);
    setShowDeleteModal(true);
  };

  const confirmDeleteSuite = async () => {
    if (!suiteToDelete) return;

    try {
      await deleteSuiteMutation.mutateAsync(suiteToDelete);
      setSelectedSuites(prev => prev.filter(id => id !== suiteToDelete));
    } catch (err) {
      console.error('Error deleting suite:', err);
    } finally {
      setShowDeleteModal(false);
      setSuiteToDelete(null);
    }
  };

  const handleDeleteSelectedSuites = async () => {
    try {
      await deleteMultipleSuitesMutation.mutateAsync(selectedSuites);
      setSelectedSuites([]);
      setIsDeleteMultipleModalOpen(false);
    } catch (err) {
      console.error('Error deleting suites:', err);
    }
  };

  // Handle running a suite
  const handleRunSuite = async (suiteId: number) => {
    try {
      await runSuiteMutation.mutateAsync({ suiteId, runOptions: { trigger: 'manual' } });
    } catch (err) {
      console.error('Error running suite:', err);
    }
  };

  return (
    <DashboardLayout
      breadcrumbs={[
        { label: 'Test Suites' }
      ]}
    >
      <div className="space-y-4">
        <div className="flex items-center mt-6 justify-between">
          <Title removeMargin title="Suites"/>
          <div className="flex items-center gap-2">
            {selectedSuites.length === 1 && (
              <SuiteExportDropdown
                suiteId={selectedSuites[0]}
                disabled={false}
              />
            )}
            <Button variant="primary" size="sm" onClick={handleCreateSuite}>
              New Suite
            </Button>
          </div>
        </div>
        <div className="mb-4">
          <SearchInput
            value={searchTerm}
            onChange={handleSearchChange}
            placeholder="Search suites..."
            className="max-w-md"
          />
        </div>
        {isLoading ? (
          <div className="p-8 text-center">
            <p className="text-gray-500">Loading suites...</p>
          </div>
        ) : error ? (
          <div className="flex flex-col items-center p-8 text-center text-red-500">
            <AlertCircle className="mb-2 h-8 w-8" />
            <p>Error loading suites: {error instanceof Error ? error.message : String(error)}</p>
            <Button
              variant="secondary"
              size="sm"
              className="mt-4"
              onClick={() => {
                setPage(0);
                setSearchTerm('');
                refetch();
              }}
            >
              Reset and try again
            </Button>
          </div>
        ) : suites.length === 0 ? (
          <EmptyState
            title="No test suites yet"
            description="Create a test suite to group related tests together"
            action={{
              label: 'New Suite',
              onClick: () => setIsSuiteModalOpen(true),
            }}
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow isHeader>
                <TableHead className="pr-6 pl-4">
                  Name
                </TableHead>
                <TableHead>
                  Base URL
                </TableHead>
                <TableHead className="text-center">
                  Tests
                </TableHead>
                <TableHead>
                  Last Status
                </TableHead>
                <TableHead>
                  Action
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {suites.map(suite => (
                <TableRow key={suite.id}>
                  <TableCell className="pl-4 whitespace-nowrap">
                    <Link href={`/suites/${suite.id}`} className="group flex flex-col">
                      <div className="text-sm font-medium text-gray-900 group-hover:underline">
                        {suite.name}
                      </div>
                      {suite.description && (
                        <div className="mt-1 text-xs text-gray-500">{suite.description}</div>
                      )}
                    </Link>
                  </TableCell>
                  <TableCell className="text-sm whitespace-nowrap text-gray-500">
                    {suite.base_url}
                  </TableCell>
                  <TableCell className="text-sm whitespace-nowrap text-center text-gray-500">
                    {suite.test_count}
                  </TableCell>
                  <TableCell className="text-sm whitespace-nowrap text-sm text-neutral-500" >
                    All passed
                    {/* {suite.last_run_at ? (
                      <div className="flex items-center gap-1" title={`Last run: ${formatRelativeTime(new Date(suite.last_run_at))}`}>
                        {suite.last_run_status === 'completed' && !suite.last_run_failed_tests ? (
                          <CheckCircle className="h-3 w-3 text-green-600" />
                        ) : ['completed', 'failed'].includes(suite.last_run_status || '') ? (
                          <XCircle className="h-3 w-3 text-red-600" />
                        ) : (
                          <div className="h-3 w-3 rounded-full bg-gray-300" />
                        )}
                        <span className="text-xs">
                          {suite.last_run_failed_tests ? (
                            `${suite.last_run_failed_tests} failed${suite.last_run_passed_tests ? ` · ${suite.last_run_passed_tests} passed` : ''}`
                          ) : suite.last_run_passed_tests ? (
                            `${suite.last_run_passed_tests} passed`
                          ) : suite.last_run_status === 'running' ? 'Running...' :
                            suite.last_run_status === 'queued' ? 'Queued' :
                            suite.last_run_status || 'Unknown'}
                        </span>
                      </div>
                    ) : (
                      <span className="text-xs text-gray-400">Never run</span>
                    )} */}
                  </TableCell>
                  <TableCell className="text-sm whitespace-nowrap">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                                <MoreHorizontal className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem onClick={() => handleRunSuite(suite.id)}>
                                <Play className="mr-2 h-4 w-4" />
                                Run
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => handleEditSuite(suite)}>
                                <Edit className="mr-2 h-4 w-4" />
                                Edit
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() => handleDeleteSuite(suite.id)}
                                className="text-red-600 focus:text-red-600"
                              >
                                <Trash2 className="mr-2 h-4 w-4" />
                                Delete
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        {!isLoading && !error && suites.length > 0 && (
          <div className="flex items-center justify-between mt-4">
              <div className="text-sm text-gray-700">
                Showing <span className="font-medium">{suites.length}</span> suites
              </div>
              <div className="flex justify-end">
                <Button
                  variant="outline"
                  size="sm"
                  className="mr-2"
                  disabled={page === 0}
                  onClick={handlePreviousPage}
                >
                  Previous
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={(page + 1) * pageSize >= suites.length}
                  onClick={handleNextPage}
                >
                  Next
                </Button>
              </div>
          </div>
        )}
      </div>

      <SuiteModal
        key={currentSuite?.id}
        isOpen={isSuiteModalOpen}
        onClose={() => setIsSuiteModalOpen(false)}
        onSuccess={() => {
          setIsSuiteModalOpen(false);
          refetch();
        }}
        existingSuite={currentSuite}
      />

      {showDeleteModal && (
        <ConfirmationModal
          entityType="Suite"
          entityName={suites.find(s => s.id === suiteToDelete)?.name || ""}
          onClose={() => {
            setShowDeleteModal(false);
            setSuiteToDelete(null);
          }}
          onSubmit={confirmDeleteSuite}
          actionButtonText="Delete"
          variant="destructive"
        />
      )}

      {isDeleteMultipleModalOpen && (
        <ConfirmationModal
          entityType="Suites"
          entityName={`${selectedSuites.length} selected suites`}
          onClose={() => setIsDeleteMultipleModalOpen(false)}
          onSubmit={handleDeleteSelectedSuites}
          actionButtonText="Delete"
          variant="destructive"
        />
      )}
    </DashboardLayout>
  );
}

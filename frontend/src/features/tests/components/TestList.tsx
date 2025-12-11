'use client';

import { TestListItem, ExecutionMode } from '@/generated';
import { TestConfigStatusBadge, getTestConfigStatus } from './TestConfigStatus';

import Link from 'next/link';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from '@shared/ui/dropdown-menu';
import { Button } from '@shared/ui/button';
import { Play, Trash2, MoreHorizontal, FileEdit, ExternalLink, Copy, FileText } from 'lucide-react';
import { Table, TableBody, TableHead, TableHeader, TableRow, TableCell } from '@shared/ui/table';
import { toast } from 'sonner';
import { useRunTest, useDuplicateTest, useTests } from '../hooks';
import { EmptyState } from '@shared/ui/empty-state';

export interface TestListProps {
  tests: TestListItem[];
  onDelete?: (test: TestListItem) => void;
  onEditDetails?: (test: TestListItem) => void;
  onTestClick?: (test: TestListItem) => void;
  onCreateTest?: () => void;
  isLoading?: boolean;
}

export function TestList({
  tests,
  onDelete = () => { },
  onEditDetails = () => { },
  onTestClick,
  onCreateTest,
  isLoading = false,
}: TestListProps) {
  const { refetch: refetchTests } = useTests({ suite_id: tests[0]?.suite?.id });
  const runTestMutation = useRunTest();
  const duplicateMutation = useDuplicateTest();

  // Don't show empty state while loading
  if (!isLoading && tests.length === 0) {
    return (
      <EmptyState
        icon={FileText}
        title="No tests in this suite"
        description="Create your first test to start building your test suite"
        action={onCreateTest ? {
          label: 'Create Test',
          onClick: onCreateTest,
        } : undefined}
        variant="subtle"
        size="md"
      />
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow isHeader>
          <TableHead className="pr-6">
            Name
          </TableHead>
          <TableHead>
            Status
          </TableHead>
          <TableHead>
            Actions
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {tests.map(test => (
          <TableRow key={test.id}>
            <TableCell className="px-6 whitespace-nowrap">
              {onTestClick ? (
                <button
                  onClick={() => onTestClick(test)}
                  className="group flex flex-col text-left w-full"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-gray-900 group-hover:underline">
                      {test.name}
                    </span>
                    {(test as any).is_dev_branch_test && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-indigo-50 text-indigo-700">
                        Dev: {(test as any).dev_branch_name || 'branch'}
                      </span>
                    )}
                    {test.is_auth_module && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-700">
                        Auth Module
                      </span>
                    )}
                    {test.is_step_module && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-blue-100 text-blue-800">
                        Step Module
                      </span>
                    )}
                    {test.is_setup_module && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-amber-50 text-amber-700">
                        Setup Module
                      </span>
                    )}
                    {test.is_teardown_module && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-orange-100 text-orange-800">
                        Teardown Module
                      </span>
                    )}
                    {test.execution_mode === ExecutionMode.NaturalLanguage && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-indigo-100 text-indigo-800">
                        NL
                      </span>
                    )}
                  </div>
                  {test.description && (
                    <div className="mt-1 text-xs text-gray-500">{test.description}</div>
                  )}
                </button>
              ) : (
                <Link href={`/tests/${test.slug}`} className="group flex flex-col">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-medium text-gray-900 group-hover:underline">
                      {test.name}
                    </span>
                    {(test as any).is_dev_branch_test && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-indigo-50 text-indigo-700">
                        Dev: {(test as any).dev_branch_name || 'branch'}
                      </span>
                    )}
                    {test.is_auth_module && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-700">
                        Auth Module
                      </span>
                    )}
                    {test.is_step_module && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-blue-100 text-blue-800">
                        Step Module
                      </span>
                    )}
                    {test.is_setup_module && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-amber-50 text-amber-700">
                        Setup Module
                      </span>
                    )}
                    {test.is_teardown_module && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-orange-100 text-orange-800">
                        Teardown Module
                      </span>
                    )}
                    {test.execution_mode === ExecutionMode.NaturalLanguage && (
                      <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-indigo-100 text-indigo-800">
                        NL
                      </span>
                    )}
                  </div>
                  {test.description && (
                    <div className="mt-1 text-xs text-gray-500">{test.description}</div>
                  )}
                </Link>
              )}
            </TableCell>
            <TableCell className="text-sm whitespace-nowrap">
              <TestConfigStatusBadge
                firstSavedAt={test.first_saved_at ? test.first_saved_at.toISOString() : null}
                hasDraft={test.has_draft || false}
                updatedAt={test.updated_at ? test.updated_at.toISOString() : null}
                executionMode={test.execution_mode}
                hasBusinessLogicDescription={!!test.business_logic_description}
              />
            </TableCell>
            <TableCell className="text-sm whitespace-nowrap">
              {test.execution_mode !== ExecutionMode.NaturalLanguage && (
                <Link href={`/studio/${test.slug}`} className="mr-2">
                  <Button variant="outline" size="sm" className="mr-2">
                    Studio
                    <ExternalLink className="h-2 w-2" />
                  </Button>
                </Link>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem
                    onClick={() => {
                      runTestMutation.mutate({  testId: parseInt(test.id),  payload: { trigger: 'manual' , expand_scenarios: true} });
                      toast.success('Test run queued successfully');
                    }}
                    disabled={getTestConfigStatus(
                      test.first_saved_at ? test.first_saved_at.toISOString() : null,
                      test.has_draft || false,
                      test.updated_at ? test.updated_at.toISOString() : null,
                      test.execution_mode,
                      !!test.business_logic_description
                    ) === 'incomplete'}
                  >
                    <Play className="mr-2 h-4 w-4" />
                    Run
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => onEditDetails(test)}>
                    <FileEdit className="mr-2 h-4 w-4" />
                    Edit Details
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={async () => {

                      await duplicateMutation.mutateAsync(Number(test.id));
                      // Navigate to the studio to edit the duplicated test
                      await refetchTests();

                    }}
                  >
                    <Copy className="mr-2 h-4 w-4" />
                    Duplicate
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => onDelete(test)}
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
  );
}

'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus, MoreHorizontal, Trash2, Edit2, Upload } from 'lucide-react';
import { DashboardLayout } from '@/shared/ui/dashboard-layout';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { EmptyState } from '@/shared/ui/empty-state';
import { Table, TableBody, TableHead, TableHeader, TableRow, TableCell } from '@/shared/ui/table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import {
  useScenarioTables,
  useCreateScenarioTable,
  useDeleteScenarioTable
} from '../hooks';
import { CreateScenarioTableModal } from './CreateScenarioTableModal';
import { ConfirmationModal } from '@/shared/ui/confirmation-modal';
import { toast } from 'sonner';
import { Title } from '@/shared/ui/Title';

export function ScenarioTablesPage() {
  const router = useRouter();
  const { data: scenarioTables, isLoading: loading, error } = useScenarioTables();
  const createMutation = useCreateScenarioTable();
  const deleteMutation = useDeleteScenarioTable();
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [deleteTableId, setDeleteTableId] = useState<number | null>(null);

  const handleCreateTable = async (data: { name: string; description?: string }) => {
    const payload = {
      name: data.name,
      description: data.description || "",
      columns: [],
      scenarios: [],
    };

    const newTable = await createMutation.mutateAsync(payload);

    if (newTable) {
      router.push(`/scenario-tables/${newTable.id}`);
    }
  };

  const handleDeleteTable = async () => {
    if (deleteTableId) {
      await deleteMutation.mutateAsync(deleteTableId);
      setDeleteTableId(null);
    }
  };

  const handleImportCSV = () => {
    if (!scenarioTables || scenarioTables.length === 0) {
      toast.error('Please create a scenario table first before importing CSV data');
      return;
    }

    // For now, just show a toast to select a table
    toast.info('Please select a scenario table from the list to import CSV data into');
  };

  return (
    <DashboardLayout
      breadcrumbs={[
        { label: 'Scenarios' }
      ]}
    >
      {loading ? (
        <div className="flex items-center justify-center h-64">
          <div className="text-gray-500">Loading scenario tables...</div>
        </div>
      ) : error ? (
        <div className="flex items-center justify-center h-64">
          <div className="text-red-500">Error loading scenario tables: {error instanceof Error ? error.message : 'Unknown error'}</div>
        </div>
      ) : !scenarioTables || scenarioTables.length === 0 ? (
        <div className="mt-6 flex flex-col gap-y-6">
          <Title removeMargin title="Scenario Tables" />

          <EmptyState
            title="No scenario tables yet"
            description="Create your first scenario table to start building reusable test data sets"
            action={{
              label: 'Create Scenario Table',
              onClick: () => setShowCreateModal(true),
            }}
          />
        </div>
      ) : (
        <div className="mt-6 gap-y-6">
          {/* Header Section */}
          <div className="flex items-center justify-between">
            <Title removeMargin title="Scenario Tables" />
            <div className="flex items-center gap-3">
              <Button
                variant="outline"
                onClick={handleImportCSV}
                className="flex items-center gap-2"
              >
                <Upload className="h-4 w-4" />
                Import via CSV
              </Button>
              <Button
                onClick={() => setShowCreateModal(true)}
                className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white"
              >
                <Plus className="h-4 w-4" />
                New Scenario
              </Button>
            </div>
          </div>

          {/* Table */}
          <Card>
            <CardContent className="p-0">
              <Table>
                <TableHeader>
                  <TableRow isHeader>
                    <TableHead>
                      Test Scenario Name
                    </TableHead>
                    <TableHead>
                      Description
                    </TableHead>
                    <TableHead className="text-center">
                      Total Scenarios
                    </TableHead>
                    <TableHead className="text-center">
                      Linked Tests
                    </TableHead>
                    <TableHead className="text-right">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {scenarioTables.map((table, index) => (
                    <TableRow
                      key={table.id}
                      className="cursor-pointer"
                      onClick={() => router.push(`/scenario-tables/${table.id}`)}
                    >
                      <TableCell className="whitespace-nowrap">
                        <div className="flex items-center">
                          <span className="text-sm text-gray-400 mr-4">{index + 1}</span>
                          <span className="text-sm font-medium text-gray-900">{table.name}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <span className="text-sm text-gray-500">
                          {table.description || '-'}
                        </span>
                      </TableCell>
                      <TableCell className="text-center">
                        <span className="text-sm text-gray-900">{table.scenario_count || 0}</span>
                      </TableCell>
                      <TableCell className="text-center">
                        <span className="text-sm text-gray-900">{table.linked_test_count || 0}</span>
                      </TableCell>
                      <TableCell className="text-right text-sm font-medium" onClick={(e) => e.stopPropagation()}>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => router.push(`/scenario-tables/${table.id}`)}>
                              <Edit2 className="h-4 w-4 mr-2" />
                              Edit
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => setDeleteTableId(table.id)}
                              className="text-red-600 focus:text-red-600"
                            >
                              <Trash2 className="h-4 w-4 mr-2" />
                              Delete
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}

      <CreateScenarioTableModal
        open={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        onCreate={handleCreateTable}
      />

      {deleteTableId !== null && (
        <ConfirmationModal
          entityType="Scenario Table"
          entityName={scenarioTables?.find(t => t.id === deleteTableId)?.name || 'this table'}
          onClose={() => setDeleteTableId(null)}
          onSubmit={handleDeleteTable}
          variant="destructive"
        />
      )}
    </DashboardLayout>
  );
}

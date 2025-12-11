"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Table2, Trash2, Edit2 } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/shared/ui/card";
import { Badge } from "@/shared/ui/badge";
import {
  useScenarioTables,
  useCreateScenarioTable,
  useDeleteScenarioTable
} from "../hooks";
import { CreateScenarioTableModal } from "./CreateScenarioTableModal";
import { ConfirmationModal } from "@/shared/ui/confirmation-modal";
import { formatDistanceToNow } from "date-fns";

export function ScenarioTablesList() {
  const router = useRouter();
  const { data: scenarioTables, isLoading: loading, error } = useScenarioTables();
  const createMutation = useCreateScenarioTable();
  const deleteMutation = useDeleteScenarioTable();
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [deleteTableId, setDeleteTableId] = useState<number | null>(null);

  const handleCreateTable = async (data: { name: string; description?: string }) => {

    // Add default columns based on the image
    const defaultColumns = [
      { name: 'CONDITION', type: 'string', description: 'Test condition', required: false },
    ];

    // Add a default scenario
    const defaultScenario = {
      id: `scenario-${Date.now()}`,
      name: 'Scenario 1',
      enabled: true,
      data: {
        CONDITION: 'Default',
      },
    };

    const payload = {
      name: data.name,
      description: data.description || "",
      columns: defaultColumns,
      scenarios: [defaultScenario],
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

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-gray-500">Loading scenario tables...</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-red-500">Error loading scenario tables: {error instanceof Error ? error.message : 'Unknown error'}</div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Scenario Tables</h1>
          <p className="mt-1 text-sm text-gray-500">
            Create reusable data sets for data-driven testing across multiple tests
          </p>
        </div>
        <Button onClick={() => setShowCreateModal(true)}>
          <Plus className="h-4 w-4 mr-2" />
          New Scenario Table
        </Button>
      </div>

      {!scenarioTables || scenarioTables.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center py-12">
            <Table2 className="h-12 w-12 text-gray-400 mb-4" />
            <h3 className="text-lg font-medium text-gray-900 mb-2">No scenario tables yet</h3>
            <p className="text-sm text-gray-500 mb-4 text-center max-w-sm">
              Create your first scenario table to start building reusable test data sets
            </p>
            <Button onClick={() => setShowCreateModal(true)}>
              <Plus className="h-4 w-4 mr-2" />
              Create Scenario Table
            </Button>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {scenarioTables.map((table) => (
            <div
              key={table.id}
              onClick={() => router.push(`/scenario-tables/${table.id}`)}
              className="cursor-pointer"
            >
              <Card className="hover:shadow-md transition-shadow">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <CardTitle className="text-lg flex items-center gap-2">
                      <Table2 className="h-5 w-5 text-gray-500" />
                      {table.name}
                    </CardTitle>
                    {table.description && (
                      <CardDescription className="mt-1 line-clamp-2">
                        {table.description}
                      </CardDescription>
                    )}
                  </div>
                  <div className="flex items-center gap-1 ml-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        router.push(`/scenario-tables/${table.id}`);
                      }}
                    >
                      <Edit2 className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDeleteTableId(table.id);
                      }}
                    >
                      <Trash2 className="h-4 w-4 text-red-500" />
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <div className="flex items-center justify-between text-sm">
                  <div className="flex items-center gap-4">
                    <div className="flex items-center gap-1">
                      <span className="text-gray-500">Scenarios:</span>
                      <Badge variant="outline">{table.scenario_count || 0}</Badge>
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="text-gray-500">Tests:</span>
                      <Badge variant="outline">{table.linked_test_count || 0}</Badge>
                    </div>
                  </div>
                  <span className="text-xs text-gray-400">
                    {formatDistanceToNow(new Date(table.created_at), { addSuffix: true })}
                  </span>
                </div>
              </CardContent>
              </Card>
            </div>
          ))}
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
    </div>
  );
}

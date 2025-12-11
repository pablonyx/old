'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardHeader } from '@/shared/ui/card';
import { ArrowLeft, Plus, Save } from 'lucide-react';
import { useTest } from '@/features/tests/hooks';
import { useScenarioTable, useUpdateScenarioTable } from '../hooks';
import { ScenarioTableEditor } from './ScenarioTableEditor';
import { ScenarioRow, ScenarioColumn } from '../types';
import { toast } from 'sonner';

interface ScenarioTablePageProps {
  testSlug: string;
}

export function ScenarioTablePage({ testSlug }: ScenarioTablePageProps) {
  const router = useRouter();
  const { data: testData, isLoading: testLoading } = useTest(testSlug);
  const testId = testData?.test?.id ? Number(testData.test.id) : 0;
  const { data: scenarioTable, isLoading: tableLoading } = useScenarioTable(testId);
  const updateMutation = useUpdateScenarioTable();

  const [columns, setColumns] = useState<ScenarioColumn[]>([]);
  const [rows, setRows] = useState<ScenarioRow[]>([]);
  const [enabled, setEnabled] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);

  // Initialize state when data loads
  useEffect(() => {
    if (scenarioTable) {
      setColumns((scenarioTable.columns || []) as ScenarioColumn[]);
      setRows((scenarioTable.scenarios || []) as ScenarioRow[]);
      setEnabled(true); // Default to enabled since the field doesn't exist in the API
    }
  }, [scenarioTable]);

  const handleSave = async () => {
    if (!testData?.test) return;

    try {
      await updateMutation.mutateAsync({
        scenarioTableId: testId,
        body: {
          columns,
          scenarios: rows,
        }
      });
      toast.success('Scenario table saved successfully');
      setHasChanges(false);
    } catch {
      toast.error('Failed to save scenario table');
    }
  };

  const handleAddColumn = () => {
    const newColumn: ScenarioColumn = {
      name: `Column_${columns.length + 1}`,
      type: 'string',
      description: '',
      required: false,
    };
    setColumns([...columns, newColumn]);
    setHasChanges(true);
  };

  const handleAddRow = () => {
    const newRow: ScenarioRow = {
      id: `row_${Date.now()}`,
      enabled: true,
      name: `Scenario ${rows.length + 1}`,
      data: columns.reduce((acc, col) => ({ ...acc, [col.name]: '' }), {}),
    };
    setRows([...rows, newRow]);
    setHasChanges(true);
  };

  if (testLoading || tableLoading) {
    return (
      <div className="flex h-64 items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-gray-900"></div>
      </div>
    );
  }

  if (!testData?.test) {
    return <div>Test not found</div>;
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="mb-6 flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => router.push(`/tests/${testSlug}`)}
          >
            <ArrowLeft className="mr-2 h-4 w-4" />
            Back to Test
          </Button>
          <h1 className="text-2xl font-semibold text-gray-900">
            Scenario Table - {testData.test.name}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setEnabled(!enabled)}
          >
            {enabled ? 'Disable' : 'Enable'} Scenarios
          </Button>
          <Button
            variant="primary"
            size="sm"
            onClick={handleSave}
            disabled={!hasChanges || updateMutation.isPending}
          >
            <Save className="mr-2 h-4 w-4" />
            Save Changes
          </Button>
        </div>
      </div>

      {/* Main Content */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-medium">
              {enabled ? 'Scenario Table Configuration' : 'Scenarios Disabled'}
            </h2>
            {enabled && (
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={handleAddColumn}>
                  <Plus className="mr-2 h-4 w-4" />
                  Add Column
                </Button>
                <Button variant="outline" size="sm" onClick={handleAddRow}>
                  <Plus className="mr-2 h-4 w-4" />
                  Add Scenario
                </Button>
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {enabled ? (
            <ScenarioTableEditor
              columns={columns}
              scenarios={rows}
              onChange={(newColumns, newScenarios) => {
                setColumns(newColumns);
                setRows(newScenarios);
                setHasChanges(true);
              }}
            />
          ) : (
            <div className="py-12 text-center text-gray-500">
              <p className="mb-4">Scenario tables are currently disabled for this test.</p>
              <Button variant="primary" onClick={() => setEnabled(true)}>
                Enable Scenario Tables
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

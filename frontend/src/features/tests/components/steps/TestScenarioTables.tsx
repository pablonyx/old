"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Link2, Unlink, Table2, Play } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/shared/ui/card";
import { Badge } from "@/shared/ui/badge";
import { Switch } from "@/shared/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/shared/ui/dialog";
import {
  useScenarioTables,
  useTestScenarioLinks,
  useLinkScenarioTable,
  useUnlinkScenarioTable
} from "@/features/scenario-tables/hooks";
import { useSession } from "@/features/default/hooks";
import { toast } from "sonner";

interface TestScenarioTablesProps {
  testId: number;
}

export function TestScenarioTables({ testId }: TestScenarioTablesProps) {
  const router = useRouter();
  const { data: session } = useSession();
  const { data: scenarioTables } = useScenarioTables();
  const { data: links, isLoading: loading } = useTestScenarioLinks(testId);
  const linkMutation = useLinkScenarioTable();
  const unlinkMutation = useUnlinkScenarioTable();
  // const { mutateAsync: runTest } = useRunTest(); // TODO: Remove if not needed

  const [showLinkDialog, setShowLinkDialog] = useState(false);
  const [selectedTableId, setSelectedTableId] = useState<number | null>(null);
  const [runningScenarios, setRunningScenarios] = useState<Set<number>>(new Set());

  // Get unlinked scenario tables
  const linkedTableIds = links?.map(link => link.scenario_table.id) || [];
  const unlinkedTables = scenarioTables?.filter(table => !linkedTableIds.includes(table.id)) || [];

  const handleLinkTable = async () => {
    if (selectedTableId) {
      await linkMutation.mutateAsync({
        testId,
        body: {
          scenario_table_id: selectedTableId,
          enabled: true,
        }
      });
      setShowLinkDialog(false);
      setSelectedTableId(null);
    }
  };

  const handleToggleLink = async (scenarioTableId: number, enabled: boolean) => {
    await linkMutation.mutateAsync({
      testId,
      body: {
        scenario_table_id: scenarioTableId,
        enabled,
      }
    });
  };

  const handleUnlinkTable = async (scenarioTableId: number) => {
    await unlinkMutation.mutateAsync({ testId, scenarioTableId });
  };

  const handleRunWithScenarios = async (scenarioTableId: number) => {
    setRunningScenarios(prev => new Set(prev).add(scenarioTableId));

    try {
      // Use the organizational scenarios endpoint
      const response = await fetch(`/api/v1/tests/${testId}/runs/organizational-scenarios`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Organization-Id': session?.organizationId?.toString() || '',
        },
        body: JSON.stringify({
          trigger: 'manual',
          scenario_table_id: scenarioTableId,
        }),
      });

      if (!response.ok) {
        throw new Error('Failed to start scenario runs');
      }

      const runs = await response.json();

      toast.success('Scenario runs started', {
        description: `Started ${runs.length} test runs with different scenarios`,
      });

      // Optionally navigate to run results
      if (runs.length > 0) {
        router.push(`/results?test_id=${testId}`);
      }
    } catch (error) {
      toast.error('Failed to run scenarios', {
        description: error instanceof Error ? error.message : 'Unknown error',
      });
    } finally {
      setRunningScenarios(prev => {
        const next = new Set(prev);
        next.delete(scenarioTableId);
        return next;
      });
    }
  };

  if (loading) {
    return (
      <Card>
        <CardContent className="flex items-center justify-center py-12">
          <div className="text-gray-500">Loading scenario tables...</div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>Linked Scenario Tables</CardTitle>
              <CardDescription>
                Manage scenario tables linked to this test for data-driven testing
              </CardDescription>
            </div>
            <Button onClick={() => setShowLinkDialog(true)} size="sm">
              <Plus className="h-4 w-4 mr-2" />
              Link Scenario Table
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {!links || links.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <Table2 className="h-12 w-12 text-gray-400 mb-4" />
              <h3 className="text-lg font-medium text-gray-900 mb-2">No scenario tables linked</h3>
              <p className="text-sm text-gray-500 mb-4 max-w-sm">
                Link scenario tables to run this test with multiple data sets
              </p>
              <Button onClick={() => setShowLinkDialog(true)}>
                <Link2 className="h-4 w-4 mr-2" />
                Link Your First Table
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {links.map((link) => (
                <div
                  key={link.id}
                  className="flex items-center justify-between p-4 border rounded-lg hover:bg-gray-50"
                >
                  <div className="flex items-center gap-4">
                    <Switch
                      checked={link.enabled}
                      onCheckedChange={(checked) => handleToggleLink(link.scenario_table.id, checked)}
                    />
                    <div>
                      <div className="flex items-center gap-2">
                        <h4
                          className="font-medium text-gray-900 cursor-pointer hover:text-blue-600"
                          onClick={() => router.push(`/scenario-tables/${link.scenario_table.id}`)}
                        >
                          {link.scenario_table.name}
                        </h4>
                        <Badge variant="outline">
                          {link.scenario_table.scenario_count} scenarios
                        </Badge>
                      </div>
                      {link.scenario_table.description && (
                        <p className="text-sm text-gray-500 mt-1">
                          {link.scenario_table.description}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleRunWithScenarios(link.scenario_table.id)}
                      disabled={!link.enabled || runningScenarios.has(link.scenario_table.id)}
                    >
                      {runningScenarios.has(link.scenario_table.id) ? (
                        <>Running...</>
                      ) : (
                        <>
                          <Play className="h-4 w-4 mr-2" />
                          Run Scenarios
                        </>
                      )}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleUnlinkTable(link.scenario_table.id)}
                    >
                      <Unlink className="h-4 w-4 text-red-500" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={showLinkDialog} onOpenChange={setShowLinkDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Link Scenario Table</DialogTitle>
            <DialogDescription>
              Select a scenario table to link to this test
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2 max-h-[300px] overflow-y-auto">
            {unlinkedTables.length === 0 ? (
              <div className="text-center py-8 text-gray-500">
                <p>No unlinked scenario tables available</p>
                <Button
                  variant="link"
                  onClick={() => router.push('/scenario-tables')}
                  className="mt-2"
                >
                  Create a new scenario table
                </Button>
              </div>
            ) : (
              unlinkedTables.map((table) => (
                <div
                  key={table.id}
                  className={`p-3 border rounded-lg cursor-pointer transition-colors ${
                    selectedTableId === table.id
                      ? 'border-blue-500 bg-blue-50'
                      : 'border-gray-200 hover:bg-gray-50'
                  }`}
                  onClick={() => setSelectedTableId(table.id)}
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="font-medium">{table.name}</h4>
                      {table.description && (
                        <p className="text-sm text-gray-500">{table.description}</p>
                      )}
                    </div>
                    <Badge variant="outline">
                      {table.scenario_count} scenarios
                    </Badge>
                  </div>
                </div>
              ))
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowLinkDialog(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleLinkTable}
              disabled={!selectedTableId}
            >
              Link Table
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

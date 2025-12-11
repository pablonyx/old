import React from 'react';
import { ChevronDown, X, CheckCircle2, Table2, Loader2 } from 'lucide-react';
import { Button } from '@/shared/ui';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui';
import { useTest, useTestScenarioLinks } from '@/features/tests/hooks';
import { useQueries } from '@tanstack/react-query';
import { makeClient } from '@/shared/api/client';
import { ScenarioTablesApi } from '@/generated';
import type { ScenarioRow } from '@/generated';

interface ScenarioSelectorProps {
  testSlug: string;
  selectedScenario: ScenarioRow | null;
  onScenarioSelect: (scenario: ScenarioRow | null) => void;
}

export function ScenarioSelector({ testSlug, selectedScenario, onScenarioSelect }: ScenarioSelectorProps) {
  const { data: test } = useTest(testSlug);
  const { data: links, isLoading: linksLoading } = useTestScenarioLinks(test?.test?.id || 0);
  const scenarioTablesApi = makeClient(ScenarioTablesApi);

  // Fetch scenario details for each enabled linked table
  const enabledLinks = links?.filter((link: any) => link.enabled) || [];
  const tableQueries = useQueries({
    queries: enabledLinks.map((link: any) => ({
      queryKey: ['scenarioTable', link.scenario_table.id],
      queryFn: () => scenarioTablesApi.getScenarioTableApiV1ScenarioTablesScenarioTableIdGet({
        scenarioTableId: link.scenario_table.id
      }),
      enabled: !!link.scenario_table.id,
    })),
  });

  // Check if any queries are still loading
  const isLoadingTables = tableQueries.some(query => query.isLoading);

  // Show nothing while loading or if no tables are linked
  if (linksLoading || isLoadingTables || !links || links.length === 0) {
    return null;
  }

  // Show nothing if no enabled links
  if (enabledLinks.length === 0) {
    return null;
  }

  // Build available scenarios from fetched table data
  const availableScenarios: Array<{ scenario: ScenarioRow; tableName: string }> = [];

  tableQueries.forEach((query, index) => {
    if (query.data?.scenarios) {
      const link = enabledLinks[index];
      query.data.scenarios.forEach((scenario: ScenarioRow) => {
        if (scenario.enabled !== false) {
          availableScenarios.push({
            scenario,
            tableName: link.scenario_table.name
          });
        }
      });
    }
  });

  // If still loading scenarios, show a loading state
  if (isLoadingTables) {
    return (
      <Button variant="outline" size="sm" disabled className="gap-2 min-w-[180px]">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        <span className="text-xs">Loading scenarios...</span>
      </Button>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="gap-2 min-w-[180px] justify-between"
        >
          <div className="flex items-center gap-2">
            <Table2 className="h-3.5 w-3.5" />
            <span className="text-xs">
              {selectedScenario
                ? selectedScenario.name
                : 'No Scenario'
              }
            </span>
          </div>
          <ChevronDown className="h-3.5 w-3.5 opacity-50" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-[380px] max-h-[500px] overflow-y-auto p-1">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground px-3 py-2">
          Select a scenario for test execution
        </DropdownMenuLabel>
        <DropdownMenuSeparator className="my-1" />

        {/* No scenario option */}
        <DropdownMenuItem
          onClick={() => onScenarioSelect(null)}
          className="px-3 py-2.5 cursor-pointer rounded-md hover:bg-gray-100 focus:bg-gray-100"
        >
          <div className="flex items-center justify-between w-full">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-md bg-gray-100 flex items-center justify-center">
                <X className="h-4 w-4 text-gray-500" />
              </div>
              <span className="text-sm font-medium">No Scenario</span>
            </div>
            {!selectedScenario && (
              <CheckCircle2 className="h-4 w-4 text-primary" />
            )}
          </div>
        </DropdownMenuItem>

        {/* Show message if no scenarios available */}
        {availableScenarios.length === 0 && (
          <div className="px-3 py-8 text-center">
            <Table2 className="h-8 w-8 text-gray-300 mx-auto mb-2" />
            <p className="text-sm text-gray-500">No scenarios available</p>
            <p className="text-xs text-gray-400 mt-1">Add scenarios to your linked tables</p>
          </div>
        )}

        {/* Group scenarios by table */}
        {Array.from(new Set(availableScenarios.map((s: any) => s.tableName))).map((tableName: string) => {
          const tableScenarios = availableScenarios.filter((s: any) => s.tableName === tableName);

          return (
            <React.Fragment key={tableName}>
              <DropdownMenuSeparator className="my-1" />
              <DropdownMenuLabel className="text-xs font-semibold px-3 py-2 text-gray-700 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Table2 className="h-3.5 w-3.5" />
                  {tableName}
                </div>
                <span className="text-xs font-normal text-gray-400">
                  {tableScenarios.length} scenario{tableScenarios.length !== 1 ? 's' : ''}
                </span>
              </DropdownMenuLabel>

              {tableScenarios.map(({ scenario }: any) => (
                <DropdownMenuItem
                  key={scenario.id}
                  onClick={() => onScenarioSelect(scenario)}
                  className="px-3 py-3 cursor-pointer rounded-md hover:bg-gray-100 focus:bg-gray-100 mb-1"
                >
                  <div className="flex flex-col gap-1 w-full">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium text-gray-900">{scenario.name}</span>
                      {selectedScenario?.id === scenario.id && (
                        <CheckCircle2 className="h-4 w-4 text-primary flex-shrink-0" />
                      )}
                    </div>

                    {/* Show preview of scenario data as mini table */}
                    {scenario.data && Object.keys(scenario.data).length > 0 && (
                      <div className="mt-2 rounded border border-gray-100 bg-gray-50/50 p-2">
                        <table className="w-full text-xs">
                          <tbody>
                            {Object.entries(scenario.data).slice(0, 2).map(([key, value]) => (
                              <tr key={key} className="border-b border-gray-100 last:border-0">
                                <td className="py-1 pr-2 text-gray-500 font-medium">{key}</td>
                                <td className="py-1 text-gray-700 truncate max-w-[150px]" title={String(value)}>
                                  {String(value)}
                                </td>
                              </tr>
                            ))}
                            {Object.keys(scenario.data).length > 2 && (
                              <tr>
                                <td colSpan={2} className="py-1 text-gray-400 text-center">
                                  +{Object.keys(scenario.data).length - 2} more fields
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </DropdownMenuItem>
              ))}
            </React.Fragment>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

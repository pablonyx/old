import { useTestScenarioLinks } from '@/features/scenario-tables/hooks';
import { useMemo } from 'react';

export function useTestScenarioTables(testId: number | undefined) {
  const { data: links, isLoading } = useTestScenarioLinks(testId || 0);

  // Extract unique column names from all linked scenario tables
  const scenarioVariables = useMemo(() => {
    if (!links || links.length === 0) return [];

    const variableMap = new Map<string, { type: string; description?: string; tables: string[] }>();

    links.forEach(link => {
      if (link.enabled && link.scenario_table.columns) {
        link.scenario_table.columns.forEach(column => {
          const existing = variableMap.get(column.name);
          if (existing) {
            // Variable exists in multiple tables
            existing.tables.push(link.scenario_table.name);
          } else {
            variableMap.set(column.name, {
              type: column.type || 'string',
              description: column.description || "",
              tables: [link.scenario_table.name]
            });
          }
        });
      }
    });

    // Convert to array format for easier use
    return Array.from(variableMap.entries()).map(([name, info]) => ({
      name,
      type: info.type,
      description: info.description,
      source: 'scenario' as const,
      tables: info.tables,
      isConflict: info.tables.length > 1
    }));
  }, [links]);

  return {
    links,
    scenarioVariables,
    isLoading,
    hasScenarioTables: links && links.length > 0
  };
}

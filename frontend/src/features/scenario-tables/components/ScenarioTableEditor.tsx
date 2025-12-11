'use client';

import { useState } from 'react';
import { Plus, X, MoreHorizontal, Trash2, Sparkles, Table } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Switch } from '@/shared/ui/switch';
import { cn } from '@/shared/utils';
import { EmptyState } from '@/shared/ui/empty-state';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import type { ScenarioColumn, ScenarioRow } from '../types';
import type { GenerationProgress } from '@/generated';

// Custom styled switch component
const StatusSwitch = ({ checked, onCheckedChange }: { checked: boolean; onCheckedChange: (checked: boolean) => void }) => (
  <Switch
    checked={checked}
    onCheckedChange={onCheckedChange}
    className="h-5 w-10 data-[state=checked]:bg-blue-600 data-[state=unchecked]:bg-gray-300 shadow-sm"
  />
);

interface ScenarioTableEditorProps {
  columns: ScenarioColumn[];
  scenarios: ScenarioRow[];
  onChange: (columns: ScenarioColumn[], scenarios: ScenarioRow[]) => void;
  generatedRows?: Set<number>;
  isGenerating?: boolean;
  generationProgress?: GenerationProgress | null;
}

export function ScenarioTableEditor({ columns, scenarios, onChange, generatedRows = new Set(), isGenerating = false, generationProgress }: ScenarioTableEditorProps) {
  const [editingColumn, setEditingColumn] = useState<number | null>(null);
  const [editingCell, setEditingCell] = useState<{ row: number; col: number } | null>(null);
  const [tempValue, setTempValue] = useState('');
  const [editingScenarioName, setEditingScenarioName] = useState<number | null>(null);

  const handleAddColumn = () => {
    const newColumn: ScenarioColumn = {
      name: `Column ${columns.length + 1}`,
      type: 'string',
      description: '',
      required: false,
    };

    const newColumns = [...columns, newColumn];
    onChange(newColumns, scenarios);

    // Immediately start editing the new column name
    setTimeout(() => {
      setEditingColumn(columns.length);
    }, 0);
  };

  const handleDeleteColumn = (index: number) => {
    const columnToDelete = columns[index];
    const newColumns = columns.filter((_, i) => i !== index);

    // Remove this column's data from all scenarios
    const newScenarios = scenarios.map(scenario => {
      const newData = { ...scenario.data };
      delete newData[columnToDelete.name];
      return { ...scenario, data: newData };
    });

    onChange(newColumns, newScenarios);
  };

  const handleColumnNameChange = (index: number, newName: string) => {
    const oldName = columns[index].name;
    const newColumns = [...columns];
    newColumns[index] = { ...columns[index], name: newName };

    // Update column name in all scenario data
    const newScenarios = scenarios.map(scenario => {
      const newData = { ...scenario.data };
      if (oldName in newData) {
        newData[newName] = newData[oldName];
        delete newData[oldName];
      }
      return { ...scenario, data: newData };
    });

    onChange(newColumns, newScenarios);
  };

  const handleAddScenario = () => {
    const newScenario: ScenarioRow = {
      id: `scenario-${Date.now()}`,
      name: `Scenario ${scenarios.length + 1}`,
      data: {},
      enabled: true,
    };

    // Initialize all column values
    columns.forEach(col => {
      newScenario.data[col.name] = '';
    });

    onChange(columns, [...scenarios, newScenario]);
  };

  const handleDeleteScenario = (index: number) => {
    const newScenarios = scenarios.filter((_, i) => i !== index);
    onChange(columns, newScenarios);
  };

  const handleCellEdit = (rowIndex: number, columnName: string, value: string) => {
    const newScenarios = [...scenarios];
    newScenarios[rowIndex].data[columnName] = value;
    onChange(columns, newScenarios);
  };

  const handleScenarioNameEdit = (rowIndex: number, name: string) => {
    const newScenarios = [...scenarios];
    newScenarios[rowIndex].name = name;
    onChange(columns, newScenarios);
  };

  const handleScenarioToggle = (rowIndex: number) => {
    const newScenarios = [...scenarios];
    newScenarios[rowIndex].enabled = !newScenarios[rowIndex].enabled;
    onChange(columns, newScenarios);
  };

  const startEditingCell = (row: number, col: number) => {
    setEditingCell({ row, col });
    setTempValue(scenarios[row].data[columns[col].name] || '');
  };

  const saveCell = () => {
    if (editingCell) {
      handleCellEdit(editingCell.row, columns[editingCell.col].name, tempValue);
      setEditingCell(null);
    }
  };

  const cancelEdit = () => {
    setEditingCell(null);
    setTempValue('');
  };

  return (
    <div className="w-full">
      {/* Generation Progress Indicator */}
      {isGenerating && generationProgress && (
        <div className="mb-4 p-4 bg-blue-50 border border-blue-200 rounded-lg">
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-blue-600 animate-pulse" />
              <span className="text-sm font-medium text-blue-900">
                Generating data with AI...
              </span>
            </div>
            <span className="text-sm text-blue-700">
              {generationProgress.current_row || 0} / {generationProgress.total_rows || 0} rows
            </span>
          </div>
          <div className="w-full bg-blue-200 rounded-full h-2">
            <div
              className="bg-blue-600 h-2 rounded-full transition-all duration-300"
              style={{
                width: `${generationProgress.total_rows ?
                  ((generationProgress.current_row || 0) / generationProgress.total_rows) * 100 : 0}%`
              }}
            />
          </div>
          {generationProgress.status && (
            <p className="mt-2 text-sm text-blue-700">{generationProgress.status}</p>
          )}
        </div>
      )}

      {/* Empty state when no scenarios and no columns */}
      {scenarios.length === 0 && columns.length === 0 && !isGenerating ? (
        <div className="border border-gray-200 rounded-lg overflow-hidden bg-white p-8">
          <EmptyState
            icon={Table}
            title="No scenarios defined"
            description="Start by adding columns to define your test data structure, then add scenarios"
            action={{
              label: 'Add Column',
              onClick: handleAddColumn,
            }}
            variant="subtle"
            size="md"
          />
        </div>
      ) : (
      <>
      {/* Clean Table Design */}
      <div className="border border-gray-200 rounded-lg overflow-hidden bg-white">
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50">
                {/* Row number column */}
                <th className="w-12 px-3 py-4 text-left text-xs font-medium text-gray-700">
                  #
                </th>

                {/* Status column */}
                <th className="w-20 px-3 py-4 text-left text-xs font-medium text-gray-700">
                  Status
                </th>

                {/* Scenario name column */}
                <th className="min-w-[200px] px-3 py-4 text-left text-xs font-medium text-gray-700">
                  Scenario Name
                </th>

                {/* Data columns */}
                {columns.map((column, index) => (
                  <th key={index} className="min-w-[150px] px-3 py-4 text-left text-xs font-medium text-gray-700">
                    <div className="flex items-center justify-between group">
                      {editingColumn === index ? (
                        <Input
                          value={column.name}
                          onChange={(e) => handleColumnNameChange(index, e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') setEditingColumn(null);
                            if (e.key === 'Escape') setEditingColumn(null);
                          }}
                          onBlur={() => setEditingColumn(null)}
                          className="h-6 px-1 py-0 text-xs"
                          autoFocus
                        />
                      ) : (
                        <span
                          className={cn(
                            "hover:text-gray-700",
                            !isGenerating && "cursor-pointer"
                          )}
                          onClick={() => !isGenerating && setEditingColumn(index)}
                        >
                          {column.name}
                        </span>
                      )}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-6 w-6 p-0 opacity-0 group-hover:opacity-100 transition-opacity"
                          >
                            <MoreHorizontal className="h-3 w-3" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onClick={() => setEditingColumn(index)}
                            className="text-sm"
                          >
                            Rename Column
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => handleDeleteColumn(index)}
                            className="text-sm text-red-600 focus:text-red-600"
                          >
                            <Trash2 className="h-3 w-3 mr-2" />
                            Delete Column
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </th>
                ))}

                {/* Actions column */}
                <th className="w-32 px-3 py-4">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={handleAddColumn}
                    disabled={isGenerating}
                    className="h-7 px-3 text-xs hover:bg-gray-100 disabled:opacity-50"
                  >
                    <Plus className="h-3 w-3 mr-1" />
                    Column
                  </Button>
                </th>
              </tr>
            </thead>

            <tbody>
              {isGenerating && scenarios.length === 0 && (
                // Skeleton loader while generating
                Array.from({ length: 3 }).map((_, index) => (
                  <tr key={`skeleton-${index}`} className="animate-pulse">
                    <td className="px-3 py-3">
                      <div className="h-4 w-4 bg-gray-200 rounded" />
                    </td>
                    <td className="px-3 py-3">
                      <div className="h-5 w-10 bg-gray-200 rounded-full" />
                    </td>
                    <td className="px-3 py-3">
                      <div className="h-4 w-24 bg-gray-200 rounded" />
                    </td>
                    {columns.map((_, colIndex) => (
                      <td key={colIndex} className="px-3 py-3">
                        <div className="h-4 w-20 bg-gray-200 rounded" />
                      </td>
                    ))}
                    <td className="px-3 py-3" />
                  </tr>
                ))
              )}
              {scenarios.map((scenario, rowIndex) => (
                <tr
                  key={scenario.id}
                  className={cn(
                    "group hover:bg-gray-50 transition-colors",
                    rowIndex !== scenarios.length - 1 && "border-b border-gray-100",
                    !scenario.enabled && "opacity-60",
                    generatedRows.has(rowIndex) && "bg-blue-50/30 hover:bg-blue-50/50"
                  )}
                >
                  {/* Row number */}
                  <td className="px-3 py-3 text-sm text-gray-500">
                    <div className="flex items-center gap-1">
                      {rowIndex + 1}
                      {generatedRows.has(rowIndex) && (
                        <span title="AI Generated">
                          <Sparkles className="h-3 w-3 text-blue-500" />
                        </span>
                      )}
                    </div>
                  </td>

                  {/* Status toggle */}
                  <td className="px-3 py-3">
                    <StatusSwitch
                      checked={scenario.enabled}
                      onCheckedChange={() => !isGenerating && handleScenarioToggle(rowIndex)}
                    />
                  </td>

                  {/* Scenario name */}
                  <td className="px-3 py-3">
                    {editingScenarioName === rowIndex ? (
                      <Input
                        value={scenario.name}
                        onChange={(e) => handleScenarioNameEdit(rowIndex, e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === 'Escape') {
                            setEditingScenarioName(null);
                          }
                        }}
                        onBlur={() => setEditingScenarioName(null)}
                        className="h-8 px-2 text-sm"
                        autoFocus
                      />
                    ) : (
                      <span
                        className={cn(
                          "text-sm text-gray-900 hover:text-blue-600 block py-1 font-medium",
                          !isGenerating && "cursor-pointer"
                        )}
                        onClick={() => !isGenerating && setEditingScenarioName(rowIndex)}
                      >
                        {scenario.name}
                      </span>
                    )}
                  </td>

                  {/* Data cells */}
                  {columns.map((column, colIndex) => (
                    <td key={colIndex} className="px-3 py-3">
                      {editingCell?.row === rowIndex && editingCell?.col === colIndex ? (
                        <Input
                          value={tempValue}
                          onChange={(e) => setTempValue(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') saveCell();
                            if (e.key === 'Escape') cancelEdit();
                          }}
                          onBlur={saveCell}
                          className="h-8 px-2 text-sm"
                          autoFocus
                        />
                      ) : (
                        <div
                          className={cn(
                            "text-sm py-1.5 px-2 -mx-1 hover:bg-gray-100 rounded transition-colors min-h-[32px] flex items-center",
                            !isGenerating && "cursor-text"
                          )}
                          onClick={() => !isGenerating && startEditingCell(rowIndex, colIndex)}
                        >
                          {scenario.data[column.name] || (
                            <span className="text-gray-400 italic">-</span>
                          )}
                        </div>
                      )}
                    </td>
                  ))}

                  {/* Actions */}
                  <td className="px-3 py-3">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => handleDeleteScenario(rowIndex)}
                      disabled={isGenerating}
                      className="h-7 w-7 p-0 opacity-0 group-hover:opacity-100 hover:bg-red-50 hover:text-red-600 transition-all disabled:opacity-0"
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </td>
                </tr>
              ))}

            </tbody>
          </table>
        </div>
      </div>

      {/* Add scenario button */}
      <div className="mt-4">
        <Button
          variant="outline"
          size="sm"
          onClick={handleAddScenario}
          disabled={isGenerating}
          className="text-sm h-9 px-4 border-gray-300 hover:border-gray-400 hover:bg-gray-50 disabled:opacity-50"
        >
          <Plus className="h-4 w-4 mr-2" />
          Add Scenario
        </Button>
      </div>
      </>
      )}
    </div>
  );
}

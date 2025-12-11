'use client';

import { useState, useEffect } from 'react';
import { Sparkles, RefreshCw, AlertCircle } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { Progress } from '@/shared/ui/progress';
import { Alert, AlertDescription } from '@/shared/ui/alert';
import type { ScenarioColumn } from '../types';
import type { ColumnGenerationSpec, GenerateDataRequest } from '@/generated';

interface GenerateDataModalProps {
  open: boolean;
  onClose: () => void;
  columns: ScenarioColumn[];
  onGenerate: (request: GenerateDataRequest) => Promise<{ job_id: string }>;
  scenarioTableId: number;
}

interface ColumnConfig {
  description: string;
  examples: string[];
}

export function GenerateDataModal({
  open,
  onClose,
  columns,
  onGenerate,
  scenarioTableId,
}: GenerateDataModalProps) {
  const [rowCount, setRowCount] = useState(10);
  const [columnConfigs, setColumnConfigs] = useState<Record<string, ColumnConfig>>({});
  const [mode, setMode] = useState<'replace' | 'append' | 'preview'>('replace');
  const [isGenerating, setIsGenerating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [currentStep, setCurrentStep] = useState<'config' | 'generating' | 'complete'>('config');

  // Initialize column configs
  useEffect(() => {
    if (open) {
      const configs: Record<string, ColumnConfig> = {};
      columns.forEach(col => {
        configs[col.name] = {
          description: col.description || '',
          examples: [],
        };
      });
      setColumnConfigs(configs);
      setCurrentStep('config');
      setError(null);
    }
  }, [open, columns]);

  const handleColumnConfigChange = (columnName: string, field: 'description' | 'examples', value: string) => {
    setColumnConfigs(prev => ({
      ...prev,
      [columnName]: {
        ...prev[columnName],
        [field]: field === 'examples' ? value.split(',').map(e => e.trim()).filter(Boolean) : value,
      },
    }));
  };

  const handleGenerate = async () => {
    setIsGenerating(true);
    setError(null);
    setCurrentStep('generating');
    setProgress(0);

    try {
      // Convert column configs to API format
      const columnSpecs: Record<string, ColumnGenerationSpec> = {};
      Object.entries(columnConfigs).forEach(([name, config]) => {
        if (config.description) {
          columnSpecs[name] = {
            description: config.description,
            examples: config.examples.length > 0 ? config.examples : undefined,
          };
        }
      });

      const request: GenerateDataRequest = {
        row_count: rowCount,
        column_specs: columnSpecs,
        mode,
      };

      const response = await onGenerate(request);

      // Start polling for progress
      pollProgress(response.job_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate data');
      setCurrentStep('config');
      setIsGenerating(false);
    }
  };

  const pollProgress = async (jobId: string) => {
    const checkProgress = async () => {
      try {
        const response = await fetch(`/api/v1/scenario-tables/${scenarioTableId}/generation-status/${jobId}`);
        const data = await response.json();

        if (data.status === 'completed') {
          setProgress(100);
          setCurrentStep('complete');
          setIsGenerating(false);
          setTimeout(() => {
            onClose();
            window.location.reload(); // Refresh to show new data
          }, 1500);
        } else if (data.status === 'failed') {
          setError(data.error || 'Generation failed');
          setCurrentStep('config');
          setIsGenerating(false);
        } else {
          setProgress(data.percentage || 0);
          // Continue polling
          setTimeout(checkProgress, 1000);
        }
      } catch {
        setError('Failed to check progress');
        setCurrentStep('config');
        setIsGenerating(false);
      }
    };

    checkProgress();
  };

  const canGenerate = columns.length > 0 && columns.some(col => columnConfigs[col.name]?.description);

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto p-0 gap-0 border-0">
        <DialogHeader className="px-6 pt-6 pb-4 space-y-1.5">
          <DialogTitle className="flex items-center gap-2 text-lg font-semibold">
            <Sparkles className="h-5 w-5 text-blue-500" />
            Generate Data with AI
          </DialogTitle>
          <DialogDescription className="text-sm text-gray-500">
            Configure how you want AI to generate test data for your scenario table.
          </DialogDescription>
        </DialogHeader>

        <div className="px-6 pb-6">
          {currentStep === 'config' && (
            <div className="space-y-6">
              {/* Check if columns exist */}
              {columns.length === 0 ? (
                <Alert className="border-amber-200 bg-amber-50">
                  <AlertCircle className="h-4 w-4 text-amber-600" />
                  <AlertDescription className="text-sm text-amber-800">
                    No columns defined. Please add columns to your scenario table before generating data.
                  </AlertDescription>
                </Alert>
              ) : (
                <>
              {/* Row count configuration */}
              <div className="space-y-1.5">
                <Label htmlFor="row-count" className="text-sm font-medium">Number of rows to generate</Label>
                <Input
                  id="row-count"
                  type="number"
                  min={1}
                  max={1000}
                  value={rowCount}
                  onChange={(e) => setRowCount(parseInt(e.target.value) || 1)}
                  className="w-32 h-9 text-sm"
                />
                <p className="text-xs text-gray-500">Maximum 1000 rows per generation</p>
              </div>

              {/* Generation mode */}
              <div className="space-y-1.5">
                <Label className="text-sm font-medium">Generation mode</Label>
                <div className="flex gap-4">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      value="replace"
                      checked={mode === 'replace'}
                      onChange={(e) => setMode(e.target.value as any)}
                      className="w-4 h-4 text-blue-600 border-gray-300 focus:ring-blue-500"
                    />
                    <span className="text-sm text-gray-700">Replace existing data</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="radio"
                      value="append"
                      checked={mode === 'append'}
                      onChange={(e) => setMode(e.target.value as any)}
                      className="w-4 h-4 text-blue-600 border-gray-300 focus:ring-blue-500"
                    />
                    <span className="text-sm text-gray-700">Append to existing data</span>
                  </label>
                </div>
              </div>

              {/* Column configurations */}
              <div className="space-y-3">
                <Label className="text-sm font-medium">Configure data for each column</Label>
                <div className="space-y-3">
                  {columns.map((column) => (
                    <div key={column.name} className="bg-gray-50 rounded-lg p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <h4 className="font-medium text-sm text-gray-900">{column.name}</h4>
                        <span className="text-xs text-gray-500 bg-gray-200 px-2 py-0.5 rounded">{column.type}</span>
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor={`desc-${column.name}`} className="text-xs font-medium text-gray-700">
                          Description of data to generate
                        </Label>
                        <Input
                          id={`desc-${column.name}`}
                          placeholder={column.description || "e.g., 'dog breed', 'email address', 'product name'"}
                          value={columnConfigs[column.name]?.description || ''}
                          onChange={(e) => handleColumnConfigChange(column.name, 'description', e.target.value)}
                          className="h-9 text-sm bg-white"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor={`examples-${column.name}`} className="text-xs font-medium text-gray-700">
                          Examples (optional, comma-separated)
                        </Label>
                        <Input
                          id={`examples-${column.name}`}
                          placeholder="e.g., 'Golden Retriever, Poodle, Beagle'"
                          value={columnConfigs[column.name]?.examples.join(', ') || ''}
                          onChange={(e) => handleColumnConfigChange(column.name, 'examples', e.target.value)}
                          className="h-9 text-sm bg-white"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {error && (
                <Alert variant="destructive" className="border-red-200 bg-red-50">
                  <AlertCircle className="h-4 w-4" />
                  <AlertDescription className="text-sm">{error}</AlertDescription>
                </Alert>
              )}
              </>
              )}
            </div>
          )}

          {currentStep === 'generating' && (
            <div className="py-12">
              <div className="flex flex-col items-center gap-4">
                <div className="relative">
                  <Sparkles className="h-12 w-12 text-blue-500 animate-pulse" />
                  <RefreshCw className="h-6 w-6 text-blue-400 absolute -bottom-1 -right-1 animate-spin" />
                </div>
                <div className="text-center space-y-1">
                  <p className="text-base font-medium text-gray-900">Generating data...</p>
                  <p className="text-sm text-gray-500">
                    Creating {rowCount} rows with AI
                  </p>
                </div>
              </div>

              <div className="mt-6 space-y-2">
                <Progress value={progress} className="h-2 w-full" />
                <p className="text-center text-xs text-gray-500">
                  {Math.round(progress)}% complete
                </p>
              </div>
            </div>
          )}

          {currentStep === 'complete' && (
            <div className="py-12">
              <div className="flex flex-col items-center gap-4">
                <div className="h-12 w-12 rounded-full bg-green-100 flex items-center justify-center">
                  <Sparkles className="h-6 w-6 text-green-600" />
                </div>
                <div className="text-center space-y-1">
                  <p className="text-base font-medium text-gray-900">Generation complete!</p>
                  <p className="text-sm text-gray-500">
                    Successfully generated {rowCount} rows
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex justify-end gap-3 px-6 py-4 bg-gray-50 border-t border-gray-100">
          {currentStep === 'config' && (
            <>
              <Button
                variant="outline"
                onClick={onClose}
                className="text-sm font-medium"
              >
                Cancel
              </Button>
              <Button
                onClick={handleGenerate}
                disabled={!canGenerate || isGenerating}
                className="flex items-center gap-2 bg-gray-900 hover:bg-gray-800 text-white text-sm font-medium"
              >
                <Sparkles className="h-4 w-4" />
                Generate Data
              </Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

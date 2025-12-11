"use client";

import React, { useState, useEffect } from "react";
import { Upload, Download, Sparkles } from "lucide-react";
import { Button } from "@/shared/ui/button";
import { DashboardLayout } from "@/shared/ui/dashboard-layout";
import { ScenarioTableEditor } from "./ScenarioTableEditor";
import { ImportCsvModal } from "./ImportCsvModal";
import { GenerateDataModal } from "./GenerateDataModal";
import { useScenarioTable } from "../hooks/useScenarioTable";
import { useUpdateScenarioTable } from "../hooks/useScenarioTables";
import { formatCsvForDownload } from "../utils/csvParser";
import { toast } from "sonner";
import { cn } from "@/shared/utils";
import type { ScenarioColumn, ScenarioRow } from "../types";
import type { ScenarioTableUpdate, GenerateDataRequest, GenerationProgress } from "@/generated";

interface ScenarioTableDetailProps {
  scenarioTableId: number;
}

export function ScenarioTableDetail({ scenarioTableId }: ScenarioTableDetailProps) {
  const { data: scenarioTable, isLoading: loading, error } = useScenarioTable(scenarioTableId);
  const { mutateAsync: updateScenarioTable, isPending: isSaving } = useUpdateScenarioTable();

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [columns, setColumns] = useState<ScenarioColumn[]>([]);
  const [scenarios, setScenarios] = useState<ScenarioRow[]>([]);
  const [hasChanges, setHasChanges] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showGenerateModal, setShowGenerateModal] = useState(false);
  const [generatedRows, setGeneratedRows] = useState<Set<number>>(new Set());
  const [isGenerating, setIsGenerating] = useState(false);
  // const [activeGenerationJob, // setActiveGenerationJob] = useState<string | null>(null);
  const [generationProgress, setGenerationProgress] = useState<GenerationProgress | null>(null);

  useEffect(() => {
    if (scenarioTable) {
      setName(scenarioTable.name);
      setDescription(scenarioTable.description || "");

      // If no columns exist, add default ones
      const tableColumns = (scenarioTable.columns || []) as unknown as ScenarioColumn[];
      if (tableColumns.length === 0) {
        const defaultColumns: ScenarioColumn[] = [
          { name: 'CONDITION', type: 'string', description: 'Test condition', required: false },
        ];
        setColumns(defaultColumns);
        setHasChanges(true);

        // Auto-save the default columns to avoid confusion
        const body = {
          name: scenarioTable.name,
          description: scenarioTable.description || undefined,
          columns: defaultColumns as unknown,
          scenarios: scenarioTable.scenarios as unknown,
        } as unknown as ScenarioTableUpdate;

        updateScenarioTable({ scenarioTableId, body }).catch(err => {
          console.error('Failed to save default columns:', err);
        });
      } else {
        setColumns(tableColumns);
      }

      // If no scenarios exist, add a default one
      const tableScenarios = (scenarioTable.scenarios || []) as unknown as ScenarioRow[];
      if (tableScenarios.length === 0 && tableColumns.length === 0) {
        const defaultScenario: ScenarioRow = {
          id: `scenario-${Date.now()}`,
          name: 'Scenario 1',
          enabled: true,
          data: {},
        };
        setScenarios([defaultScenario]);
        setHasChanges(true);
      } else {
        setScenarios(tableScenarios);
      }

      // Load generation metadata
      if (scenarioTable.generation_metadata) {
        const metadata = scenarioTable.generation_metadata as any;
        if (metadata.generated_rows) {
          setGeneratedRows(new Set(metadata.generated_rows));
        }
        // Check if there's an active generation job
        if (metadata.generation_job_id) {
          checkActiveGeneration(metadata.generation_job_id);
        }
      }
    }
  }, [scenarioTable]);

  // Check for active generation job
  const checkActiveGeneration = async (jobId: string) => {
    try {
      const response = await fetch(`/api/v1/scenario-tables/${scenarioTableId}/generation-status/${jobId}`);
      if (response.ok) {
        const data = await response.json();
        if (data.status === 'pending' || data.status === 'processing') {
          // // setActiveGenerationJob(jobId);
          setGenerationProgress(data);
          setIsGenerating(true);
          // Start polling
          pollGenerationStatus(jobId);
        }
      }
    } catch (error) {
      console.error('Failed to check active generation:', error);
    }
  };

  // Poll generation status
  const pollGenerationStatus = async (jobId: string) => {
    const checkStatus = async () => {
      try {
        const response = await fetch(`/api/v1/scenario-tables/${scenarioTableId}/generation-status/${jobId}`);
        const data = await response.json();

        setGenerationProgress(data);

        if (data.status === 'completed') {
          setIsGenerating(false);
          // setActiveGenerationJob(null);
          setGenerationProgress(null);
          window.location.reload(); // Reload to get new data
        } else if (data.status === 'failed') {
          setIsGenerating(false);
          // setActiveGenerationJob(null);
          setGenerationProgress(null);
          toast.error(data.error || 'Generation failed');
        } else {
          // Continue polling
          setTimeout(checkStatus, 1000);
        }
      } catch (error) {
        console.error('Polling error:', error);
        setIsGenerating(false);
        // setActiveGenerationJob(null);
        setGenerationProgress(null);
      }
    };

    checkStatus();
  };

  const handleSave = async () => {
    const body = {
      name,
      description: description || undefined,
      columns: columns as unknown,
      scenarios: scenarios as unknown,
    } as unknown as ScenarioTableUpdate;

    try {
      await updateScenarioTable({ scenarioTableId, body });
      setHasChanges(false);
    } catch (e) {
      console.error(e);
    }
  };

  const handleNameChange = (value: string) => {
    setName(value);
    setHasChanges(true);
  };

  const handleDescriptionChange = (value: string) => {
    setDescription(value);
    setHasChanges(true);
  };

  const handleTableChange = (newColumns: ScenarioColumn[], newScenarios: ScenarioRow[]) => {
    setColumns(newColumns);
    setScenarios(newScenarios);
    setHasChanges(true);
  };

  const handleExportCsv = () => {
    const columnNames = columns.map(c => c.name);
    const csv = formatCsvForDownload(columnNames, scenarios);

    const blob = new Blob([csv], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${name.replace(/\s+/g, '_')}_scenarios.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);

    toast.success('CSV exported successfully');
  };

  const handleImportComplete = () => {
    // Refresh the data
    window.location.reload();
  };

  const handleGenerateData = async (request: GenerateDataRequest) => {
    setIsGenerating(true);

    const response = await fetch(`/api/v1/scenario-tables/${scenarioTableId}/generate-data`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(request),
    });

    if (!response.ok) {
      const error = await response.json();
      setIsGenerating(false);
      throw new Error(error.detail || 'Failed to generate data');
    }

    const data = await response.json();
    // setActiveGenerationJob(data.job_id);
    toast.success('Data generation started');

    // Start polling
    pollGenerationStatus(data.job_id);

    return data;
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-gray-500">Loading scenario table...</div>
      </div>
    );
  }

  if (error || !scenarioTable) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-red-500">
          {error?.message || "Scenario table not found"}
          {scenarioTable ? "here" : "not here"}
        </div>
      </div>
    );
  }

  return (
    <DashboardLayout
      breadcrumbs={[
        { label: 'Scenarios', href: '/scenario-tables' },
        { label: name || "Loading..." }
      ]}
    >
      <div className="mt-6 space-y-6">
        <div className="pb-6 mb-10 border-b border-gray-200 flex items-start justify-between">
          <div className="flex-1">
            <input
              type="text"
              value={name}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder="Scenario Table Name"
              className="text-3xl font-bold text-neutral-900 mb-2 w-full bg-transparent border-none outline-none focus:outline-none placeholder:text-gray-400"
            />
            <input
              type="text"
              value={description}
              onChange={(e) => handleDescriptionChange(e.target.value)}
              placeholder="Add a description..."
              className="text-base text-gray-600 w-full bg-transparent border-none outline-none focus:outline-none placeholder:text-gray-400"
            />
          </div>
          <div className="ml-6">
            <Button
              variant={hasChanges ? "primary" : "secondary"}
              onClick={handleSave}
              disabled={!hasChanges || isSaving}
            >
              {isSaving ? "Saving..." : "Save Changes"}
            </Button>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-lg font-semibold text-gray-900">Scenario Data</h2>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowGenerateModal(true)}
                disabled={isGenerating}
                className="bg-white hover:bg-gray-50 border-gray-300 disabled:opacity-50"
              >
                <Sparkles className={cn("h-4 w-4 mr-1.5", isGenerating && "animate-pulse")} />
                {isGenerating ? "Generating..." : "Generate with AI"}
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleExportCsv}
                disabled={scenarios.length === 0}
                className="bg-white hover:bg-gray-50 border-gray-300"
              >
                <Download className="h-4 w-4 mr-1.5" />
                Export CSV
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowImportModal(true)}
                className="bg-white hover:bg-gray-50 border-gray-300"
              >
                <Upload className="h-4 w-4 mr-1.5" />
                Import CSV
              </Button>
            </div>
          </div>
          <ScenarioTableEditor
            columns={columns}
            scenarios={scenarios}
            onChange={handleTableChange}
            generatedRows={generatedRows}
            isGenerating={isGenerating}
            generationProgress={generationProgress}
          />
        </div>
      </div>

      {showImportModal && (
        <ImportCsvModal
          open={showImportModal}
          onClose={() => setShowImportModal(false)}
          scenarioTableId={scenarioTableId}
          columns={columns}
          onImportComplete={handleImportComplete}
        />
      )}

      {showGenerateModal && (
        <GenerateDataModal
          open={showGenerateModal}
          onClose={() => setShowGenerateModal(false)}
          columns={columns}
          onGenerate={handleGenerateData}
          scenarioTableId={scenarioTableId}
        />
      )}
    </DashboardLayout>
  );
}

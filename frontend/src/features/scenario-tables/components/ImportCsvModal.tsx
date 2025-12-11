'use client';

import React, { useState, useCallback } from 'react';
import { useDropzone } from 'react-dropzone';
import { Upload, FileText, AlertCircle, Check, X, Download } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { Button } from '@/shared/ui/button';
import { Alert, AlertDescription } from '@/shared/ui/alert';
import { Label } from '@/shared/ui/label';
import { RadioGroup, RadioGroupItem } from '@/shared/ui/radio-group';
import { parseCsvFile, ParsedCsvData } from '../utils/csvParser';
import type { ScenarioColumn } from '../types';

interface ImportCsvModalProps {
  open: boolean;
  onClose: () => void;
  scenarioTableId: number;
  columns: ScenarioColumn[];
  onImportComplete: () => void;
}

type ImportStep = 'upload' | 'preview' | 'importing' | 'complete';

export function ImportCsvModal({
  open,
  onClose,
  scenarioTableId,
  columns,
  onImportComplete,
}: ImportCsvModalProps) {
  const [step, setStep] = useState<ImportStep>('upload');
  const [file, setFile] = useState<File | null>(null);
  const [parsedData, setParsedData] = useState<ParsedCsvData | null>(null);
  const [importMode, setImportMode] = useState<'append' | 'replace'>('append');
  const [error, setError] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<any>(null);

  const onDrop = useCallback(async (acceptedFiles: File[]) => {
    const csvFile = acceptedFiles[0];
    if (!csvFile) return;

    setFile(csvFile);
    setError(null);

    try {
      const parsed = await parseCsvFile(csvFile);

      if (parsed.errors.length > 0) {
        setError(`CSV parsing errors: ${parsed.errors[0].message}`);
        return;
      }

      if (parsed.rows.length === 0) {
        setError('CSV file is empty');
        return;
      }

      setParsedData(parsed);
      setStep('preview');
    } catch (err) {
      setError(`Failed to parse CSV: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
  }, []);

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    accept: {
      'text/csv': ['.csv'],
      'application/vnd.ms-excel': ['.csv'],
    },
    maxFiles: 1,
    maxSize: 5 * 1024 * 1024, // 5MB
  });

  const handleImport = async () => {
    if (!file || !parsedData) return;

    setStep('importing');
    setError(null);

    try {
      const { importCsvToScenarioTable } = await import('../api');
      const result = await importCsvToScenarioTable(scenarioTableId, file, JSON.stringify({
        replace_existing: importMode === 'replace',
        skip_header: true,
      }));

      setImportResult(result);
      setStep('complete');
    } catch (err) {
      setError(`Import failed: ${err instanceof Error ? err.message : 'Unknown error'}`);
      setStep('preview');
    }
  };

  const handleClose = () => {
    if (step === 'complete' && importResult?.success) {
      onImportComplete();
    }

    // Reset state
    setStep('upload');
    setFile(null);
    setParsedData(null);
    setImportMode('append');
    setError(null);
    setImportResult(null);

    onClose();
  };

  const getColumnMapping = () => {
    if (!parsedData) return {};

    const mapping: Record<string, string> = {};
    const tableColumnNames = columns.map(c => c.name.toLowerCase());

    parsedData.headers.forEach(csvHeader => {
      const normalizedHeader = csvHeader.toLowerCase().replace(/[^a-z0-9]/g, '');
      const match = tableColumnNames.find(tc =>
        tc.toLowerCase().replace(/[^a-z0-9]/g, '') === normalizedHeader
      );

      if (match) {
        const originalColumn = columns.find(c => c.name.toLowerCase() === match);
        if (originalColumn) {
          mapping[csvHeader] = originalColumn.name;
        }
      }
    });

    return mapping;
  };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import CSV</DialogTitle>
          <DialogDescription>
            {step === 'upload' && 'Upload a CSV file to import scenarios'}
            {step === 'preview' && 'Review and configure your import'}
            {step === 'importing' && 'Importing your data...'}
            {step === 'complete' && 'Import complete'}
          </DialogDescription>
        </DialogHeader>

        <div className="py-4">
          {error && (
            <Alert variant="destructive" className="mb-4">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          {step === 'upload' && (
            <div
              {...getRootProps()}
              className={`
                border-2 border-dashed rounded-lg p-8 text-center cursor-pointer
                transition-colors duration-200
                ${isDragActive ? 'border-blue-500 bg-blue-50' : 'border-gray-300 hover:border-gray-400'}
              `}
            >
              <input {...getInputProps()} />
              <Upload className="h-12 w-12 mx-auto mb-4 text-gray-400" />
              <p className="text-lg font-medium mb-2">
                {isDragActive ? 'Drop your CSV file here' : 'Drag & drop a CSV file here'}
              </p>
              <p className="text-sm text-gray-500 mb-4">or click to browse</p>
              <p className="text-xs text-gray-400">Maximum file size: 5MB</p>

              <div className="mt-6 pt-6 border-t border-gray-200">
                <Button
                  variant="link"
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    const templateCsv = `scenario_name,enabled,${columns.map(c => c.name).join(',')}\n"Example Scenario 1",true,${columns.map(() => '"Sample Value"').join(',')}\n"Example Scenario 2",false,${columns.map(() => '"Another Value"').join(',')}`;
                    const blob = new Blob([templateCsv], { type: 'text/csv' });
                    const url = window.URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = 'scenario_table_template.csv';
                    document.body.appendChild(a);
                    a.click();
                    document.body.removeChild(a);
                    window.URL.revokeObjectURL(url);
                  }}
                >
                  <Download className="h-4 w-4 mr-2" />
                  Download CSV Template
                </Button>
              </div>
            </div>
          )}

          {step === 'preview' && parsedData && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 p-3 bg-gray-50 rounded-lg">
                <FileText className="h-5 w-5 text-gray-600" />
                <span className="font-medium">{file?.name}</span>
                <span className="text-sm text-gray-500">
                  ({parsedData.rows.length} rows, {parsedData.headers.length} columns)
                </span>
              </div>

              <div>
                <Label className="text-sm font-medium mb-2">Import Mode</Label>
                <RadioGroup value={importMode} onValueChange={(v) => setImportMode(v as any)}>
                  <div className="flex items-center space-x-2">
                    <RadioGroupItem value="append" id="append" />
                    <Label htmlFor="append" className="font-normal cursor-pointer">
                      Append to existing scenarios
                    </Label>
                  </div>
                  <div className="flex items-center space-x-2">
                    <RadioGroupItem value="replace" id="replace" />
                    <Label htmlFor="replace" className="font-normal cursor-pointer">
                      Replace all existing scenarios
                    </Label>
                  </div>
                </RadioGroup>
              </div>

              <div>
                <Label className="text-sm font-medium mb-2">Preview (first 5 rows)</Label>
                <div className="border rounded-lg overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <thead className="bg-gray-50">
                      <tr>
                        {parsedData.headers.map((header, idx) => (
                          <th key={idx} className="px-3 py-2 text-left font-medium text-gray-700">
                            {header}
                            {getColumnMapping()[header] && (
                              <span className="ml-1 text-xs text-green-600">
                                → {getColumnMapping()[header]}
                              </span>
                            )}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                      {parsedData.rows.slice(0, 5).map((row, idx) => (
                        <tr key={idx}>
                          {parsedData.headers.map((header, hidx) => (
                            <td key={hidx} className="px-3 py-2 text-gray-900">
                              {row[header] || '-'}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {step === 'importing' && (
            <div className="flex flex-col items-center justify-center py-8">
              <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mb-4"></div>
              <p className="text-gray-600">Importing scenarios...</p>
            </div>
          )}

          {step === 'complete' && importResult && (
            <div className="space-y-4">
              {importResult.success ? (
                <Alert className="border-green-200 bg-green-50">
                  <Check className="h-4 w-4 text-green-600" />
                  <AlertDescription className="text-green-800">
                    Successfully imported {importResult.imported_count} scenarios
                  </AlertDescription>
                </Alert>
              ) : (
                <Alert variant="destructive">
                  <X className="h-4 w-4" />
                  <AlertDescription>Import failed</AlertDescription>
                </Alert>
              )}

              {importResult.failed_count > 0 && (
                <Alert className="border-orange-200 bg-orange-50">
                  <AlertCircle className="h-4 w-4 text-orange-600" />
                  <AlertDescription className="text-orange-800">
                    {importResult.failed_count} rows failed to import
                  </AlertDescription>
                </Alert>
              )}

              {importResult.warnings?.length > 0 && (
                <div className="space-y-2">
                  <Label className="text-sm font-medium">Warnings:</Label>
                  {importResult.warnings.map((warning: string, idx: number) => (
                    <p key={idx} className="text-sm text-orange-600">{warning}</p>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          {step === 'upload' && (
            <Button variant="outline" onClick={handleClose}>
              Cancel
            </Button>
          )}

          {step === 'preview' && (
            <>
              <Button variant="outline" onClick={() => setStep('upload')}>
                Back
              </Button>
              <Button onClick={handleImport}>
                Import {parsedData?.rows.length} Scenarios
              </Button>
            </>
          )}

          {step === 'complete' && (
            <Button onClick={handleClose}>
              {importResult?.success ? 'Done' : 'Close'}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

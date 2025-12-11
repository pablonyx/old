import { useState, ReactNode } from 'react';
import { Button } from "@shared/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@shared/ui/dropdown-menu";
import { Download, Code, Copy, CheckCircle2 } from "lucide-react";
import { toast } from 'sonner';
import { ConfirmationModal } from '@/shared/modals/confirmation-modal';
import { useExportSuiteToPlaywright, useDownloadPlaywrightSuite } from '@/features/export';

interface SuiteExportDropdownProps {
  suiteId: string | number;
  disabled?: boolean;
}

export default function SuiteExportDropdown({ suiteId, disabled = false }: SuiteExportDropdownProps) {
  const [showPreview, setShowPreview] = useState(false);
  const [hasCopied, setHasCopied] = useState(false);
  const [selectedTestIndex, setSelectedTestIndex] = useState(0);

  // Convert suiteId to number if it's a string
  const numericSuiteId = typeof suiteId === 'string' ? parseInt(suiteId, 10) : suiteId;

  // Use the hooks
  const {
    data: exportData,
    isLoading: isExportLoading,
    refetch: fetchPlaywrightCode,
  } = useExportSuiteToPlaywright(numericSuiteId);

  const {
    mutate: downloadPlaywrightProject,
    isPending: isDownloading
  } = useDownloadPlaywrightSuite();

  // Handle export preview
  const handleExportPreview = async () => {
    try {
      await fetchPlaywrightCode();
      setShowPreview(true);
      setSelectedTestIndex(0); // Reset to first test
    } catch (error) {
      console.error('Error fetching Playwright code:', error);
      toast.error('Failed to generate Playwright code for suite');
    }
  };

  // Handle download
  const handleDownload = () => {
    downloadPlaywrightProject({ suiteId: numericSuiteId });
  };

  const copyToClipboard = (code: string) => {
    navigator.clipboard.writeText(code)
      .then(() => {
        setHasCopied(true);
        setTimeout(() => setHasCopied(false), 2000);
        toast.success('Code copied to clipboard');
      })
      .catch(err => {
        console.error('Error copying to clipboard:', err);
        toast.error('Failed to copy to clipboard');
      });
  };

  // Copy all code as a single file
  const copyAllCode = () => {
    if (!exportData?.test_files?.length) return;

    const allCode = exportData.test_files.map(file => {
      return `// File: ${file.file_name}\n${file.code}\n\n`;
    }).join('');

    copyToClipboard(allCode);
  };

  // Prepare the additional details component for the modal
  const renderCodePreview = (): ReactNode => {
    if (!exportData?.test_files?.length) {
      return <div>No test files were generated.</div>;
    }

    const selectedTest = exportData.test_files[selectedTestIndex];

    return (
      <div className="mt-4">
        <div className="flex justify-between mb-4">
          <h3 className="font-medium text-base">Suite: {exportData.suite_name}</h3>
          <div className="flex">
            <Button
              variant="outline"
              size="sm"
              className="ml-2 gap-1 h-7 mr-2"
              onClick={copyAllCode}
            >
              <Copy className="h-4 w-4" />
              Copy All
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="ml-2 gap-1 h-7"
              onClick={() => copyToClipboard(selectedTest.code)}
            >
              {hasCopied ? (
                <CheckCircle2 className="h-4 w-4 text-green-500" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
              {hasCopied ? 'Copied!' : 'Copy Current'}
            </Button>
          </div>
        </div>

        {exportData.test_files.length > 1 && (
          <div className="mb-4">
            <div className="text-sm font-medium mb-2">Test Files ({exportData.test_files.length}):</div>
            <div className="flex flex-wrap gap-2">
              {exportData.test_files.map((file, idx) => (
                <Button
                  key={idx}
                  variant={idx === selectedTestIndex ? "default" : "outline"}
                  size="sm"
                  onClick={() => setSelectedTestIndex(idx)}
                >
                  {file.test_name}
                </Button>
              ))}
            </div>
          </div>
        )}

        <div className="flex justify-between mb-2">
          <h3 className="font-mono text-sm">{selectedTest.file_name}</h3>
        </div>

        <pre className="bg-gray-100 p-4 rounded overflow-auto max-h-96 text-xs font-mono">
          {selectedTest.code}
        </pre>

        <div className="mt-4 text-sm">
          <p>You can also download a complete Playwright project including:</p>
          <ul className="list-disc list-inside mt-2 text-sm">
            <li>All test files in the suite</li>
            <li>Helper utilities</li>
            <li>Playwright configuration</li>
            <li>GitHub Actions workflow</li>
            <li>Project documentation</li>
          </ul>
        </div>
      </div>
    );
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className="gap-2"
            disabled={disabled || isExportLoading || isDownloading}
          >
            <Download className="h-4 w-4" />
            <span>Export</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onClick={handleExportPreview}>
            <Code className="h-4 w-4 mr-2" />
            Preview Playwright code
          </DropdownMenuItem>
          <DropdownMenuItem onClick={handleDownload}>
            <Download className="h-4 w-4 mr-2" />
            Download Playwright project
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Preview Modal */}
      {showPreview && (
        <ConfirmationModal
          entityType="Playwright Code"
          entityName={exportData?.suite_name || 'Suite'}
          onClose={() => setShowPreview(false)}
          onSubmit={() => setShowPreview(false)}
          actionButtonText="View"
          variant="primary"
          removeConfirmationText={true}
          additionalDetails={renderCodePreview()}
        />
      )}
    </>
  );
}

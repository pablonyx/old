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
import { useExportTestToPlaywright, useDownloadPlaywrightTest } from '@/features/export';

interface TestExportDropdownProps {
  testSlug: string;
  branch?: string;
  disabled?: boolean;
}

export default function TestExportDropdown({ testSlug, branch = 'main', disabled = false }: TestExportDropdownProps) {
  const [showPreview, setShowPreview] = useState(false);
  const [hasCopied, setHasCopied] = useState(false);

  // Use the hooks
  const {
    data: exportData,
    isLoading: isExportLoading,
    refetch: fetchPlaywrightCode,
  } = useExportTestToPlaywright(testSlug, branch);

  const {
    mutate: downloadPlaywrightProject,
    isPending: isDownloading
  } = useDownloadPlaywrightTest();

  // Handle export preview
  const handleExportPreview = async () => {
    try {
      await fetchPlaywrightCode();
      setShowPreview(true);
    } catch (error) {
      console.error('Error fetching Playwright code:', error);
      toast.error('Failed to generate Playwright code for test');
    }
  };

  // Handle download
  const handleDownload = () => {
    downloadPlaywrightProject({ slug: testSlug, branch });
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

  // Prepare the additional details component for the modal
  const renderCodePreview = (): ReactNode => {
    if (!exportData) {
      return <div>No test code was generated.</div>;
    }

    return (
      <div className="mt-4">
        <div className="flex justify-between mb-4">
          <h3 className="font-medium text-base">Test: {exportData.test_name}</h3>
          <div className="flex">
            <Button
              variant="ghost"
              size="sm"
              className="ml-2 gap-1 h-7"
              onClick={() => copyToClipboard(exportData.code)}
            >
              {hasCopied ? (
                <CheckCircle2 className="h-4 w-4 text-green-500" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
              {hasCopied ? 'Copied!' : 'Copy Code'}
            </Button>
          </div>
        </div>

        <div className="flex justify-between mb-2">
          <h3 className="font-mono text-sm">{exportData.file_name}</h3>
        </div>

        <pre className="bg-gray-100 p-4 rounded overflow-auto max-h-96 text-xs font-mono">
          {exportData.code}
        </pre>

        <div className="mt-4 text-sm">
          <p>You can also download a complete Playwright project including:</p>
          <ul className="list-disc list-inside mt-2 text-sm">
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
          entityName={exportData?.test_name || 'Test'}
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

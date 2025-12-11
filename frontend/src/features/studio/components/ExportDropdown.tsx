'use client';

import { Download, ChevronDown } from 'lucide-react';
import { Button } from '@shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,

} from '@shared/ui/dropdown-menu';
import { toast } from 'sonner';
import { TestExportDropdown } from '@/features/tests/components';
import { exportTestToPlaywright } from '@/features/export/api';

interface ExportDropdownProps {
  testSlug?: string;
  disabled?: boolean;
}

export default function ExportDropdown({ testSlug, disabled = false }: ExportDropdownProps) {
  // If we have a testSlug, use the specialized TestExportDropdown component
  if (testSlug) {
    return <TestExportDropdown testSlug={testSlug} disabled={disabled} />;
  }

  // Otherwise, use a simple export dropdown with format options
  const handleExport = async (format: 'yaml' | 'json' | 'playwright') => {
    if (!testSlug) {
      toast.error('Please save the test first');
      return;
    }

    try {
      if (format === 'playwright') {

        // First get the Playwright code
        const response = await exportTestToPlaywright({ slug: testSlug });

        // Create and download the file
        const content = response.code;
        const blob = new Blob([content], { type: 'text/typescript' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${testSlug}.spec.ts`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);

        toast.success('Playwright test exported successfully');
      } else {
        // For yaml and json, create mock data for demo purposes
        // TODO: Replace with proper backend endpoints when available
        let content = '';
        if (format === 'yaml') {
          content = `# Test: ${testSlug}\nsteps:\n  - type: NAVIGATE\n    url: https://example.com\n`;
        } else if (format === 'json') {
          content = JSON.stringify({ name: testSlug, steps: [] }, null, 2);
        }

        const blob = new Blob([content], {
          type: format === 'yaml' ? 'text/yaml' : 'application/json'
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${testSlug}.${format}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);

        toast.success(`Test exported as ${format.toUpperCase()}`);
      }
    } catch (error) {
      console.error('Export failed:', error);
      toast.error('Export failed');
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <Button variant="outline" size="sm" className="flex items-center gap-1">
          <Download className="h-4 w-4" />
          <span>Export</span>
          <ChevronDown className="h-4 w-4 ml-1" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => handleExport('yaml')}>
          Export as YAML
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => handleExport('json')}>
          Export as JSON
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => handleExport('playwright')}>
          Export as Playwright
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

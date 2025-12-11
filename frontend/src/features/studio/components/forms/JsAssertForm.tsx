'use client';

import { useState } from 'react';
import { Input } from '@shared/ui/input';
import { Label } from '@shared/ui/label';
import { Button } from '@shared/ui/button';
import { Textarea } from '@shared/ui/textarea';
import { Checkbox } from '@shared/ui/checkbox';
import { MousePointer, Play } from 'lucide-react';
import { FormProps } from './FormTypes';

export default function JsAssertForm({
  formData,
  handleInputChange,
  handleCheckboxChange = () => {},
  handleSelectOnPage = () => {},
  onRunJs
}: FormProps) {
  const [jsResult, setJsResult] = useState<string | null>(null);
  const [jsError, setJsError] = useState<string | null>(null);
  const [jsRunning, setJsRunning] = useState(false);

  const handleRunJs = async () => {
    if (!onRunJs || !formData.code) return;

    try {
      setJsRunning(true);
      setJsResult(null);
      setJsError(null);

      const result = await onRunJs({
        code: formData.code,
        selector: formData.targetDescription || undefined,
        inBrowser: formData.inBrowser
      });

      if (result.success) {
        setJsResult(JSON.stringify(result.result, null, 2));
      } else {
        setJsError(result.error || 'Unknown error');
      }
    } catch (error) {
      setJsError(error instanceof Error ? error.message : 'Unknown error');
    } finally {
      setJsRunning(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="humanDescription">What should this step do? <span className="text-red-500">*</span></Label>
        <div className="flex mt-1">
          <Input
            id="humanDescription"
            name="humanDescription"
            value={formData.humanDescription || ''}
            onChange={handleInputChange}
            placeholder='e.g. "Assert login success"'
            className="flex-1"
          />
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex justify-between">
          <Label htmlFor="code">JavaScript Code <span className="text-red-500">*</span></Label>
          <Button
            size="sm"
            type="button"
            onClick={handleRunJs}
            disabled={jsRunning || !formData.code}
            variant="outline"
            className="flex items-center space-x-1"
          >
            <Play className="h-3 w-3" />
            <span>{jsRunning ? 'Running...' : 'Run'}</span>
          </Button>
        </div>
        <Textarea
          id="code"
          name="code"
          value={formData.code || ''}
          onChange={handleInputChange}
          placeholder="e.g. return document.querySelector('.success-message').textContent.includes('Welcome');"
          className="font-mono"
          rows={6}
          required
        />

        {jsResult && (
          <div className="p-2 bg-green-50 border border-green-200 rounded font-mono text-sm">
            <div className="text-green-800 font-semibold">Result:</div>
            <pre className="whitespace-pre-wrap">{jsResult}</pre>
          </div>
        )}

        {jsError && (
          <div className="p-2 bg-red-50 border border-red-200 rounded font-mono text-sm">
            <div className="text-red-800 font-semibold">Error:</div>
            <pre className="whitespace-pre-wrap">{jsError}</pre>
          </div>
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor="targetDescription">Execute on Element (Optional)</Label>
        <div className="flex mt-1 items-center space-x-2">
          <Input
            id="targetDescription"
            name="targetDescription"
            value={formData.targetDescription || ''}
            onChange={handleInputChange}
            placeholder="CSS selector to scope the execution"
            className="flex-1"
          />
          <Button
            size="sm"
            type="button"
            onClick={handleSelectOnPage}
            variant="outline"
            title="Pick element on page"
          >
            <MousePointer className="h-4 w-4" />
          </Button>
        </div>
        <div className="text-xs text-gray-500">
          If specified, your JavaScript will execute with &apos;this&apos; bound to the selected element
        </div>
      </div>

      <div className="pt-2">
        <div className="flex items-center space-x-2">
          <Checkbox
            id="inBrowser"
            checked={formData.inBrowser !== false}
            onCheckedChange={(checked) => handleCheckboxChange('inBrowser', checked === true)}
          />
          <Label htmlFor="inBrowser">Execute in Browser</Label>
        </div>
        <div className="text-xs text-gray-500 ml-6">
          When checked, the code runs in the browser context. Otherwise, it runs in Node.js.
        </div>
      </div>
    </div>
  );
}

'use client';

import React from 'react';
import { ScrollArea, Card } from '@/shared/ui';
import { AlertCircle, Code, FileText, Variable, MousePointer } from 'lucide-react';

interface ErrorDetailsViewerProps {
  step: {
    stepId: string;
    type: string;
    status: string;
    error?: string;
    errorDetails?: {
      type?: string;
      message?: string;
      expected?: any;
      actual?: any;
      context?: any;
      stack?: string;
      url?: string;
      timestamp?: string;
      errorId?: string;
      step?: {
        id?: string;
        type?: string;
        description?: string;
      };
    };
    assertionResult?: {
      expected?: any;
      actual?: any;
      operator?: string;
      passed?: boolean;
      type?: string;
      selector?: string;
      elementInfo?: any;
      usedFallback?: boolean;
      selectorType?: string;
    };
    elementInfo?: {
      selector?: string;
      found?: boolean;
      attributes?: Record<string, any>;
      computedStyles?: Record<string, any>;
      tag?: string;
      text?: string;
      visible?: boolean;
      enabled?: boolean;
      position?: { x: number; y: number };
      dimensions?: { width: number; height: number };
    };
    storedVars?: Record<string, any>;
  };
}

export function ErrorDetailsViewer({ step }: ErrorDetailsViewerProps) {
  if (!step.error && !step.errorDetails) {
    return (
      <div className="h-full flex items-center justify-center text-muted-foreground bg-stone-50 dark:bg-stone-900/50">
        <p>No error details available</p>
      </div>
    );
  }

  const renderJsonValue = (value: any) => {
    if (value === null || value === undefined) {
      return <span className="text-muted-foreground">null</span>;
    }

    if (typeof value === 'object') {
      return (
        <pre className="text-xs font-mono bg-stone-100 dark:bg-stone-800/50 p-3 rounded-lg overflow-x-auto">
          {JSON.stringify(value, null, 2)}
        </pre>
      );
    }

    if (typeof value === 'string') {
      return <span className="text-emerald-600 dark:text-emerald-400">&quot;{value}&quot;</span>;
    }

    if (typeof value === 'boolean') {
      return <span className="text-sky-600 dark:text-sky-400">{value.toString()}</span>;
    }

    return <span>{value.toString()}</span>;
  };

  return (
    <ScrollArea className="h-full bg-stone-50 dark:bg-stone-900/95">
      <div className="p-4 space-y-4">
        {/* Main Error Message */}
        <Card className="p-4 border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-900/20 shadow-sm">
          <div className="flex items-start gap-3">
            <AlertCircle className="h-5 w-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div className="flex-1">
              <h3 className="font-medium text-rose-900 dark:text-rose-400">Error Message</h3>
              <p className="mt-1 text-sm text-rose-800 dark:text-rose-300">{step.error || step.errorDetails?.message || 'Unknown error'}</p>
            </div>
          </div>
        </Card>

        {/* Error Type and Context */}
        {step.errorDetails?.type && (
          <Card className="p-4 bg-white dark:bg-stone-900/50 shadow-sm">
            <h4 className="font-medium mb-2 flex items-center gap-2 text-stone-900 dark:text-stone-100">
              <Code className="h-4 w-4" />
              Error Type
            </h4>
            <code className="text-sm bg-stone-100 dark:bg-stone-800 px-3 py-1 rounded-lg">
              {step.errorDetails.type}
            </code>
          </Card>
        )}

        {/* Assertion Details */}
        {(step.assertionResult || (step.errorDetails?.expected !== undefined)) && (
          <Card className="p-4 bg-white dark:bg-stone-900/50 shadow-sm">
            <h4 className="font-medium mb-3 text-stone-900 dark:text-stone-100">Assertion Details</h4>
            <div className="space-y-3">
              {(step.assertionResult?.expected !== undefined || step.errorDetails?.expected !== undefined) && (
                <div>
                  <p className="text-sm font-medium text-stone-600 dark:text-stone-400 mb-1">Expected:</p>
                  {renderJsonValue(step.assertionResult?.expected || step.errorDetails?.expected)}
                </div>
              )}
              {(step.assertionResult?.actual !== undefined || step.errorDetails?.actual !== undefined) && (
                <div>
                  <p className="text-sm font-medium text-stone-600 dark:text-stone-400 mb-1">Actual:</p>
                  {renderJsonValue(step.assertionResult?.actual || step.errorDetails?.actual)}
                </div>
              )}
              {step.assertionResult?.operator && (
                <div>
                  <p className="text-sm font-medium text-stone-600 dark:text-stone-400 mb-1">Operator:</p>
                  <code className="text-sm bg-stone-100 dark:bg-stone-800 px-3 py-1 rounded-lg">
                    {step.assertionResult.operator}
                  </code>
                </div>
              )}
            </div>
          </Card>
        )}

        {/* Element Information */}
        {step.elementInfo && (
          <Card className="p-4 bg-white dark:bg-stone-900/50 shadow-sm">
            <h4 className="font-medium mb-3 flex items-center gap-2 text-stone-900 dark:text-stone-100">
              <MousePointer className="h-4 w-4" />
              Element Information
            </h4>
            <div className="space-y-3">
              {step.elementInfo.selector && (
                <div>
                  <p className="text-sm font-medium text-stone-600 dark:text-stone-400 mb-1">Selector:</p>
                  <code className="text-sm bg-stone-100 dark:bg-stone-800 px-3 py-1 rounded-lg block overflow-x-auto">
                    {step.elementInfo.selector}
                  </code>
                </div>
              )}
              {step.elementInfo.found !== undefined && (
                <div className="flex items-center gap-2">
                  <p className="text-sm font-medium text-stone-600 dark:text-stone-400">Found:</p>
                  <span className={`font-medium ${step.elementInfo.found ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                    {step.elementInfo.found ? '✓ Yes' : '✗ No'}
                  </span>
                </div>
              )}
              {step.elementInfo.tag && (
                <div className="flex items-center gap-2">
                  <p className="text-sm font-medium text-stone-600 dark:text-stone-400">Element Type:</p>
                  <code className="text-sm bg-stone-100 dark:bg-stone-800 px-2 py-0.5 rounded">{`<${step.elementInfo.tag}>`}</code>
                </div>
              )}
              {step.elementInfo.text && (
                <div>
                  <p className="text-sm font-medium text-stone-600 dark:text-stone-400 mb-1">Text Content:</p>
                  <p className="text-sm text-stone-700 dark:text-stone-300 bg-stone-100 dark:bg-stone-800 p-2 rounded">
                    &quot;{step.elementInfo.text}&quot;
                  </p>
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                {step.elementInfo.visible !== undefined && (
                  <div>
                    <p className="text-sm font-medium text-stone-600 dark:text-stone-400">Visible:</p>
                    <span className={`text-sm ${step.elementInfo.visible ? 'text-emerald-600 dark:text-emerald-400' : 'text-stone-500'}`}>
                      {step.elementInfo.visible ? 'Yes' : 'No'}
                    </span>
                  </div>
                )}
                {step.elementInfo.enabled !== undefined && (
                  <div>
                    <p className="text-sm font-medium text-stone-600 dark:text-stone-400">Enabled:</p>
                    <span className={`text-sm ${step.elementInfo.enabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-stone-500'}`}>
                      {step.elementInfo.enabled ? 'Yes' : 'No'}
                    </span>
                  </div>
                )}
              </div>
              {step.elementInfo.position && (
                <div className="flex items-center gap-4">
                  <div>
                    <p className="text-sm font-medium text-stone-600 dark:text-stone-400">Position:</p>
                    <span className="text-sm text-stone-700 dark:text-stone-300">
                      X: {step.elementInfo.position.x}, Y: {step.elementInfo.position.y}
                    </span>
                  </div>
                  {step.elementInfo.dimensions && (
                    <div>
                      <p className="text-sm font-medium text-stone-600 dark:text-stone-400">Size:</p>
                      <span className="text-sm text-stone-700 dark:text-stone-300">
                        {step.elementInfo.dimensions.width} × {step.elementInfo.dimensions.height}
                      </span>
                    </div>
                  )}
                </div>
              )}
              {step.elementInfo.attributes && (
                <div>
                  <p className="text-sm font-medium text-stone-600 dark:text-stone-400 mb-1">Attributes:</p>
                  {renderJsonValue(step.elementInfo.attributes)}
                </div>
              )}
            </div>
          </Card>
        )}

        {/* Additional Context */}
        {step.errorDetails?.context && (
          <Card className="p-4 bg-white dark:bg-stone-900/50 shadow-sm">
            <h4 className="font-medium mb-3 flex items-center gap-2 text-stone-900 dark:text-stone-100">
              <FileText className="h-4 w-4" />
              Additional Context
            </h4>
            <div className="space-y-2">
              {step.errorDetails.context.selector !== undefined && (
                <div>
                  <p className="text-sm font-medium text-stone-600 dark:text-stone-400 mb-1">Selector Used:</p>
                  <code className="text-sm bg-stone-100 dark:bg-stone-800 px-3 py-1 rounded-lg block overflow-x-auto">
                    {step.errorDetails.context.selector || '(empty)'}
                  </code>
                </div>
              )}
              {step.errorDetails.context.suggestion && (
                <div className="mt-3 p-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-lg">
                  <p className="text-sm font-medium text-amber-800 dark:text-amber-200 mb-1">💡 Suggestion:</p>
                  <p className="text-sm text-amber-700 dark:text-amber-300">{step.errorDetails.context.suggestion}</p>
                </div>
              )}
              {step.errorDetails.context.pageUrl && (
                <div>
                  <p className="text-sm font-medium text-stone-600 dark:text-stone-400 mb-1">Page URL:</p>
                  <a
                    href={step.errorDetails.context.pageUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sm text-sky-600 dark:text-sky-400 hover:underline"
                  >
                    {step.errorDetails.context.pageUrl}
                  </a>
                </div>
              )}
              {step.errorDetails.context.triedFallback !== undefined && (
                <div>
                  <p className="text-sm font-medium text-stone-600 dark:text-stone-400 mb-1">Fallback Attempted:</p>
                  <span className={step.errorDetails.context.triedFallback ? 'text-emerald-600 dark:text-emerald-400' : 'text-stone-600 dark:text-stone-400'}>
                    {step.errorDetails.context.triedFallback ? 'Yes' : 'No'}
                  </span>
                </div>
              )}
              {/* Render any other context properties */}
              {Object.entries(step.errorDetails.context).filter(([key]) =>
                !['selector', 'suggestion', 'pageUrl', 'triedFallback'].includes(key)
              ).map(([key, value]) => (
                <div key={key}>
                  <p className="text-sm font-medium text-stone-600 dark:text-stone-400 mb-1">{key}:</p>
                  {renderJsonValue(value)}
                </div>
              ))}
            </div>
          </Card>
        )}

        {/* Stack Trace */}
        {step.errorDetails?.stack && (
          <Card className="p-4 bg-white dark:bg-stone-900/50 shadow-sm">
            <h4 className="font-medium mb-3 text-stone-900 dark:text-stone-100">Stack Trace</h4>
            <pre className="text-xs font-mono bg-stone-100 dark:bg-stone-800/50 p-3 rounded-lg overflow-x-auto text-stone-700 dark:text-stone-300">
              {step.errorDetails.stack}
            </pre>
          </Card>
        )}

        {/* Stored Variables */}
        {step.storedVars && Object.keys(step.storedVars).length > 0 && (
          <Card className="p-4 bg-white dark:bg-stone-900/50 shadow-sm">
            <h4 className="font-medium mb-3 flex items-center gap-2 text-stone-900 dark:text-stone-100">
              <Variable className="h-4 w-4" />
              Variables at Step
            </h4>
            <div className="space-y-2">
              {Object.entries(step.storedVars).map(([key, value]) => (
                <div key={key} className="flex items-start gap-2">
                  <code className="text-sm font-medium text-purple-600 dark:text-purple-400">{`{{${key}}}`}</code>
                  <span className="text-sm text-stone-600 dark:text-stone-400">=</span>
                  <div className="flex-1">{renderJsonValue(value)}</div>
                </div>
              ))}
            </div>
          </Card>
        )}

        {/* Metadata */}
        {(step.errorDetails?.url || step.errorDetails?.timestamp || step.errorDetails?.errorId) && (
          <Card className="p-4 bg-stone-100 dark:bg-stone-800/50 shadow-sm">
            <div className="space-y-2 text-sm">
              {step.errorDetails.errorId && (
                <div className="flex gap-2">
                  <span className="font-medium text-stone-600 dark:text-stone-400">Error ID:</span>
                  <code className="text-xs text-stone-700 dark:text-stone-300">{step.errorDetails.errorId}</code>
                </div>
              )}
              {step.errorDetails.url && (
                <div className="flex gap-2">
                  <span className="font-medium text-stone-600 dark:text-stone-400">URL:</span>
                  <a
                    href={step.errorDetails.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sky-600 dark:text-sky-400 hover:underline truncate"
                  >
                    {step.errorDetails.url}
                  </a>
                </div>
              )}
              {step.errorDetails.timestamp && (
                <div className="flex gap-2">
                  <span className="font-medium text-stone-600 dark:text-stone-400">Timestamp:</span>
                  <span className="text-stone-800 dark:text-stone-200">{new Date(step.errorDetails.timestamp).toLocaleString()}</span>
                </div>
              )}
            </div>
          </Card>
        )}
      </div>
    </ScrollArea>
  );
}

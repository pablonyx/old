'use client';

import { AlertTriangle,Info, Copy, ChevronDown, ChevronRight } from 'lucide-react';
import { useState } from 'react';

interface ErrorDetails {
  type?: string;
  message?: string;
  context?: Record<string, any>;
  suggestion?: string;
  errorId?: string;
  timestamp?: string;
  url?: string;
  step?: {
    id: string;
    type: string;
    description: string;
  };
}

interface AssertionResult {
  type?: string;
  passed?: boolean;
  expected?: any;
  actual?: any;
  selector?: string;
  elementInfo?: Record<string, any>;
}

interface ErrorEvent {
  ts: string;
  level: string;
  message: string;
  data?: any;
  event?: string;
  status?: string;
  error?: string;
  errorDetails?: ErrorDetails;
  assertionResult?: AssertionResult;
  elementInfo?: Record<string, any>;
  actionId?: string;
}

interface ErrorsPaneProps {
  errors: ErrorEvent[];
}

export function ErrorsPane({ errors }: ErrorsPaneProps) {
  const [expandedErrors, setExpandedErrors] = useState<Set<string>>(new Set());

  const toggleExpanded = (errorId: string) => {
    setExpandedErrors(prev => {
      const newSet = new Set(prev);
      if (newSet.has(errorId)) {
        newSet.delete(errorId);
      } else {
        newSet.add(errorId);
      }
      return newSet;
    });
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
  };

  const formatTimestamp = (ts: string) => {
    try {
      return new Date(ts).toLocaleTimeString();
    } catch {
      return ts;
    }
  };

  if (errors.length === 0) {
    return (
      <div className="flex items-center justify-center h-full text-gray-500">
        <div className="text-center">
          <AlertTriangle className="w-8 h-8 mx-auto mb-2 opacity-50" />
          <p>No errors detected</p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 space-y-3">
      {errors.map((error, index) => {
        const errorId = error.errorDetails?.errorId || error.actionId || `error-${index}`;
        const isExpanded = expandedErrors.has(errorId);

        return (
          <div key={errorId} className="border border-red-200 rounded-lg bg-red-50">
            {/* Error Header */}
            <div
              className="p-3 cursor-pointer hover:bg-red-100 transition-colors"
              onClick={() => toggleExpanded(errorId)}
            >
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-red-600 mt-0.5 flex-shrink-0" />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <h4 className="font-medium text-red-900 truncate">
                      {error.errorDetails?.type || 'Error'}
                    </h4>
                    <span className="text-xs text-red-600 bg-red-200 px-2 py-0.5 rounded">
                      {formatTimestamp(error.ts)}
                    </span>
                  </div>
                  <p className="text-sm text-red-800 line-clamp-2">
                    {error.error || error.message || 'Unknown error occurred'}
                  </p>
                  {error.errorDetails?.step && (
                    <p className="text-xs text-red-600 mt-1">
                      Step: {error.errorDetails.step.type} - {error.errorDetails.step.description}
                    </p>
                  )}
                </div>
                <button className="text-red-600 hover:text-red-800">
                  {isExpanded ? (
                    <ChevronDown className="w-4 h-4" />
                  ) : (
                    <ChevronRight className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {/* Expanded Error Details */}
            {isExpanded && (
              <div className="border-t border-red-200 p-3 bg-white">
                <div className="space-y-4">

                  {/* Error Message */}
                  <div>
                    <h5 className="font-medium text-gray-900 mb-2">Error Details</h5>
                    <div className="bg-gray-50 p-3 rounded border text-sm font-mono">
                      {error.error || error.message}
                    </div>
                  </div>

                  {/* Suggestion */}
                  {error.errorDetails?.suggestion && (
                    <div>
                      <h5 className="font-medium text-gray-900 mb-2 flex items-center gap-1">
                        <Info className="w-4 h-4 text-blue-600" />
                        Suggestion
                      </h5>
                      <div className="bg-blue-50 border border-blue-200 p-3 rounded text-sm text-blue-800">
                        {error.errorDetails.suggestion}
                      </div>
                    </div>
                  )}

                  {/* Assertion Results */}
                  {error.assertionResult && (
                    <div>
                      <h5 className="font-medium text-gray-900 mb-2">Assertion Details</h5>
                      <div className="bg-gray-50 border p-3 rounded text-sm">
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <span className="font-medium text-gray-700">Expected:</span>
                            <div className="mt-1 font-mono text-xs bg-white p-2 rounded border">
                              {JSON.stringify(error.assertionResult.expected, null, 2)}
                            </div>
                          </div>
                          <div>
                            <span className="font-medium text-gray-700">Actual:</span>
                            <div className="mt-1 font-mono text-xs bg-white p-2 rounded border">
                              {JSON.stringify(error.assertionResult.actual, null, 2)}
                            </div>
                          </div>
                        </div>
                        {error.assertionResult.selector && (
                          <div className="mt-3">
                            <span className="font-medium text-gray-700">Selector:</span>
                            <div className="mt-1 font-mono text-xs bg-white p-2 rounded border">
                              {error.assertionResult.selector}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Element Info */}
                  {(error.elementInfo || error.assertionResult?.elementInfo) && (
                    <div>
                      <h5 className="font-medium text-gray-900 mb-2">Element Context</h5>
                      <div className="bg-gray-50 border p-3 rounded text-sm">
                        <pre className="text-xs overflow-x-auto">
                          {JSON.stringify(error.elementInfo || error.assertionResult?.elementInfo, null, 2)}
                        </pre>
                      </div>
                    </div>
                  )}

                  {/* Error Context */}
                  {error.errorDetails?.context && (
                    <div>
                      <h5 className="font-medium text-gray-900 mb-2">Additional Context</h5>
                      <div className="bg-gray-50 border p-3 rounded text-sm">
                        <pre className="text-xs overflow-x-auto">
                          {JSON.stringify(error.errorDetails.context, null, 2)}
                        </pre>
                      </div>
                    </div>
                  )}

                  {/* Actions */}
                  <div className="flex gap-2 pt-2 border-t">
                    <button
                      onClick={() => copyToClipboard(JSON.stringify(error, null, 2))}
                      className="inline-flex items-center gap-1 px-3 py-1 bg-gray-100 hover:bg-gray-200 text-gray-700 text-sm rounded transition-colors"
                    >
                      <Copy className="w-3 h-3" />
                      Copy Error Details
                    </button>
                    {error.errorDetails?.url && (
                      <a
                        href={error.errorDetails.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-3 py-1 bg-blue-100 hover:bg-blue-200 text-blue-700 text-sm rounded transition-colors"
                      >
                        View Page
                      </a>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

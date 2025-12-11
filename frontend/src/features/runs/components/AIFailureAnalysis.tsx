'use client';

import React from 'react';
import {
  AlertTriangle,
  RefreshCw,
  Lightbulb,
  Code,
} from 'lucide-react';
import type { AIFailureAnalysis } from '@/types/ai-failure-analysis';

interface AIFailureAnalysisProps {
  analysis: AIFailureAnalysis;
}

export function AIFailureAnalysisComponent({ analysis }: AIFailureAnalysisProps) {
  return (
    <div className="space-y-6">
      {/* Confidence indicator */}
      <div className="flex items-center justify-between">
        <span className="text-sm text-gray-500">Analysis Confidence</span>
        <span className="text-sm font-medium text-gray-900 capitalize">
          {analysis.confidence}
        </span>
      </div>

      {/* Root Cause */}
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-gray-400" />
          <h4 className="text-sm font-medium text-gray-900">Root Cause</h4>
        </div>
        <p className="text-sm text-gray-600 leading-relaxed pl-6">
          {analysis.root_cause}
        </p>
      </div>

      {/* Test Stability */}
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <RefreshCw className="h-4 w-4 text-gray-400" />
          <h4 className="text-sm font-medium text-gray-900">Test Stability</h4>
        </div>
        <p className="text-sm text-gray-600 pl-6">
          {analysis.is_flaky ? 'Likely flaky test' : 'Legitimate failure'}
        </p>
      </div>

      {/* Suggested Fixes */}
      {analysis.suggested_fixes.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Lightbulb className="h-4 w-4 text-gray-400" />
            <h4 className="text-sm font-medium text-gray-900">Suggested Fixes</h4>
          </div>
          <ul className="space-y-2 pl-6">
            {analysis.suggested_fixes.map((fix, index) => (
              <li key={index} className="text-sm text-gray-600">
                • {fix}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Selector Improvements */}
      {analysis.selector_improvements && (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Code className="h-4 w-4 text-gray-400" />
            <h4 className="text-sm font-medium text-gray-900">Better Selector</h4>
          </div>
          <div className="pl-6">
            <code className="text-xs text-gray-600 font-mono break-all">
              {analysis.selector_improvements}
            </code>
          </div>
        </div>
      )}

      {/* Flaky Test Info */}
      {analysis.is_flaky && (
        <div className="pt-4 border-t border-gray-100">
          <p className="text-xs text-gray-500 leading-relaxed">
            This test may fail intermittently due to timing issues, network conditions, or environmental factors. Consider adding wait conditions or making the test more resilient.
          </p>
        </div>
      )}
    </div>
  );
}

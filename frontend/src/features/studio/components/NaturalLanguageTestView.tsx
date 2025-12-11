'use client';

import { FileText, Play, ChevronRight, AlertCircle } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Card } from '@/shared/ui/card';

interface NaturalLanguageTestViewProps {
  description: string;
  onRunTest?: () => void;
  executionState: 'idle' | 'running' | 'completed' | 'failed';
}

export default function NaturalLanguageTestView({
  description,
  onRunTest,
  executionState
}: NaturalLanguageTestViewProps) {
  const isRunning = executionState === 'running';

  return (
    <div className="w-150 h-full bg-gray-50 border-r border-gray-200 flex flex-col">
      {/* Header */}
      <div className="px-6 py-4 bg-white border-b border-gray-200">
        <div className="flex items-center gap-3">
          <FileText className="h-5 w-5 text-gray-500" />
          <div>
            <h3 className="font-semibold text-gray-900">Natural Language Test</h3>
            <p className="text-sm text-gray-500 mt-0.5">AI-powered test execution</p>
          </div>
        </div>
      </div>

      {/* Test Description */}
      <div className="flex-1 p-6 overflow-y-auto">
        <Card className="p-6 bg-white">
          <div className="mb-4">
            <h4 className="text-sm font-medium text-gray-700 mb-2">Test Behavior</h4>
            <p className="text-gray-900 whitespace-pre-wrap">{description}</p>
          </div>

          <div className="mt-6 pt-6 border-t border-gray-200">
            <div className="bg-blue-50 p-4 rounded-lg">
              <div className="flex items-start gap-3">
                <AlertCircle className="h-5 w-5 text-blue-600 flex-shrink-0 mt-0.5" />
                <div className="text-sm text-blue-900">
                  <p className="font-medium mb-1">How Natural Language Tests Work</p>
                  <p className="text-blue-800">
                    This test uses AI to interpret the behavior description above and execute the appropriate browser actions in real-time.
                    The AI agent will navigate, click, type, and verify based on your instructions.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </Card>
      </div>

      {/* Run Button */}
      <div className="p-6 bg-white border-t border-gray-200">
        <Button
          onClick={onRunTest}
          disabled={isRunning}
          className="w-full"
          size="lg"
        >
          {isRunning ? (
            <>
              <div className="animate-spin h-4 w-4 border-2 border-white border-t-transparent rounded-full mr-2" />
              Running Test...
            </>
          ) : (
            <>
              <Play className="h-4 w-4 mr-2" />
              Run Natural Language Test
              <ChevronRight className="h-4 w-4 ml-auto" />
            </>
          )}
        </Button>
      </div>
    </div>
  );
}

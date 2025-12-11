'use client';

import { Dialog, DialogContent, DialogHeader, DialogTitle, Button, Badge } from '@/shared/ui';
import { CheckCircle, AlertCircle, Zap } from 'lucide-react';

interface NaturalLanguageCompilationModalProps {
  isOpen: boolean;
  onClose: () => void;
  step: any;
  compilationResult: any;
  onApprove: () => void;
  onRecompile: () => void;
}

export default function NaturalLanguageCompilationModal({
  isOpen,
  onClose,
  step,
  compilationResult,
  onApprove,
  onRecompile
}: NaturalLanguageCompilationModalProps) {

  const { suggestion, alternatives, cached } = compilationResult;



  const getConfidenceBadge = (confidence: number) => {
    if (confidence >= 0.8) return 'bg-green-100 text-green-800';
    if (confidence >= 0.6) return 'bg-yellow-100 text-yellow-800';
    return 'bg-red-100 text-red-800';
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Zap className="h-5 w-5" />
            AI Step Compilation
            {cached && (
              <Badge variant="secondary" className="ml-2">
                Cached
              </Badge>
            )}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-6">
          {/* Original Description */}
          <div>
            <h3 className="font-medium text-sm text-gray-700 mb-2">Natural Language:</h3>
            <div className="bg-gray-50 p-3 rounded-md">
              <p className="text-sm">{step.payload.description}</p>
            </div>
          </div>

          {/* Main Suggestion */}
          <div>
            <h3 className="font-medium text-sm text-gray-700 mb-3">AI Suggestion:</h3>
            <div className="border rounded-lg p-4 bg-white">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Badge variant="outline">{suggestion.stepType}</Badge>
                  <Badge className={getConfidenceBadge(suggestion.confidence)}>
                    {Math.round(suggestion.confidence * 100)}% confidence
                  </Badge>
                </div>
                <CheckCircle className="h-5 w-5 text-green-600" />
              </div>

              <div className="space-y-2">
                {suggestion.selector && (
                  <div>
                    <span className="text-xs text-gray-500">Selector:</span>
                    <code className="ml-2 text-xs bg-gray-100 px-1 py-0.5 rounded">
                      {suggestion.selector}
                    </code>
                  </div>
                )}

                <div>
                  <span className="text-xs text-gray-500">Configuration:</span>
                  <pre className="mt-1 text-xs bg-gray-100 p-2 rounded overflow-x-auto">
                    {JSON.stringify(suggestion.payload, null, 2)}
                  </pre>
                </div>

                <div>
                  <span className="text-xs text-gray-500">Reasoning:</span>
                  <p className="text-xs text-gray-700 mt-1">{suggestion.reasoning}</p>
                </div>
              </div>
            </div>
          </div>

          {/* Alternative Suggestions */}
          {alternatives && alternatives.length > 0 && (
            <div>
              <h3 className="font-medium text-sm text-gray-700 mb-3">Alternative Suggestions:</h3>
              <div className="space-y-2">
                {alternatives.map((alt: any, index: number) => (
                  <div key={index} className="border rounded-lg p-3 bg-gray-50">
                    <div className="flex items-center gap-2 mb-2">
                      <Badge variant="outline" className="text-xs">{alt.stepType}</Badge>
                      <Badge className={`text-xs ${getConfidenceBadge(alt.confidence)}`}>
                        {Math.round(alt.confidence * 100)}%
                      </Badge>
                    </div>
                    <p className="text-xs text-gray-600">{alt.reasoning}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Warning for low confidence */}
          {suggestion.confidence < 0.6 && (
            <div className="flex items-center gap-2 p-3 bg-yellow-50 border border-yellow-200 rounded-md">
              <AlertCircle className="h-4 w-4 text-yellow-600" />
              <div className="text-sm">
                <p className="font-medium text-yellow-800">Low Confidence Warning</p>
                <p className="text-yellow-700">
                  The AI has low confidence in this suggestion. Please review carefully or try rephrasing your description.
                </p>
              </div>
            </div>
          )}

          {/* Actions */}
          <div className="flex justify-end gap-3 pt-4 border-t">
            <Button variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="outline" onClick={onRecompile}>
              Try Again
            </Button>
            <Button onClick={onApprove} className="bg-blue-600 hover:bg-blue-700">
              Approve & Cache
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

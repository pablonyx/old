import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, CheckCircle, Clock, Loader2, MessageSquare, Sparkles, X } from 'lucide-react';
import { Button } from '@shared/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@shared/ui/dialog';
import { Input } from '@shared/ui/input';
import { listDraftTests, promoteDraft, deleteDraft, answerClarification, type DraftTest } from '@/features/ai/api';
import { useDraftWebSocket } from '@/features/ai/hooks/useDraftWebSocket';

interface ProvisionalTestsPanelProps {
  suiteId: number;
  onTestPromoted?: () => void;
}

interface DraftTestCardProps {
  draft: DraftTest;
  onPromote: (jobId: string) => void;
  onDiscard: (jobId: string) => void;
  onAnswerClarification: (jobId: string, answer: string) => void;
}

function DraftTestCard({ draft, onPromote, onDiscard, onAnswerClarification }: DraftTestCardProps) {
  const [showClarificationDialog, setShowClarificationDialog] = useState(false);
  const [clarificationAnswer, setClarificationAnswer] = useState('');

  // Connect to read-only WebSocket for live updates
  const { events } = useDraftWebSocket(draft.job_id);

  const getStatusIcon = () => {
    switch (draft.status) {
      case 'pending':
        return <Clock className="h-3 w-3 text-gray-400" />;
      case 'generating':
        return <Loader2 className="h-3 w-3 text-gray-600 animate-spin" />;
      case 'waiting_clarification':
        return <MessageSquare className="h-3 w-3 text-gray-600" />;
      case 'completed':
        return <CheckCircle className="h-3 w-3 text-gray-600" />;
      case 'failed':
        return <X className="h-3 w-3 text-gray-400" />;
      default:
        return null;
    }
  };

  const handleAnswerClarification = () => {
    if (clarificationAnswer.trim()) {
      onAnswerClarification(draft.job_id, clarificationAnswer);
      setShowClarificationDialog(false);
      setClarificationAnswer('');
    }
  };

  // Get the latest status message
  const latestEvent = events.filter(e => e.event !== 'agent_reasoning').slice(-1)[0];

  return (
    <>
      <div className="group relative bg-white border border-gray-100 rounded-md p-3 hover:border-gray-200 transition-all duration-200">
        <div className="flex items-start gap-3">
          {/* Status Icon */}
          <div className="mt-0.5">
            {getStatusIcon()}
          </div>

          {/* Content */}
          <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between gap-2">
              <div className="flex-1">
                <p className="text-sm text-gray-900 line-clamp-1">
                  {draft.goal}
                </p>
                <p className="text-xs text-gray-400 mt-0.5">
                  {new Date(draft.created_at).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit'
                  })}
                </p>
              </div>

              {/* Actions */}
              <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                {draft.status === 'completed' && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => onPromote(draft.job_id)}
                    className="h-7 px-2 text-xs font-normal"
                  >
                    Promote
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => onDiscard(draft.job_id)}
                  className="h-7 w-7 p-0 hover:bg-gray-100"
                >
                  <X className="h-3 w-3" />
                </Button>
              </div>
            </div>

            {/* Status line */}
            {draft.status === 'generating' && latestEvent && (
              <p className="text-xs text-gray-500 mt-1 line-clamp-1">
                {latestEvent.message}
              </p>
            )}

            {/* Error */}
            {draft.error_message && (
              <p className="text-xs text-gray-500 mt-1">
                Error: {draft.error_message}
              </p>
            )}

            {/* Clarification needed */}
            {draft.clarification_question && (
              <div className="mt-2 pt-2 border-t border-gray-100">
                <p className="text-xs text-gray-600 mb-1.5">
                  {draft.clarification_question}
                </p>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setShowClarificationDialog(true)}
                  className="h-6 px-2 text-xs font-normal"
                >
                  Answer
                </Button>
              </div>
            )}

            {/* Test preview for completed */}
            {draft.status === 'completed' && draft.test_yaml && (
              <p className="text-xs text-gray-500 mt-1">
                {draft.test_yaml.split('\n').filter(l => l.trim().startsWith('- type:')).length} steps
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Clarification Dialog */}
      <Dialog open={showClarificationDialog} onOpenChange={setShowClarificationDialog}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base">Answer question</DialogTitle>
            <DialogDescription className="text-sm">
              {draft.clarification_question}
            </DialogDescription>
          </DialogHeader>
          <div className="py-3">
            <Input
              value={clarificationAnswer}
              onChange={(e) => setClarificationAnswer(e.target.value)}
              placeholder="Type your answer..."
              className="text-sm"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleAnswerClarification();
                }
              }}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setShowClarificationDialog(false)}
              size="sm"
            >
              Cancel
            </Button>
            <Button
              onClick={handleAnswerClarification}
              disabled={!clarificationAnswer.trim()}
              size="sm"
            >
              Send
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function ProvisionalTestsPanel({ suiteId, onTestPromoted }: ProvisionalTestsPanelProps) {
  const router = useRouter();
  const [drafts, setDrafts] = useState<DraftTest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Load drafts on mount and periodically
  useEffect(() => {
    const loadDrafts = async () => {
      try {
        const draftList = await listDraftTests({ suite_id: suiteId });
        setDrafts(draftList.filter(d => d.status !== 'promoted'));
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load drafts');
      } finally {
        setLoading(false);
      }
    };

    loadDrafts();

    // Refresh every 5 seconds
    const interval = setInterval(loadDrafts, 5000);
    return () => clearInterval(interval);
  }, [suiteId]);

  const handlePromote = async (jobId: string) => {
    try {
      const result = await promoteDraft(jobId);
      // Remove from drafts list
      setDrafts(prev => prev.filter(d => d.job_id !== jobId));
      // Navigate to the new test
      router.push(`/studio/${result.slug}`);
      onTestPromoted?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to promote draft');
    }
  };

  const handleDiscard = async (jobId: string) => {
    try {
      await deleteDraft(jobId);
      // Remove from drafts list
      setDrafts(prev => prev.filter(d => d.job_id !== jobId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to discard draft');
    }
  };

  const handleAnswerClarification = async (jobId: string, answer: string) => {
    try {
      await answerClarification(jobId, answer);
      // Update draft status locally
      setDrafts(prev => prev.map(d =>
        d.job_id === jobId
          ? { ...d, status: 'generating', clarification_question: null }
          : d
      ));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send answer');
    }
  };

  if (loading && drafts.length === 0) {
    return (
      <div className="flex items-center justify-center py-8">
        <Loader2 className="h-4 w-4 animate-spin text-gray-400" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-md bg-gray-50 p-3">
        <p className="text-sm text-gray-600 flex items-center gap-2">
          <AlertCircle className="h-3.5 w-3.5" />
          {error}
        </p>
      </div>
    );
  }

  if (drafts.length === 0) {
    return (
      <div className="text-center py-8">
        <div className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-gray-50 mb-2">
          <Sparkles className="h-5 w-5 text-gray-400" />
        </div>
        <p className="text-sm text-gray-600">No provisional tests</p>
        <p className="text-xs text-gray-400 mt-0.5">
          AI-generated tests will appear here
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between px-1">
        <h3 className="text-sm font-medium text-gray-900">
          Provisional Tests
        </h3>
        <span className="text-xs text-gray-500">
          {drafts.length}
        </span>
      </div>

      <div className="space-y-2">
        {drafts.map((draft) => (
          <DraftTestCard
            key={draft.job_id}
            draft={draft}
            onPromote={handlePromote}
            onDiscard={handleDiscard}
            onAnswerClarification={handleAnswerClarification}
          />
        ))}
      </div>
    </div>
  );
}

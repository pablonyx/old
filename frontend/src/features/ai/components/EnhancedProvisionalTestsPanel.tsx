'use client';

import { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'next/navigation';
import { DraftDetailsModal } from './DraftDetailsModal';
import { LiveGenerationView } from './LiveGenerationView';
import { CleanDraftCard } from './CleanDraftCard';
import {
  Loader2,
  Sparkles,
} from 'lucide-react';
import { DraftTest, listDraftTests, generateTestWithAI } from '@/features/ai/api';
import { http as api } from '@/shared/api/client';
import { getDemoFlow, generateDemoTest } from '@/features/qa/demo/demoApi';
import { DEMO_MODE } from '@/lib/constants';


interface EnhancedProvisionalTestsPanelProps {
  suiteId: number;
  onPromoteDraft: (jobId: string) => void;
  onDiscardDraft: (jobId: string) => void;
  onEditDraft?: (draft: DraftTest) => void;
}

export function EnhancedProvisionalTestsPanel({
  suiteId,
  onPromoteDraft,
  onDiscardDraft,
  onEditDraft,
}: EnhancedProvisionalTestsPanelProps) {
  const [drafts, setDrafts] = useState<DraftTest[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedDraft, setSelectedDraft] = useState<DraftTest | null>(null);
  const [liveGenerationDraft, setLiveGenerationDraft] = useState<DraftTest | null>(null);
  const searchParams = useSearchParams();
  const [processedFlowId, setProcessedFlowId] = useState<string | null>(null);

  const fetchDrafts = useCallback(async () => {
    try {
      const data = await listDraftTests({ suite_id: suiteId });
      setDrafts(data.filter(d => d.status !== 'promoted'));
    } catch (error) {
      console.error('Failed to fetch drafts:', error);
    } finally {
      setLoading(false);
    }
  }, [suiteId]);

  useEffect(() => {
    fetchDrafts();
    // Refresh periodically to catch status updates
    const interval = setInterval(fetchDrafts, 5000);
    return () => clearInterval(interval);
  }, [fetchDrafts]);

  // Handle flow generation from URL params
  useEffect(() => {
    const flowId = searchParams.get('generateFlow');
    if (flowId && flowId !== processedFlowId) {
      setProcessedFlowId(flowId);

      // Generate test from flow
      (async () => {
        try {
          if (DEMO_MODE) {
            // Show generation in progress
            const flow = await getDemoFlow(flowId);
            setLiveGenerationDraft({
              id: Date.now(),
              job_id: `demo-${flowId}`,
              goal: flow?.title || 'Generating...',
              base_url: null,
              status: 'generating',
              error_message: null,
              clarification_question: null,
              test_yaml: null,
              test_json: undefined,
              agent_trace: null,
              suite_id: suiteId,
              created_by_id: 1,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
              duration_ms: undefined,
            });

            // Generate demo test with delay
            const demoTest = await generateDemoTest(flowId, suiteId);
            if (demoTest) {
              setDrafts(prev => [...prev, demoTest]);
              setLiveGenerationDraft(null);
            }
          } else {
            // First, fetch the flow details
            const flowResponse = await api.get(`/api/v1/user-qa/flows/${flowId}`);
            const flow = flowResponse.data;

            // Generate a test from the flow
            const result = await generateTestWithAI({
              goal: flow.title || 'Test generated from discovered flow',
              base_url: window.location.origin,
              suite_id: suiteId,
              start_from_logged_in_state: false,
            });

            // Show the live generation view
            setLiveGenerationDraft({
              id: Date.now(),
              job_id: result.job_id,
              goal: flow.title || 'Generated Test',
              base_url: window.location.origin,
              status: 'generating',
              error_message: null,
              clarification_question: null,
              test_yaml: null,
              test_json: undefined,
              agent_trace: null,
              suite_id: suiteId,
              created_by_id: 1,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            });

            // Refresh drafts to include the new one
            fetchDrafts();
          }
        } catch (error) {
          console.error('Failed to generate test from flow:', error);
        }
      })();

      // Clear the URL param
      const newParams = new URLSearchParams(searchParams);
      newParams.delete('generateFlow');
      window.history.replaceState({}, '', `${window.location.pathname}?${newParams.toString()}`);
    }
  }, [processedFlowId, suiteId, fetchDrafts, searchParams]);

  // Handle viewing draft details
  const handleViewDetails = useCallback((draft: DraftTest) => {
    if (draft.status === 'generating') {
      setLiveGenerationDraft(draft);
    } else {
      setSelectedDraft(draft);
    }
  }, []);

  // Handle generation complete
  const handleGenerationComplete = useCallback(() => {
    setLiveGenerationDraft(null);
    fetchDrafts();
  }, [fetchDrafts]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <Loader2 className="h-5 w-5 animate-spin text-gray-400" />
      </div>
    );
  }

  if (drafts.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 text-center">
        <div className="p-3 bg-gray-100 rounded-full mb-4">
          <Sparkles className="h-6 w-6 text-gray-600" />
        </div>
        <h3 className="text-base font-medium mb-1">No AI-generated tests yet</h3>
        <p className="text-sm text-gray-500 max-w-md">
          Use &quot;Generate with AI&quot; to create tests by describing what you want to test
        </p>
      </div>
    );
  }

  return (
    <>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {drafts.map((draft) => (
          <CleanDraftCard
            key={draft.job_id}
            draft={draft}
            onPromote={onPromoteDraft}
            onDiscard={onDiscardDraft}
            onEdit={onEditDraft}
            onViewDetails={handleViewDetails}
          />
        ))}
      </div>

      {/* Draft Details Modal */}
      <DraftDetailsModal
        draft={selectedDraft}
        isOpen={!!selectedDraft}
        onClose={() => setSelectedDraft(null)}
        onPromote={onPromoteDraft}
        onEdit={onEditDraft}
      />

      {/* Live Generation View */}
      {liveGenerationDraft && (
        <div className="fixed inset-0 z-50 bg-black/50">
          <div className="fixed inset-4 md:inset-8 max-w-xl mx-auto bg-white rounded-lg shadow-xl flex flex-col overflow-hidden">
            <LiveGenerationView
              jobId={liveGenerationDraft.job_id}
              goal={liveGenerationDraft.goal}
              onClose={() => setLiveGenerationDraft(null)}
              onComplete={handleGenerationComplete}
            />
          </div>
        </div>
      )}
    </>
  );
}

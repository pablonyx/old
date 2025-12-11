'use client';

import { useState, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  FileText,
  Play,
  MoreHorizontal,
  Search,
  FileCode2,
  Loader2,
  Sparkles,
  Trash2
} from 'lucide-react';

import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { http as api } from '@/shared/api/client';
import { FlowSynthesisDialog } from './FlowSynthesisDialog';
import { SwarmConfigModal } from './SwarmConfigModal';
import { FlowToTestModal } from './FlowToTestModal';
import { getDemoFlows } from '../demo/demoApi';
import { DEMO_MODE } from '@/lib/constants';
import { FlowDetailsPanel } from './FlowDetailsPanel';
import { FlowWithMetrics } from '../types';
import { cn } from '@/lib/utils';

interface FlowsTabProps {
  suiteId: number;
}

export function FlowsTab({ suiteId }: FlowsTabProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFlow, setSelectedFlow] = useState<FlowWithMetrics | null>(null);
  const [showSynthesisDialog, setShowSynthesisDialog] = useState(false);
  const [showSwarmModal, setShowSwarmModal] = useState(false);
  const [selectedFlowIds, setSelectedFlowIds] = useState<string[]>([]);
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [flowToConvert, setFlowToConvert] = useState<FlowWithMetrics | null>(null);

  const queryClient = useQueryClient();

  const { data: flows = [], isLoading } = useQuery({
    queryKey: ['suite-flows', suiteId],
    queryFn: async () => {
      // Use demo flows if in demo mode
      if (DEMO_MODE) {
        const demoFlows = await getDemoFlows();
        if (demoFlows) {
          // Transform to match FlowWithMetrics type
          return demoFlows.map(flow => ({
            ...flow,
            step_count: flow.steps_json?.length || 0,
            last_run_at: Math.random() > 0.5 ? new Date(Date.now() - Math.random() * 86400000).toISOString() : null,
          }));
        }
      }

      const response = await api.get<FlowWithMetrics[]>(`/api/v1/qa/suites/${suiteId}/flows`);
      return response.data;
    },
    refetchInterval: isSynthesizing ? 2000 : false, // Poll every 2s while synthesizing
  });

  const deleteFlowMutation = useMutation({
    mutationFn: async (flowId: string) => {
      await api.delete(`/api/v1/user-qa/flows/${flowId}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['suite-flows', suiteId] });
    },
  });

  const filteredFlows = flows.filter(flow =>
    flow.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
    flow.description?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const handleRunSwarm = (flowIds?: string[]) => {
    setSelectedFlowIds(flowIds || flows.map(f => f.id));
    setShowSwarmModal(true);
  };

  const toggleFlow = (flowId: string) => {
    setSelectedFlowIds(prev =>
      prev.includes(flowId)
        ? prev.filter(id => id !== flowId)
        : [...prev, flowId]
    );
  };

  const toggleAll = () => {
    setSelectedFlowIds(
      selectedFlowIds.length === filteredFlows.length
        ? []
        : filteredFlows.map(f => f.id)
    );
  };

  // Use Next.js searchParams hook to watch URL changes
  const searchParams = useSearchParams();

  // Check if we're synthesizing by looking at URL params
  useEffect(() => {
    const synthesizing = searchParams.get('synthesizing') === 'true';
    setIsSynthesizing(synthesizing);

    // Auto-clear synthesizing flag after some time
    if (synthesizing) {
      const timer = setTimeout(() => {
        const newParams = new URLSearchParams(searchParams);
        newParams.delete('synthesizing');
        window.history.replaceState({}, '', `${window.location.pathname}?${newParams.toString()}`);
        setIsSynthesizing(false);
      }, 30000); // 30 seconds max

      return () => clearTimeout(timer);
    }
  }, [searchParams]);

  return (
    <div className="space-y-4">
      {/* Synthesis Progress Banner */}
      {isSynthesizing && (
        <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 flex items-center gap-3">
          <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
          <div className="flex-1">
            <p className="text-sm font-medium text-blue-900">Synthesizing flows...</p>
            <p className="text-xs text-blue-700">New flows will appear automatically as they&apos;re discovered</p>
          </div>
          <Sparkles className="h-5 w-5 text-blue-600" />
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4 flex-1">
          <div className="relative flex-1 max-w-sm">
            <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search flows..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-8"
            />
          </div>
          {filteredFlows.length > 0 && (
            <span className="text-sm text-muted-foreground">
              {selectedFlowIds.length} of {filteredFlows.length} selected
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={() => setShowSynthesisDialog(true)}
          >
            <Search className="h-4 w-4 mr-2" />
            Synthesize Flows
          </Button>
          <Button
            onClick={() => handleRunSwarm(selectedFlowIds.length > 0 ? selectedFlowIds : undefined)}
            disabled={flows.length === 0}
          >
            <Play className="h-4 w-4 mr-2" />
            Run Swarm {selectedFlowIds.length > 0 && `(${selectedFlowIds.length})`}
          </Button>
        </div>
      </div>

      {/* Flows Table */}
      {isLoading ? (
        <div className="flex items-center justify-center h-64">
          <div className="text-muted-foreground">Loading flows...</div>
        </div>
      ) : filteredFlows.length === 0 ? (
        <div className="border border-dashed border-gray-300 rounded-lg p-8">
          <div className="text-center space-y-3">
            {isSynthesizing ? (
              <>
                <Loader2 className="h-12 w-12 text-muted-foreground mx-auto animate-spin" />
                <h3 className="text-lg font-semibold">Discovering flows...</h3>
                <p className="text-sm text-muted-foreground max-w-sm mx-auto">
                  Flows will appear here as they&apos;re synthesized
                </p>
              </>
            ) : (
              <>
                <FileText className="h-12 w-12 text-muted-foreground mx-auto" />
                <h3 className="text-lg font-semibold">
                  {flows.length === 0
                    ? "No flows discovered yet"
                    : "No flows match your search"}
                </h3>
                {flows.length === 0 && (
                  <Button
                    variant="link"
                    onClick={() => setShowSynthesisDialog(true)}
                    className="mt-2"
                  >
                    Synthesize flows from your website
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      ) : (
        <div className="border rounded-lg overflow-hidden">
          <table className="w-full">
            <thead className="bg-gray-50 border-b">
              <tr>
                <th className="w-10 px-4 py-3">
                  <input
                    type="checkbox"
                    checked={selectedFlowIds.length === filteredFlows.length && filteredFlows.length > 0}
                    onChange={toggleAll}
                    className="h-4 w-4 rounded border-gray-300"
                  />
                </th>
                <th className="text-left px-4 py-3 text-sm font-medium text-gray-700">Flow</th>
                <th className="text-left px-4 py-3 text-sm font-medium text-gray-700">Last Run</th>
                <th className="text-left px-4 py-3 text-sm font-medium text-gray-700">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {filteredFlows.map((flow) => (
                <tr
                  key={flow.id}
                  className={cn(
                    "hover:bg-gray-50 transition-colors",
                    selectedFlowIds.includes(flow.id) && "bg-blue-50"
                  )}
                >
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      checked={selectedFlowIds.includes(flow.id)}
                      onChange={() => toggleFlow(flow.id)}
                      className="h-4 w-4 rounded border-gray-300"
                    />
                  </td>
                  <td className="px-4 py-3 cursor-pointer" onClick={() => setSelectedFlow(flow)}>
                    <div>
                      <div className="font-medium text-gray-900">{flow.title}</div>
                      {flow.description && (
                        <div className="text-sm text-gray-500 line-clamp-1">{flow.description}</div>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {/* {flow.last_run_at ? (
                      <span className="text-sm text-gray-600">
                        {formatDistanceToNow(new Date(flow.last_run_at), { addSuffix: true })}
                      </span>
                    ) : ( */}
                    <span className="text-sm text-gray-400">Never</span>
                    {/* )} */}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setFlowToConvert(flow)}
                      >
                        <FileCode2 className="h-4 w-4 mr-1" />
                        Promote to Test
                      </Button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="sm">
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => handleRunSwarm([flow.id])}>
                            <Play className="h-4 w-4 mr-2" />
                            Run Swarm
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={() => deleteFlowMutation.mutate(flow.id)}
                            className="text-destructive"
                          >
                            <Trash2 className="h-4 w-4 mr-2" />
                            Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Dialogs */}
      <FlowSynthesisDialog
        isOpen={showSynthesisDialog}
        onClose={() => setShowSynthesisDialog(false)}
        suiteId={suiteId}
      />

      <SwarmConfigModal
        open={showSwarmModal}
        onOpenChange={setShowSwarmModal}
        suiteId={suiteId}
        selectedFlowIds={selectedFlowIds}
        onSuccess={() => {
          queryClient.invalidateQueries({ queryKey: ['suite-dashboard', suiteId] });
        }}
      />

      {/* Flow to Test Modal */}
      {flowToConvert && (
        <FlowToTestModal
          flow={flowToConvert}
          suiteId={suiteId}
          open={!!flowToConvert}
          onOpenChange={(open) => !open && setFlowToConvert(null)}
        />
      )}

      {/* Flow Details Panel */}
      {selectedFlow && (
        <FlowDetailsPanel
          flow={selectedFlow}
          open={!!selectedFlow}
          onOpenChange={(open) => !open && setSelectedFlow(null)}
          onRunSwarm={() => handleRunSwarm([selectedFlow.id])}
        />
      )}
    </div>
  );
}

'use client';

import { useState, useEffect } from 'react';
import { useSearchParams } from 'next/navigation';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import {
  Sparkles,
  CheckSquare,
  Square,
  Bug,
  Filter,
  Download,
  FileCode2,
  Loader2
} from 'lucide-react';
import { useUserFlows } from '../hooks/useUserFlows';
import { cn } from '@/lib/utils';
import { SwarmConfigModal } from './SwarmConfigModal';
import { FlowToTestModal } from './FlowToTestModal';
import { ExploratorySwarmModal } from './ExploratorySwarmModal';
import { getConfidenceColors } from '../utils/colors';

interface UserFlow {
  id: string;
  title: string;
  description: string;
  confidence_score: number;
  steps_json: Array<{
    action: string;
    selector?: string;
    value?: string;
    hint: string;
  }>;
  scout_run_id: string;
  created_at: string;
  updated_at: string;
  last_run_at?: string;
}

interface FlowListProps {
  suiteId?: number;
}

export function FlowList({ suiteId }: FlowListProps = {}) {
  const { data: flows, isLoading, refetch } = useUserFlows() as {
    data: UserFlow[] | undefined,
    isLoading: boolean,
    refetch: () => void
  };
  const [selectedFlows, setSelectedFlows] = useState<Set<string>>(new Set());
  const [isSwarmModalOpen, setIsSwarmModalOpen] = useState(false);
  const [isExploratoryModalOpen, setIsExploratoryModalOpen] = useState(false);
  const [isSynthesizing, setIsSynthesizing] = useState(false);
  const [flowToConvert, setFlowToConvert] = useState<UserFlow | null>(null);

  // Use Next.js searchParams hook to watch URL changes
  const searchParams = useSearchParams();

  // Check if we're synthesizing by looking at URL params
  useEffect(() => {
    const synthesizing = searchParams.get('synthesizing') === 'true';
    setIsSynthesizing(synthesizing);

    // Auto-clear synthesizing flag after some time
    if (synthesizing) {
      // Set up polling while synthesizing
      const pollInterval = setInterval(() => {
        refetch();
      }, 2000); // Poll every 2 seconds

      const timer = setTimeout(() => {
        const newParams = new URLSearchParams(searchParams);
        newParams.delete('synthesizing');
        window.history.replaceState({}, '', `${window.location.pathname}?${newParams.toString()}`);
        setIsSynthesizing(false);
        clearInterval(pollInterval);
      }, 30000); // 30 seconds max

      return () => {
        clearTimeout(timer);
        clearInterval(pollInterval);
      };
    }
  }, [searchParams, refetch]);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-muted-foreground">Loading flows...</div>
      </div>
    );
  }

  if (!flows || flows.length === 0) {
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
                <Sparkles className="h-12 w-12 text-muted-foreground mx-auto" />
                <h3 className="text-lg font-semibold">No Flows Yet</h3>
                <p className="text-sm text-muted-foreground max-w-sm mx-auto">
                  Complete a scout run and synthesize flows to see them here
                </p>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  const toggleFlow = (flowId: string) => {
    const newSelected = new Set(selectedFlows);
    if (newSelected.has(flowId)) {
      newSelected.delete(flowId);
    } else {
      newSelected.add(flowId);
    }
    setSelectedFlows(newSelected);
  };

  const toggleAll = () => {
    if (selectedFlows.size === flows.length) {
      setSelectedFlows(new Set());
    } else {
      setSelectedFlows(new Set(flows.map(f => f.id)));
    }
  };

  return (
    <div className="space-y-4">
      {/* Synthesis Progress Banner */}
      {isSynthesizing && (
        <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 flex items-center gap-3">
          <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
          <div className="flex-1">
            <p className="text-sm font-medium text-blue-900">Synthesizing flows...</p>
            <p className="text-xs text-blue-700">New flows will appear automatically as they&apos;re discovered</p>
          </div>ll
          <Sparkles className="h-5 w-5 text-blue-600" />
        </div>
      )}

      {/* Toolbar */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Button
            variant="ghost"
            size="sm"
            onClick={toggleAll}
          >
            {selectedFlows.size === flows.length ? (
              <>
                <CheckSquare className="h-4 w-4 mr-1" />
                Deselect All
              </>
            ) : (
              <>
                <Square className="h-4 w-4 mr-1" />
                Select All
              </>
            )}
          </Button>
          <span className="text-sm text-muted-foreground">
            {selectedFlows.size} of {flows.length} flows selected
          </span>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm">
            <Filter className="h-4 w-4 mr-1" />
            Filter
          </Button>
          <Button variant="outline" size="sm">
            <Download className="h-4 w-4 mr-1" />
            Export
          </Button>
          <Button
            variant="primary"
            disabled={!suiteId}
            onClick={() => {
              if (selectedFlows.size === 0) {
                setIsExploratoryModalOpen(true);
              } else {
                setIsSwarmModalOpen(true);
              }
            }}
            title={!suiteId ? "Suite ID required to run swarm test" : undefined}
          >
            <Bug className="h-4 w-4 mr-1" />
            {selectedFlows.size === 0 ? 'Run Swarm' : `Run Swarm Test (${selectedFlows.size})`}
          </Button>
        </div>
      </div>

      {/* Flow List */}
      <div className="border rounded-lg overflow-hidden">
        <table className="w-full">
          <thead className="bg-gray-50 border-b">
            <tr>
              <th className="w-10 px-4 py-3">
                <Checkbox
                  checked={selectedFlows.size === flows.length && flows.length > 0}
                  onCheckedChange={toggleAll}
                />
              </th>
              <th className="text-left px-4 py-3 text-sm font-medium text-gray-700">Flow</th>
              <th className="text-left px-4 py-3 text-sm font-medium text-gray-700">Confidence</th>
              <th className="text-left px-4 py-3 text-sm font-medium text-gray-700">Last Run</th>
              <th className="text-left px-4 py-3 text-sm font-medium text-gray-700">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200">
            {flows.map((flow) => (
              <tr
                key={flow.id}
                className={cn(
                  "hover:bg-gray-50 transition-colors",
                  selectedFlows.has(flow.id) && "bg-blue-50"
                )}
              >
                <td className="px-4 py-3">
                  <Checkbox
                    checked={selectedFlows.has(flow.id)}
                    onCheckedChange={() => toggleFlow(flow.id)}
                  />
                </td>
                <td className="px-4 py-3">
                  <div>
                    <div className="font-medium text-gray-900">{flow.title}</div>
                    <div className="text-sm text-gray-500">{flow.description}</div>
                  </div>
                </td>
                <td className="px-4 py-3">
                  <span className={cn(
                    "inline-flex items-center px-2 py-1 rounded-full text-xs font-medium",
                    getConfidenceColors(flow.confidence_score)
                  )}>
                    {Math.round(flow.confidence_score * 100)}%
                  </span>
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
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setFlowToConvert(flow)}
                    disabled={!suiteId}
                  >
                    <FileCode2 className="h-4 w-4 mr-1" />
                    Promote to Test
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {suiteId && (
        <>
          <SwarmConfigModal
            open={isSwarmModalOpen}
            onOpenChange={setIsSwarmModalOpen}
            suiteId={suiteId}
            selectedFlowIds={Array.from(selectedFlows)}
            onSuccess={() => {
              setIsSwarmModalOpen(false);
              setSelectedFlows(new Set());
            }}
          />

          <ExploratorySwarmModal
            open={isExploratoryModalOpen}
            onOpenChange={setIsExploratoryModalOpen}
            suiteId={suiteId}
          />

          {flowToConvert && (
            <FlowToTestModal
              flow={flowToConvert as any}
              suiteId={suiteId}
              open={!!flowToConvert}
              onOpenChange={(open) => !open && setFlowToConvert(null)}
            />
          )}
        </>
      )}
    </div>
  );
}

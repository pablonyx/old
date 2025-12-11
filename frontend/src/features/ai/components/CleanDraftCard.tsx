'use client';

import {
  CheckCircle,
  Clock,
  Edit,
  Check,
  X,
  Loader2,
  AlertCircle,
  MoreHorizontal,
  ArrowUpRight,
  Play,
} from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Badge } from '@/shared/ui/badge';
import { formatRelativeTime } from '@/shared/utils/date';
import { DraftTest } from '@/features/ai/api';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';

interface CleanDraftCardProps {
  draft: DraftTest;
  onPromote: (jobId: string) => void;
  onDiscard: (jobId: string) => void;
  onEdit?: (draft: DraftTest) => void;
  onViewDetails: (draft: DraftTest) => void;
}

function StatusBadge({ status }: { status: string }) {
  const config: Record<string, { className: string; icon: any; label: string }> = {
    pending: { className: 'bg-gray-100 text-gray-600', icon: Clock, label: 'Pending' },
    generating: { className: 'bg-gray-100 text-gray-600', icon: Loader2, label: 'Generating' },
    waiting_clarification: { className: 'bg-amber-100 text-amber-600', icon: AlertCircle, label: 'Needs input' },
    completed: { className: 'bg-emerald-100 text-emerald-600', icon: CheckCircle, label: 'Ready' },
    failed: { className: 'bg-red-100 text-red-600', icon: X, label: 'Failed' },
    promoted: { className: 'bg-gray-100 text-gray-600', icon: Check, label: 'Promoted' },
  };

  const { className, icon: Icon, label } = config[status] || config.pending;

  return (
    <Badge variant="secondary" className={`${className} border-0 text-xs px-2 py-0.5`}>
      <Icon className={`h-3 w-3 mr-1 ${status === 'generating' ? 'animate-spin' : ''}`} />
      {label}
    </Badge>
  );
}

export function CleanDraftCard({ draft, onPromote, onDiscard, onEdit, onViewDetails }: CleanDraftCardProps) {
  const isGenerating = draft.status === 'generating';

  return (
    <div className="bg-white rounded-lg shadow-sm hover:shadow-md transition-all duration-200 cursor-pointer group" onClick={() => onViewDetails(draft)}>
      <div className="p-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 mb-3">
          <h4 className="font-medium text-sm line-clamp-2 text-gray-900 flex-1">{draft.goal}</h4>
          <DropdownMenu>
            <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
              <Button variant="ghost" size="sm" className="h-7 w-7 p-0 opacity-0 group-hover:opacity-100 transition-opacity">
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem onClick={() => onViewDetails(draft)}>
                {isGenerating ? (
                  <>
                    <Play className="h-3.5 w-3.5 mr-2" />
                    View live generation
                  </>
                ) : (
                  <>
                    <ArrowUpRight className="h-3.5 w-3.5 mr-2" />
                    View details
                  </>
                )}
              </DropdownMenuItem>
              {draft.status === 'completed' && (
                <>
                  <DropdownMenuItem onClick={() => onEdit?.(draft)}>
                    <Edit className="h-3.5 w-3.5 mr-2" />
                    Edit test
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => onPromote(draft.job_id)}>
                    <Check className="h-3.5 w-3.5 mr-2" />
                    Promote to suite
                  </DropdownMenuItem>
                </>
              )}
              <DropdownMenuItem onClick={() => onDiscard(draft.job_id)} className="text-red-600">
                <X className="h-3.5 w-3.5 mr-2" />
                Discard
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Status and Meta */}
        <div className="flex items-center justify-between">
          <StatusBadge status={draft.status} />
          <div className="flex items-center gap-3 text-xs text-gray-500">
            <span>{formatRelativeTime(draft.created_at)}</span>
            {draft.test_json && (
              <>
                <span className="text-gray-400">•</span>
                <span>{draft.test_json.steps.length} steps</span>
              </>
            )}
            {draft.duration_ms && (
              <>
                <span className="text-gray-400">•</span>
                <span>{Math.round(draft.duration_ms / 1000)}s</span>
              </>
            )}
          </div>
        </div>

        {/* Action Buttons for Completed Tests */}
        {draft.status === 'completed' && (
          <div className="flex gap-2 mt-4">
            <Button
              size="sm"
              variant="outline"
              onClick={(e) => {
                e.stopPropagation();
                onEdit?.(draft);
              }}
              className="flex-1 h-8 text-xs border-gray-200"
            >
              Edit
            </Button>
            <Button
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                onPromote(draft.job_id);
              }}
              className="flex-1 h-8 text-xs bg-gray-900 hover:bg-gray-800"
            >
              Promote
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

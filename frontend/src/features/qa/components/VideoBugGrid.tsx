'use client';

import { useState, useRef, useEffect } from 'react';
import { cn } from '@/lib/utils';
import { Badge } from '@/shared/ui/badge';
import { Card } from '@/shared/ui/card';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import {
  Search,
  Filter,
  Play,
  AlertCircle,
  WifiOff,
  Clock,
  Bug,
  ZapOff,
  Target
} from 'lucide-react';
import { BugSummary } from '../types/video-bugs';
import { getSeverityColors } from '../utils/colors';
import { formatDistanceToNow } from 'date-fns';

interface VideoBugGridProps {
  bugs: BugSummary[];
  onBugClick: (bug: BugSummary) => void;
  isLoading?: boolean;
}

// Error type icons
const ERROR_TYPE_ICONS = {
  element_not_found: Target,
  network_error: WifiOff,
  timeout: Clock,
  assertion_failed: AlertCircle,
  ui_state_error: Bug,
  rate_limit: ZapOff
};

// Severity colors - now using centralized color system
const SEVERITY_COLORS = {
  low: getSeverityColors('low'),
  medium: getSeverityColors('medium'),
  high: getSeverityColors('high'),
  critical: getSeverityColors('critical')
};

export function VideoBugGrid({ bugs, onBugClick, isLoading }: VideoBugGridProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [severityFilter, setSeverityFilter] = useState<string>('all');
  const [errorTypeFilter, setErrorTypeFilter] = useState<string>('all');
  const [hoveredBugId, setHoveredBugId] = useState<string | null>(null);
  const [previewFrame, setPreviewFrame] = useState<Record<string, number>>({});
  const previewIntervalRef = useRef<NodeJS.Timeout | null>(null);

  // Handle hover preview animation
  useEffect(() => {
    if (hoveredBugId) {
      let frameIndex = 0;
      previewIntervalRef.current = setInterval(() => {
        const bug = bugs.find(b => b.id === hoveredBugId);
        if (bug && bug.preview_frames.length > 0) {
          frameIndex = (frameIndex + 1) % bug.preview_frames.length;
          setPreviewFrame(prev => ({ ...prev, [hoveredBugId]: frameIndex }));
        }
      }, 800); // Change frame every 800ms
    } else if (previewIntervalRef.current) {
      clearInterval(previewIntervalRef.current);
      previewIntervalRef.current = null;
    }

    return () => {
      if (previewIntervalRef.current) {
        clearInterval(previewIntervalRef.current);
      }
    };
  }, [hoveredBugId, bugs]);

  // Filter bugs
  const filteredBugs = bugs.filter(bug => {
    const matchesSearch =
      bug.error_message.toLowerCase().includes(searchQuery.toLowerCase()) ||
      bug.action_sequence.toLowerCase().includes(searchQuery.toLowerCase()) ||
      bug.flow_title?.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesSeverity = severityFilter === 'all' || bug.severity === severityFilter;
    const matchesType = errorTypeFilter === 'all' || bug.error_type === errorTypeFilter;

    return matchesSearch && matchesSeverity && matchesType;
  });

  // Group bugs by severity for summary cards
  const severityCounts = bugs.reduce((acc, bug) => {
    acc[bug.severity] = (acc[bug.severity] || 0) + 1;
    return acc;
  }, {} as Record<string, number>);

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-96">
        <div className="text-center">
          <div className="animate-pulse">
            <Bug className="h-12 w-12 text-gray-400 mx-auto mb-4" />
            <p className="text-gray-500">Loading bug recordings...</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Summary Cards */}
      <div className="grid grid-cols-1 md:grid-cols-5 gap-4">
        <Card className="p-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-gray-600">Total Bugs</p>
              <p className="text-2xl font-bold">{bugs.length}</p>
            </div>
            <Bug className="h-8 w-8 text-gray-400" />
          </div>
        </Card>

        {(['critical', 'high', 'medium', 'low'] as const).map(severity => (
          <Card key={severity} className={cn('p-4 border-2', SEVERITY_COLORS[severity].bg, SEVERITY_COLORS[severity].text, SEVERITY_COLORS[severity].border)}>
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium capitalize">{severity}</p>
                <p className="text-2xl font-bold">{severityCounts[severity] || 0}</p>
              </div>
              <AlertCircle className={cn('h-8 w-8',
                severity === 'critical' ? 'text-red-600' :
                severity === 'high' ? 'text-orange-600' :
                severity === 'medium' ? 'text-orange-600' :
                'text-gray-400'
              )} />
            </div>
          </Card>
        ))}
      </div>

      {/* Filters */}
      <Card className="p-4">
        <div className="flex flex-col md:flex-row gap-4">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
            <Input
              placeholder="Search bugs by description, action, or flow..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-10"
            />
          </div>

          <Select value={severityFilter} onValueChange={setSeverityFilter}>
            <SelectTrigger className="w-[180px]">
              <Filter className="h-4 w-4 mr-2" />
              <SelectValue placeholder="All Severities" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Severities</SelectItem>
              <SelectItem value="critical">Critical</SelectItem>
              <SelectItem value="high">High</SelectItem>
              <SelectItem value="medium">Medium</SelectItem>
              <SelectItem value="low">Low</SelectItem>
            </SelectContent>
          </Select>

          <Select value={errorTypeFilter} onValueChange={setErrorTypeFilter}>
            <SelectTrigger className="w-[200px]">
              <Bug className="h-4 w-4 mr-2" />
              <SelectValue placeholder="All Error Types" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Error Types</SelectItem>
              <SelectItem value="element_not_found">Element Not Found</SelectItem>
              <SelectItem value="network_error">Network Error</SelectItem>
              <SelectItem value="timeout">Timeout</SelectItem>
              <SelectItem value="assertion_failed">Assertion Failed</SelectItem>
              <SelectItem value="ui_state_error">UI State Error</SelectItem>
              <SelectItem value="rate_limit">Rate Limit</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </Card>

      {/* Bug Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {filteredBugs.map((bug) => {
          const ErrorIcon = ERROR_TYPE_ICONS[bug.error_type] || Bug;
          const currentFrame = previewFrame[bug.id] || 0;
          const isHovered = hoveredBugId === bug.id;

          return (
            <div
              key={bug.id}
              onMouseEnter={() => setHoveredBugId(bug.id)}
              onMouseLeave={() => setHoveredBugId(null)}
            >
              <Card
                className={cn(
                  "overflow-hidden cursor-pointer transition-all duration-200",
                  "hover:shadow-lg hover:scale-[1.02]",
                  isHovered && "ring-2 ring-blue-500"
                )}
                onClick={() => onBugClick(bug)}
              >
              {/* Thumbnail/Preview */}
              <div className="relative aspect-video bg-gray-100">
                <img
                  src={isHovered && bug.preview_frames.length > 0
                    ? bug.preview_frames[currentFrame]
                    : bug.thumbnail_frame}
                  alt="Bug preview"
                  className="w-full h-full object-cover"
                />

                {/* Play overlay */}
                <div className={cn(
                  "absolute inset-0 bg-black/50 flex items-center justify-center transition-opacity",
                  isHovered ? "opacity-100" : "opacity-0"
                )}>
                  <Play className="h-12 w-12 text-white" />
                </div>

                {/* Timeline preview */}
                {isHovered && bug.preview_frames.length > 0 && (
                  <div className="absolute bottom-2 left-2 right-2 bg-black/70 rounded p-1">
                    <div className="flex gap-1">
                      {bug.preview_frames.map((_, idx) => (
                        <div
                          key={idx}
                          className={cn(
                            "flex-1 h-1 rounded-full transition-colors",
                            idx === currentFrame ? "bg-white" : "bg-white/30"
                          )}
                        />
                      ))}
                    </div>
                  </div>
                )}

                {/* Error marker */}
                <div className="absolute top-2 right-2">
                  <div className={cn(
                    "p-2 rounded-full",
                    SEVERITY_COLORS[bug.severity].indicator || 'bg-gray-500'
                  )}>
                    <ErrorIcon className="h-4 w-4 text-white" />
                  </div>
                </div>
              </div>

              {/* Bug Info */}
              <div className="p-4 space-y-3">
                {/* Title and badges */}
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-medium text-sm line-clamp-2">{bug.error_message}</h3>
                    {bug.occurrence_count > 1 && (
                      <Badge variant="secondary" className="text-xs shrink-0">
                        {bug.occurrence_count}x
                      </Badge>
                    )}
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge className={cn('text-xs', SEVERITY_COLORS[bug.severity].bg, SEVERITY_COLORS[bug.severity].text)}>
                      {bug.severity}
                    </Badge>
                    <Badge variant="outline" className="text-xs">
                      {bug.error_type.replace(/_/g, ' ')}
                    </Badge>
                  </div>
                </div>

                {/* Action sequence */}
                <p className="text-xs text-gray-600 line-clamp-2">
                  {bug.action_sequence}
                </p>

                {/* Metadata */}
                <div className="flex items-center justify-between text-xs text-gray-500">
                  <span>{formatDistanceToNow(new Date(bug.last_seen_at))} ago</span>
                  <span>Step {bug.failed_step_index}/{bug.total_steps}</span>
                </div>

                {/* Network/Console indicators */}
                {(bug.network_error_summary || bug.console_error_count > 0) && (
                  <div className="flex items-center gap-3 text-xs">
                    {bug.network_error_summary && (
                      <div className="flex items-center gap-1 text-red-600">
                        <WifiOff className="h-3 w-3" />
                        <span className="truncate">{bug.network_error_summary}</span>
                      </div>
                    )}
                    {bug.console_error_count > 0 && (
                      <div className="flex items-center gap-1 text-orange-600">
                        <AlertCircle className="h-3 w-3" />
                        <span>{bug.console_error_count} errors</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </Card>
          </div>
          );
        })}
      </div>

      {/* Empty state */}
      {filteredBugs.length === 0 && (
        <Card className="p-12">
          <div className="text-center">
            <Bug className="h-12 w-12 text-gray-400 mx-auto mb-4" />
            <h3 className="text-lg font-semibold mb-2">No bugs found</h3>
            <p className="text-sm text-gray-500">
              {searchQuery || severityFilter !== 'all' || errorTypeFilter !== 'all'
                ? 'Try adjusting your filters'
                : 'Run a swarm execution to discover bugs'}
            </p>
          </div>
        </Card>
      )}
    </div>
  );
}

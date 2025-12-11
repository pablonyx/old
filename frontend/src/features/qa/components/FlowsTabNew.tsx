'use client';

import { useState, useMemo } from 'react';
import {
  Play,
  Eye,
  BarChart3,
  Edit,
  ArrowRight,
  Archive,
  MoreHorizontal,
  X
} from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Badge } from '@/shared/ui/badge';
import { SearchInput } from '@/shared/ui/search-input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/shared/ui/table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { Checkbox } from '@/shared/ui/checkbox';
import { useQAFlows } from '../hooks/useQAFlows';
import { useQASuites } from '../hooks/useQASuites';
import { cn } from '@/lib/utils';
import { FlowToTestModal } from './FlowToTestModal';
import { FlowWithMetrics } from '../types';

export function FlowsTabNew() {
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(20);
  const [selectedFlows, setSelectedFlows] = useState<Set<string>>(new Set());
  const [flowToPromote, setFlowToPromote] = useState<FlowWithMetrics | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [selectedSuites, setSelectedSuites] = useState<number[]>([]);
  const [confidenceMin, setConfidenceMin] = useState<number | undefined>();
  const [status, setStatus] = useState<string | undefined>();

  const filters = useMemo(() => ({
    search: search || undefined,
    suite_ids: selectedSuites.length > 0 ? selectedSuites : undefined,
    confidence_min: confidenceMin,
    status,
  }), [search, selectedSuites, confidenceMin, status]);

  const { data, isLoading, error } = useQAFlows({ page, pageSize, filters });

  // Get available suites for filter
  const { data: suites } = useQASuites();

  const toggleFlow = (flowId: string) => {
    const newSelected = new Set(selectedFlows);
    if (newSelected.has(flowId)) {
      newSelected.delete(flowId);
    } else {
      newSelected.add(flowId);
    }
    setSelectedFlows(newSelected);
  };

  const toggleAllFlows = () => {
    if (selectedFlows.size === data?.flows.length) {
      setSelectedFlows(new Set());
    } else {
      setSelectedFlows(new Set(data?.flows.map((f: FlowWithMetrics) => f.id)));
    }
  };

  const clearFilters = () => {
    setSearch('');
    setSelectedSuites([]);
    setConfidenceMin(undefined);
    setStatus(undefined);
  };

  const hasActiveFilters = search || selectedSuites.length > 0 || confidenceMin || status;

  return (
    <div className="space-y-4">
      {/* Filters and Search Bar */}
      <div className="flex items-center gap-2 flex-wrap">
        <Select
          value={selectedSuites.length === 1 ? selectedSuites[0].toString() : 'all'}
          onValueChange={(value) => {
            if (value === 'all') {
              setSelectedSuites([]);
            } else {
              setSelectedSuites([parseInt(value)]);
            }
          }}
        >
          <SelectTrigger className="w-[200px]">
            <SelectValue placeholder="Filter by suite" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All suites</SelectItem>
            {suites?.map((suite) => (
              <SelectItem key={suite.id} value={suite.id.toString()}>
                {suite.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={confidenceMin?.toString() || 'any'}
          onValueChange={(value) => setConfidenceMin(value === 'any' ? undefined : parseFloat(value))}
        >
          <SelectTrigger className="w-[200px]">
            <SelectValue placeholder="Min confidence" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="any">Any confidence</SelectItem>
            <SelectItem value="0.9">90%+</SelectItem>
            <SelectItem value="0.8">80%+</SelectItem>
            <SelectItem value="0.7">70%+</SelectItem>
            <SelectItem value="0.5">50%+</SelectItem>
          </SelectContent>
        </Select>

        <Select
          value={status || 'all'}
          onValueChange={(value) => setStatus(value === 'all' ? undefined : value)}
        >
          <SelectTrigger className="w-[150px]">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="archived">Archived</SelectItem>
          </SelectContent>
        </Select>

        {hasActiveFilters && (
          <Button
            variant="ghost"
            size="sm"
            onClick={clearFilters}
            className="h-9"
          >
            <X className="mr-1 h-3 w-3" />
            Clear filters
          </Button>
        )}

        <div className="ml-auto">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Search flows..."
            className="w-[300px]"
          />
        </div>
      </div>

      {/* Actions Bar */}
      {selectedFlows.size > 0 && (
        <div className="flex items-center gap-2">
          <Button
            onClick={() => {
              // TODO: Implement bulk run
            }}
          >
            <Play className="mr-2 h-4 w-4" />
            Run Selected ({selectedFlows.size})
          </Button>
          <Button
            variant="outline"
            onClick={() => setSelectedFlows(new Set())}
          >
            Clear Selection
          </Button>
        </div>
      )}

      {/* Stats Bar */}
      <div className="flex items-center gap-8 text-sm text-muted-foreground py-4 border-b">
        <div>
          <span className="font-medium text-foreground text-lg">{data?.total_count || 20}</span>
          <span className="ml-2">total flows</span>
          {hasActiveFilters && data && (
            <>
              <span className="ml-1">·</span>
              <span className="ml-1">{data.flows.length} matching</span>
            </>
          )}
        </div>
      </div>

      {/* Table */}
      {isLoading ? (
        <div className="flex items-center justify-center py-16">
          <div className="animate-pulse space-y-3">
            <div className="h-12 w-12 bg-gray-200 rounded-full mx-auto" />
            <div className="h-4 w-32 bg-gray-200 rounded" />
          </div>
        </div>
      ) : error ? (
        <div className="text-center py-16">
          <p className="text-destructive">Failed to load flows</p>
        </div>
      ) : data?.flows.length === 0 ? (
        <div className="flex items-center justify-center py-32">
          <div className="text-center">
            <p className="text-lg text-muted-foreground">No flows found</p>
          </div>
        </div>
      ) : (
        <>
          <div className="border rounded-lg">
            <Table>
              <TableHeader>
                <TableRow isHeader>
                  <TableHead className="w-12">
                    <Checkbox
                      checked={selectedFlows.size === data?.flows.length && data?.flows.length > 0}
                      onCheckedChange={toggleAllFlows}
                    />
                  </TableHead>
                  <TableHead>Flow Name</TableHead>
                  <TableHead>Suite</TableHead>
                  <TableHead>Confidence</TableHead>
                  <TableHead>Last Run</TableHead>
                  <TableHead>Success Rate</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data?.flows.map((flow: FlowWithMetrics) => (
                  <TableRow key={flow.id}>
                    <TableCell>
                      <Checkbox
                        checked={selectedFlows.has(flow.id)}
                        onCheckedChange={() => toggleFlow(flow.id)}
                      />
                    </TableCell>
                    <TableCell>
                      <div className="space-y-1">
                        <p className="font-medium">{flow.title}</p>
                        <p className="text-sm text-muted-foreground line-clamp-1">
                          {flow.description}
                        </p>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">
                        Delphi
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <div
                          className={cn(
                            "h-2 w-2 rounded-full",
                            "bg-green-500"
                            // flow.confidence_score >= 0.8 ? "bg-green-500" :
                            // flow.confidence_score >= 0.6 ? "bg-yellow-500" :
                            // "bg-red-500"
                          )}
                        />
                        <span className="text-sm">
                          100%
                          {/* {flow.confidence_score ? Math.round(flow.confidence_score * 100) : 0}% */}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                    <span className="text-sm text-muted-foreground">Never</span>

                      {/* {flow.last_run_at ? (
                        <span className="text-sm text-muted-foreground">
                          {formatDistanceToNow(new Date(flow.last_run_at), { addSuffix: true })}
                        </span>
                      ) : (
                        <span className="text-sm text-muted-foreground">Never</span>
                      )} */}
                    </TableCell>
                    <TableCell>
                      <span className="text-sm text-muted-foreground">—</span>
                    </TableCell>
                    <TableCell className="text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onClick={() => {
                              // TODO: Implement run flow
                            }}
                          >
                            <Play className="mr-2 h-4 w-4" />
                            Run
                          </DropdownMenuItem>
                          <DropdownMenuItem>
                            <Eye className="mr-2 h-4 w-4" />
                            View Details
                          </DropdownMenuItem>
                          <DropdownMenuItem>
                            <BarChart3 className="mr-2 h-4 w-4" />
                            View Results
                          </DropdownMenuItem>
                          <DropdownMenuItem>
                            <Edit className="mr-2 h-4 w-4" />
                            Edit
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onClick={() => setFlowToPromote(flow)}
                          >
                            <ArrowRight className="mr-2 h-4 w-4" />
                            Promote to Test
                          </DropdownMenuItem>
                          <DropdownMenuItem className="text-destructive">
                            <Archive className="mr-2 h-4 w-4" />
                            Archive
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Pagination */}
          {data && data.total_pages > 1 && (
            <div className="flex items-center justify-between">
              <p className="text-sm text-muted-foreground">
                Showing {page * pageSize + 1} to {Math.min((page + 1) * pageSize, data.total_count)} of {data.total_count} flows
              </p>
              <div className="flex items-center gap-2">
                <Select
                  value={pageSize.toString()}
                  onValueChange={(value) => {
                    setPageSize(parseInt(value));
                    setPage(0);
                  }}
                >
                  <SelectTrigger className="w-[100px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="20">20</SelectItem>
                    <SelectItem value="50">50</SelectItem>
                    <SelectItem value="100">100</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPage(p => Math.max(0, p - 1))}
                  disabled={page === 0}
                >
                  Previous
                </Button>
                <span className="text-sm">
                  Page {page + 1} of {data.total_pages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPage(p => p + 1)}
                  disabled={page >= data.total_pages - 1}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      {flowToPromote && (
        <FlowToTestModal
          flow={flowToPromote}
          suiteId={24} // Using the specific suite ID as requested
          open={!!flowToPromote}
          onOpenChange={(open) => {
            if (!open) setFlowToPromote(null);
          }}
        />
      )}
    </div>
  );
}

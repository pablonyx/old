'use client';

import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Bug,
  Filter,
  Play,
  MoreVertical,
  GitBranch,
  Eye
} from 'lucide-react';
import { Card, CardContent } from '@/shared/ui/card';
import { Input } from '@/shared/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import { http as api } from '@/shared/api/client';
import { BugDetailsPanel } from './BugDetailsPanel';
import { BugWithContext } from '../types';
import { DEMO_MODE, DEMO_PREFILLED_MODE } from '@/lib/constants';
import { generateDemoBugReports } from '../demo/demoBugData';
import { Button } from '@/shared/ui/button';
import Link from 'next/link';
import { getSeverityColors } from '../utils/colors';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';

interface BugsBoardProps {
  suiteId: number;
  bugs?: BugWithContext[];
}

export function BugsBoard({ suiteId, bugs: initialBugs = [] }: BugsBoardProps) {
  const [selectedBug, setSelectedBug] = useState<BugWithContext | null>(null);
  const [severityFilter, setSeverityFilter] = useState<string>('all');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const queryClient = useQueryClient();

  const { data: bugs = initialBugs, isLoading } = useQuery({
    queryKey: ['suite-bugs', suiteId, severityFilter, assigneeFilter],
    queryFn: async () => {
      if (DEMO_MODE || DEMO_PREFILLED_MODE) {
        // Return demo bugs in demo mode, convert to BugWithContext format
        const demoBugs = generateDemoBugReports();
        return demoBugs.map(bug => ({
          id: bug.id,
          flow_id: `flow-${Math.floor(Math.random() * 10) + 1}`,
          flow_title: 'Demo Flow',
          severity: bug.severity,
          description: bug.description,
          url: bug.url,
          occurrence_count: bug.occurrence_count,
          error_type: undefined,
          assigned_to_user_id: undefined,
          assigned_to_name: undefined,
          first_seen_at: bug.first_seen_at.toISOString(),
          last_seen_at: bug.first_seen_at.toISOString(),
          reproduction_steps: bug.reproduction_steps,
          step_info: undefined,
        } as BugWithContext));
      }

      const params = new URLSearchParams();
      if (severityFilter !== 'all') params.append('severity', severityFilter);
      if (assigneeFilter === 'unassigned') params.append('assigned_to', '0');
      else if (assigneeFilter !== 'all') params.append('assigned_to', assigneeFilter);

      const response = await api.get<BugWithContext[]>(
        `/api/v1/qa/suites/${suiteId}/bugs?${params}`
      );
      return response.data;
    },
  });

  const updateBugMutation = useMutation({
    mutationFn: async ({ bugId, data }: { bugId: string; data: any }) => {
      await api.patch(`/api/v1/bugs/${bugId}`, data);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['suite-bugs', suiteId] });
    },
  });

  const filteredBugs = bugs.filter(bug =>
    bug.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
    bug.error_type?.toLowerCase().includes(searchQuery.toLowerCase()) ||
    bug.flow_title?.toLowerCase().includes(searchQuery.toLowerCase())
  );


  return (
    <div className="space-y-4">
      {/* Video Bugs Banner */}
      <div className="bg-gray-50 border rounded-lg p-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Play className="h-5 w-5 text-gray-600" />
            <div>
              <h3 className="font-semibold">Video Bug Tracking</h3>
              <p className="text-sm text-muted-foreground">Watch bugs happen in real-time with session replay</p>
            </div>
          </div>
          <Link href="/qa/video-bugs">
            <Button variant="outline">
              <Play className="mr-2 h-4 w-4" />
              View Video Bugs
            </Button>
          </Link>
        </div>
      </div>

      {/* Filters */}
      <div className="flex items-center gap-4">
        <div className="relative flex-1 max-w-sm">
          <Filter className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search bugs..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-8"
          />
        </div>
        <Select value={severityFilter} onValueChange={setSeverityFilter}>
          <SelectTrigger className="w-[140px]">
            <SelectValue placeholder="Severity" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Severities</SelectItem>
            <SelectItem value="critical">Critical</SelectItem>
            <SelectItem value="high">High</SelectItem>
            <SelectItem value="medium">Medium</SelectItem>
            <SelectItem value="low">Low</SelectItem>
          </SelectContent>
        </Select>
        <Select value={assigneeFilter} onValueChange={setAssigneeFilter}>
          <SelectTrigger className="w-[140px]">
            <SelectValue placeholder="Assignee" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All</SelectItem>
            <SelectItem value="unassigned">Unassigned</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {/* Bug Table */}
      {isLoading ? (
        <div className="flex items-center justify-center h-64">
          <div className="text-muted-foreground">Loading bugs...</div>
        </div>
      ) : filteredBugs.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center h-64 space-y-4">
            <Bug className="h-12 w-12 text-muted-foreground" />
            <p className="text-muted-foreground">
              {bugs.length === 0 ? "No bugs found" : "No bugs match your filters"}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="border rounded-lg">
          <table className="w-full">
            <thead className="bg-gray-50 border-b">
              <tr>
                <th className="text-left px-4 py-3 text-sm font-medium text-gray-700">Description</th>
                <th className="text-left px-4 py-3 text-sm font-medium text-gray-700">Flow</th>
                <th className="text-left px-4 py-3 text-sm font-medium text-gray-700">Severity</th>
                <th className="w-10"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {filteredBugs.map((bug) => (
                <tr
                  key={bug.id}
                  className="hover:bg-gray-50 transition-colors"
                >
                  <td className="px-4 py-3 cursor-pointer" onClick={() => setSelectedBug(bug)}>
                    <p className="text-sm font-medium text-gray-900 line-clamp-2">{bug.description}</p>
                  </td>
                  <td className="px-4 py-3 cursor-pointer" onClick={() => setSelectedBug(bug)}>
                    <p className="text-sm text-gray-600">{bug.flow_title || '-'}</p>
                  </td>
                  <td className="px-4 py-3 cursor-pointer" onClick={() => setSelectedBug(bug)}>
                    <span className={`inline-flex px-2 py-1 text-xs font-medium rounded-full ${
                      getSeverityColors(bug.severity as any).bg
                    } ${getSeverityColors(bug.severity as any).text}`}>
                      {bug.severity}
                    </span>
                  </td>
                  <td className="px-2 py-3">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                          <MoreVertical className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => setSelectedBug(bug)}>
                          <Eye className="mr-2 h-4 w-4" />
                          View Details
                        </DropdownMenuItem>
                        <DropdownMenuItem>
                          <GitBranch className="mr-2 h-4 w-4" />
                          Create Linear Issue
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Bug Details Panel */}
      {selectedBug && (
        <BugDetailsPanel
          bug={selectedBug}
          open={!!selectedBug}
          onOpenChange={(open) => !open && setSelectedBug(null)}
          onUpdate={(bugId, data) => {
            updateBugMutation.mutate({ bugId, data });
          }}
        />
      )}
    </div>
  );
}

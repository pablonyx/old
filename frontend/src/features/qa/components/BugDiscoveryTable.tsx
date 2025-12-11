'use client';

import { useState, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { Play, MoreVertical, ExternalLink, CheckCircle, X } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';

import { BugReport } from '../hooks/useBugReports';

interface BugDiscoveryTableProps {
  bugs: BugReport[];
  isLoading?: boolean;
}

export function BugDiscoveryTable({ bugs, isLoading }: BugDiscoveryTableProps) {
  const router = useRouter();
  const [sortBy, setSortBy] = useState<'time' | 'page'>('time');
  const [filterTime, setFilterTime] = useState<'all' | '24h' | 'week'>('all');

  // Filter bugs by time
  const filteredBugs = useMemo(() => {
    if (filterTime === 'all') return bugs;

    const now = new Date();
    const cutoff = filterTime === '24h'
      ? new Date(now.getTime() - 24 * 60 * 60 * 1000)
      : new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

    return bugs.filter(bug => bug.first_seen_at >= cutoff);
  }, [bugs, filterTime]);

  // Sort bugs
  const sortedBugs = useMemo(() => {
    const sorted = [...filteredBugs];
    if (sortBy === 'time') {
      sorted.sort((a, b) => b.first_seen_at.getTime() - a.first_seen_at.getTime());
    } else {
      sorted.sort((a, b) => a.url.localeCompare(b.url));
    }
    return sorted;
  }, []);

  const hasVideo = (bug: BugReport) => {
    return bug.bug_evidence?.some(e => e.type === 'rrweb') || false;
  };

  const handleRowClick = (bugId: string) => {
    router.push(`/qa/bugs/${bugId}`);
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-96">
        <p className="text-gray-500">Loading bugs...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold text-gray-900">
          Bug Discovery
          <span className="ml-3 text-lg font-normal text-gray-500">
            {sortedBugs.length} {sortedBugs.length === 1 ? 'bug' : 'bugs'}
          </span>
        </h1>

        <div className="flex items-center gap-3">
          {/* Time Filter */}
          <Select value={filterTime} onValueChange={(value: any) => setFilterTime(value)}>
            <SelectTrigger className="w-[140px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All time</SelectItem>
              <SelectItem value="24h">Last 24h</SelectItem>
              <SelectItem value="week">Last week</SelectItem>
            </SelectContent>
          </Select>

          {/* Sort By */}
          <Select value={sortBy} onValueChange={(value: any) => setSortBy(value)}>
            <SelectTrigger className="w-[140px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="time">Time</SelectItem>
              <SelectItem value="page">Page</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-lg border border-gray-200 overflow-hidden">
        <table className="w-full">
          <thead className="sticky top-0 bg-gray-50 border-b border-gray-200">
            <tr>
              <th className="px-6 py-4 text-left text-sm font-medium text-gray-900">
                Description
              </th>
              <th className="px-6 py-4 text-left text-sm font-medium text-gray-900">
                Page
              </th>
              <th className="px-6 py-4 text-left text-sm font-medium text-gray-900">
                Discovered
              </th>
              <th className="px-6 py-4 text-center text-sm font-medium text-gray-900">
                Video
              </th>
              <th className="px-6 py-4 text-right text-sm font-medium text-gray-900">
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200">
            {sortedBugs.map((bug) => {
              return (
                <tr
                  key={bug.id}
                  onClick={() => handleRowClick(bug.id)}
                  className="hover:bg-gray-50 cursor-pointer transition-colors"
                >
                  <td className="px-6 py-5">
                    <p className="text-sm font-medium text-gray-900 line-clamp-2">
                      {bug.description}
                    </p>
                  </td>
                  <td className="px-6 py-5">
                    <p className="text-sm font-mono text-gray-600 truncate max-w-xs">
                      {/* {pathname}
                      --- */}
                      -
                    </p>
                  </td>
                  <td className="px-6 py-5">
                    <p className="text-sm text-gray-500">
                      {/* {formatDistanceToNow(bug.first_seen_at)} */}
                      2 hours
                       ago
                    </p>
                  </td>
                  <td className="px-6 py-5">
                    <div className="flex justify-center">
                      {hasVideo(bug) && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="p-1.5"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleRowClick(bug.id);
                          }}
                        >
                          <Play className="h-4 w-4 text-gray-600" />
                        </Button>
                      )}
                    </div>
                  </td>
                  <td className="px-6 py-5">
                    <div className="flex justify-end">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 w-8 p-0"
                          >
                            <span className="sr-only">Open menu</span>
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem
                            onClick={(e) => {
                              e.stopPropagation();
                              // TODO: Implement Linear ticket creation
                            }}
                          >
                            <ExternalLink className="mr-2 h-4 w-4" />
                            Create Linear ticket
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={(e) => {
                              e.stopPropagation();
                              handleRowClick(bug.id);
                            }}
                          >
                            <Play className="mr-2 h-4 w-4" />
                            View recording
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onClick={(e) => {
                              e.stopPropagation();
                              // TODO: Implement resolve functionality
                            }}
                          >
                            <CheckCircle className="mr-2 h-4 w-4" />
                            Mark as resolved
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={(e) => {
                              e.stopPropagation();
                              // TODO: Implement dismiss functionality
                            }}
                          >
                            <X className="mr-2 h-4 w-4" />
                            Dismiss
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {sortedBugs.length === 0 && (
          <div className="text-center py-12">
            <p className="text-gray-500">No bugs found</p>
            <p className="text-sm text-gray-400 mt-1">
              {filterTime !== 'all' ? 'Try adjusting your filters' : 'Run tests to discover bugs'}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

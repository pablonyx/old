'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  AlertCircle,
  Bug,
  Play,
  TrendingUp,
  Calendar,
  Globe,
  FileSearch,
  MoreHorizontal,
  ExternalLink
} from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import Link from 'next/link';

import { DashboardLayout } from '@/shared/ui/dashboard-layout';
import { Button } from '@/shared/ui/button';
import { Badge } from '@/shared/ui/badge';
import { Title } from '@/shared/ui/Title';
import { SearchInput } from '@/shared/ui/search-input';
import { Table, TableBody, TableHead, TableHeader, TableRow, TableCell } from '@/shared/ui/table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { http as api } from '@/shared/api/client';
import { QASuiteListResponse, QASuiteMetrics } from '../types';

export default function QASuitesPage() {
  const [searchQuery, setSearchQuery] = useState('');

  const { data, isLoading, error } = useQuery({
    queryKey: ['qa-suites'],
    queryFn: async () => {
      const response = await api.get<QASuiteListResponse>('/api/v1/qa/suites');
      return response.data;
    },
  });

  const filteredSuites = data?.suites.filter(suite =>
    suite.name.toLowerCase().includes(searchQuery.toLowerCase())
  ) || [];

  // Calculate aggregate metrics
  const totalSuites = data?.suites.length || 0;
  const totalFlows = Object.values(data?.metrics || {}).reduce((sum: number, metrics: any) => sum + (metrics.flow_count || 0), 0);
  const totalBugs = Object.values(data?.metrics || {}).reduce((sum: number, metrics: any) => sum + (metrics.total_bugs || 0), 0);
  const criticalBugs = Object.values(data?.metrics || {}).reduce((sum: number, metrics: any) => sum + (metrics.critical_bugs || 0), 0);
  const highBugs = Object.values(data?.metrics || {}).reduce((sum: number, metrics: any) => sum + (metrics.high_bugs || 0), 0);

  return (
    <DashboardLayout
      breadcrumbs={[
        { label: 'Autonomous QA', href: '/qa' }
      ]}
    >
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <Title title="Autonomous QA" removeMargin />
          <div className="flex gap-2">
            <SearchInput
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Search suites..."
              className="w-[300px]"
            />
          </div>
        </div>

        {/* Clean stats row */}
        <div className="flex items-center gap-8 text-sm text-muted-foreground py-4 border-b">
          <div>
            <span className="font-medium text-foreground text-lg">{totalSuites}</span>
            <span className="ml-2">total suites</span>
            {searchQuery && (
              <>
                <span className="ml-1">·</span>
                <span className="ml-1">{filteredSuites.length} matching</span>
              </>
            )}
          </div>
          <div className="border-l pl-8">
            <span className="font-medium text-foreground text-lg">{totalFlows}</span>
            <span className="ml-2">total flows</span>
          </div>
          <div className="border-l pl-8">
            <span className="font-medium text-foreground text-lg">{totalBugs}</span>
            <span className="ml-2">open bugs</span>
            {criticalBugs > 0 && (
              <>
                <span className="ml-1">·</span>
                <span className="ml-1 text-destructive">{criticalBugs} critical</span>
              </>
            )}
            {highBugs > 0 && (
              <>
                <span className="ml-1">·</span>
                <span className="ml-1">{highBugs} high</span>
              </>
            )}
          </div>
          <div className="border-l pl-8">
            <span className="font-medium text-foreground text-lg">
              {data?.suites.length ? Math.round(
                Object.values(data.metrics || {}).reduce((sum: number, m: any) => sum + (m.success_rate || 0), 0) /
                Object.values(data.metrics || {}).filter((m: any) => m.success_rate !== null).length * 100
              ) || 0 : 0}%
            </span>
            <span className="ml-2">average success</span>
          </div>
        </div>

        {/* Main content area */}
        {isLoading ? (
          <div className="flex flex-col items-center justify-center py-16">
            <div className="animate-pulse space-y-3">
              <div className="h-12 w-12 bg-gray-200 rounded-full mx-auto" />
              <div className="h-4 w-32 bg-gray-200 rounded" />
            </div>
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <AlertCircle className="mb-4 h-12 w-12 text-destructive" />
            <h3 className="text-lg font-semibold mb-2">Failed to load suites</h3>
            <p className="text-muted-foreground">
              There was an error loading your test suites. Please try again.
            </p>
          </div>
        ) : filteredSuites.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <FileSearch className="mb-4 h-12 w-12 text-gray-400" />
            <h3 className="text-lg font-semibold mb-2">No test suites found</h3>
            <p className="text-muted-foreground max-w-sm">
              {searchQuery ?
                `No suites match "${searchQuery}". Try adjusting your search.` :
                'Get started by creating your first QA test suite.'
              }
            </p>
          </div>
        ) : (
          <div className="border rounded-lg">
            <Table>
              <TableHeader>
                <TableRow isHeader>
                  <TableHead className="w-[40%]">Suite Name</TableHead>
                  <TableHead>Flows</TableHead>
                  <TableHead>Bugs</TableHead>
                  <TableHead>Success Rate</TableHead>
                  <TableHead>Last Run</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredSuites.map((suite) => {
                  const metrics = data?.metrics?.[suite.id] || {} as QASuiteMetrics;
                  const hasIssues = (metrics.critical_bugs || 0) > 0 || (metrics.high_bugs || 0) > 0;

                  return (
                    <TableRow key={suite.id}>
                      <TableCell>
                        <div className="space-y-1">
                          <Link
                            href={`/qa/suites/${suite.id}`}
                            className="font-medium hover:text-blue-600 hover:underline"
                          >
                            {suite.name}
                          </Link>
                          {suite.description && (
                            <p className="text-sm text-muted-foreground line-clamp-1">
                              {suite.description}
                            </p>
                          )}
                          {suite.base_url && (
                            <div className="flex items-center gap-1 text-xs text-muted-foreground">
                              <Globe className="h-3 w-3" />
                              <span className="truncate max-w-[300px]">{suite.base_url}</span>
                            </div>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1 text-sm">
                          <Activity className="h-4 w-4 text-muted-foreground" />
                          <span>{metrics.flow_count || 0}</span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="space-y-1">
                          <div className="flex items-center gap-1 text-sm">
                            <Bug className="h-4 w-4 text-muted-foreground" />
                            <span>{metrics.total_bugs || 0}</span>
                          </div>
                          {hasIssues && (
                            <div className="flex gap-1">
                              {(metrics.critical_bugs || 0) > 0 && (
                                <Badge variant="destructive" className="text-xs">
                                  {metrics.critical_bugs} critical
                                </Badge>
                              )}
                              {(metrics.high_bugs || 0) > 0 && (
                                <Badge variant="secondary" className="text-xs">
                                  {metrics.high_bugs} high
                                </Badge>
                              )}
                            </div>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        {metrics.success_rate !== null && metrics.success_rate !== undefined ? (
                          <div className="flex items-center gap-1 text-sm">
                            <TrendingUp className="h-4 w-4 text-muted-foreground" />
                            <span>{Math.round(metrics.success_rate * 100)}%</span>
                          </div>
                        ) : (
                          <span className="text-sm text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell>
                        {metrics.last_qa_run ? (
                          <div className="flex items-center gap-1 text-xs text-muted-foreground">
                            <Calendar className="h-3 w-3" />
                            <span>{formatDistanceToNow(new Date(metrics.last_qa_run), { addSuffix: true })}</span>
                          </div>
                        ) : (
                          <span className="text-sm text-muted-foreground">Never</span>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={(e) => {
                              e.preventDefault();
                              // TODO: Implement run suite functionality
                            }}
                          >
                            <Play className="h-3 w-3 mr-1" />
                            Run
                          </Button>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                                <MoreHorizontal className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem asChild>
                                <Link href={`/qa/suites/${suite.id}`} className="flex items-center">
                                  <ExternalLink className="mr-2 h-4 w-4" />
                                  View Dashboard
                                </Link>
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </div>
    </DashboardLayout>
  );
}

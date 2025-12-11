'use client';

import { useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/ui/card';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { AlertCircle, Bug, ExternalLink, Filter, Search } from 'lucide-react';
import { useBugReports } from '../hooks/useBugReports';
import { formatDistanceToNow } from 'date-fns';
import { cn } from '@/lib/utils';
import { BugDetailsDialog } from './BugDetailsDialog';
import { BugReportRead } from '@/generated';


export function BugBoard() {
  const { data: bugs, isLoading } = useBugReports();
  const [searchQuery, setSearchQuery] = useState('');
  const [severityFilter, setSeverityFilter] = useState<string>('all');
  const [selectedBug, setSelectedBug] = useState<BugReportRead | null>(null);

  const getSeverityBadge = (severity: string) => {
    const variants: Record<string, { variant: any; className?: string }> = {
      low: { variant: 'secondary' },
      medium: { variant: 'warning', className: 'bg-yellow-100 text-yellow-800' },
      high: { variant: 'destructive' },
      critical: { variant: 'destructive', className: 'bg-red-600 text-white' },
    };

    const config = variants[severity] || variants.low;

    return (
      <Badge variant={config.variant} className={cn('capitalize', config.className)}>
        {severity}
      </Badge>
    );
  };

  const filteredBugs = bugs?.filter((bug) => {
    const matchesSearch =
      bug.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
      bug.url.toLowerCase().includes(searchQuery.toLowerCase());

    const matchesSeverity = severityFilter === 'all' || bug.severity === severityFilter;

    return matchesSearch && matchesSeverity;
  });

  const severityCounts = bugs?.reduce((acc, bug) => {
    acc[bug.severity] = (acc[bug.severity] || 0) + 1;
    return acc;
  }, {} as Record<string, number>) || {};

  if (isLoading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Bug Board</CardTitle>
          <CardDescription>Loading bug reports...</CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <>
      <div className="space-y-4">
        {/* Summary Cards */}
        <div className="grid gap-4 md:grid-cols-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium">Total Bugs</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold">{bugs?.length || 0}</div>
            </CardContent>
          </Card>

          <Card className="border-red-200 dark:border-red-800">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-red-600">Critical</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-red-600">{severityCounts.critical || 0}</div>
            </CardContent>
          </Card>

          <Card className="border-orange-200 dark:border-orange-800">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-orange-600">High</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-orange-600">{severityCounts.high || 0}</div>
            </CardContent>
          </Card>

          <Card className="border-yellow-200 dark:border-yellow-800">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-yellow-600">Medium</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold text-yellow-600">{severityCounts.medium || 0}</div>
            </CardContent>
          </Card>
        </div>

        {/* Filters */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <CardTitle>Bug Reports</CardTitle>
                <CardDescription>
                  Issues discovered by the swarm execution
                </CardDescription>
              </div>
              <Bug className="h-5 w-5 text-muted-foreground" />
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex gap-4">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search bugs..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9"
                />
              </div>
              <Select value={severityFilter} onValueChange={setSeverityFilter}>
                <SelectTrigger className="w-[180px]">
                  <Filter className="h-4 w-4 mr-2" />
                  <SelectValue placeholder="Filter by severity" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Severities</SelectItem>
                  <SelectItem value="critical">Critical</SelectItem>
                  <SelectItem value="high">High</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                  <SelectItem value="low">Low</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {/* Bug List */}
            <div className="space-y-2">
              {filteredBugs && filteredBugs.length > 0 ? (
                filteredBugs.map((bug) => (
                  <div
                    key={bug.id}
                    className={cn(
                      "rounded-lg border p-4 cursor-pointer transition-all hover:shadow-md",
                      bug.severity === 'critical' && "border-red-200 dark:border-red-800",
                      bug.severity === 'high' && "border-orange-200 dark:border-orange-800"
                    )}
                    onClick={() => setSelectedBug(bug)}
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div className="flex-1 space-y-2">
                        <div className="flex items-center gap-2">
                          {getSeverityBadge(bug.severity)}
                          <Badge variant="outline" className="text-xs">
                            {bug.agent_name}
                          </Badge>
                          {bug.occurrence_count && bug.occurrence_count > 1 && (
                            <Badge variant="secondary" className="text-xs">
                              {bug.occurrence_count}x
                            </Badge>
                          )}
                        </div>
                        <p className="font-medium text-sm">{bug.description}</p>
                        <div className="flex items-center gap-4 text-xs text-muted-foreground">
                          <span className="flex items-center gap-1">
                            <ExternalLink className="h-3 w-3" />
                            {new URL(bug.url).pathname}
                            lll
                          </span>
                          <span>
                            First seen {formatDistanceToNow(new Date(bug.first_seen_at))} ago
                          </span>
                        </div>
                      </div>
                      <Button variant="ghost" size="sm">
                        View Details
                      </Button>
                    </div>
                  </div>
                ))
              ) : (
                <div className="text-center py-8">
                  <AlertCircle className="h-12 w-12 text-muted-foreground mx-auto mb-3" />
                  <h3 className="text-lg font-semibold">No Bugs Found</h3>
                  <p className="text-sm text-muted-foreground">
                    {searchQuery || severityFilter !== 'all'
                      ? 'Try adjusting your filters'
                      : 'Run a swarm execution to discover bugs'}
                  </p>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {selectedBug && (
        <BugDetailsDialog
          bug={selectedBug}
          isOpen={!!selectedBug}
          onClose={() => setSelectedBug(null)}
        />
      )}
    </>
  );
}

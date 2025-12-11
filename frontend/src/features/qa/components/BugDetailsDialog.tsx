'use client';

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Separator } from '@/shared/ui/separator';
import { Code, Copy, ExternalLink, FileText } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { cn } from '@/lib/utils';
import { getSeverityColors } from '../utils/colors';
import { BugReportRead } from '@/generated';

interface BugDetailsDialogProps {
  bug: BugReportRead;
  isOpen: boolean;
  onClose: () => void;
}

export function BugDetailsDialog({ bug, isOpen, onClose }: BugDetailsDialogProps) {
  const getSeverityBadge = (severity: string) => {
    const severityColors = getSeverityColors(severity as any);

    return (
      <Badge
        variant="outline"
        className={cn(
          'capitalize',
          severityColors.bg,
          severityColors.text,
          severityColors.border
        )}
      >
        {severity}
      </Badge>
    );
  };

  const handleCopySteps = () => {
    const stepsText = bug.reproduction_steps
      .map((step, i) => `${i + 1}. ${step}`)
      .join('\n');
    navigator.clipboard.writeText(stepsText);
  };

  const handleCreateJiraTicket = () => {
    // This would integrate with JIRA API
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <div className="flex items-start justify-between">
            <div className="space-y-1">
              <DialogTitle className="text-xl">Bug Details</DialogTitle>
              <DialogDescription className="flex items-center gap-2">
                {getSeverityBadge(bug.severity)}
                <Badge variant="outline">{bug.agent_name}</Badge>
                {/* {bug.occurrence_count > 1 && (
                  <Badge variant="secondary">Seen {bug.occurrence_count} times</Badge>
                )} */}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-6">
          {/* Description */}
          <div>
            <h3 className="text-sm font-medium mb-2">Description</h3>
            <p className="text-sm text-muted-foreground">{bug.description}</p>
          </div>

          {/* URL */}
          <div>
            <h3 className="text-sm font-medium mb-2">Affected URL</h3>
            <div className="flex items-center gap-2">
              <Code className="h-4 w-4 text-muted-foreground" />
              <a
                href={bug.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm text-blue-600 hover:underline flex items-center gap-1"
              >
                {bug.url}
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>

          {/* Timeline */}
          <div>
            <h3 className="text-sm font-medium mb-2">Timeline</h3>
            <p className="text-sm text-muted-foreground">
              First seen {formatDistanceToNow(new Date(bug.first_seen_at))} ago
            </p>
          </div>

          <Separator />

          {/* Reproduction Steps */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-medium">Reproduction Steps</h3>
              <Button
                variant="ghost"
                size="sm"
                onClick={handleCopySteps}
                className="h-8"
              >
                <Copy className="h-3 w-3 mr-1" />
                Copy Steps
              </Button>
            </div>
            <ol className="space-y-2">
              {bug.reproduction_steps.map((step, index) => (
                <li key={index} className="flex gap-3 text-sm">
                  <span className="font-medium text-muted-foreground">
                    {index + 1}.
                  </span>
                  <span className="text-muted-foreground">{step}</span>
                </li>
              ))}
            </ol>
          </div>

          <Separator />

          {/* Actions */}
          <div className="flex gap-2">
            <Button variant="outline" size="sm">
              <FileText className="h-4 w-4 mr-2" />
              View Evidence
            </Button>
            <Button variant="outline" size="sm" onClick={handleCreateJiraTicket}>
              Create JIRA Ticket
            </Button>
            <Button variant="outline" size="sm">
              Mark as Fixed
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

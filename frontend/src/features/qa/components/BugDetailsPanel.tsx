'use client';

import { useState } from 'react';
import {
  Bug,
  AlertCircle,
  AlertTriangle,
  Info,
  User,
  ExternalLink,
  FileText,
  Copy
} from 'lucide-react';
import { formatDistanceToNow, format } from 'date-fns';

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/shared/ui/sheet';
import { Button } from '@/shared/ui/button';
import { Badge } from '@/shared/ui/badge';
import { Separator } from '@/shared/ui/separator';
import { Label } from '@/shared/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
// import { useToast } from '@/shared/ui/use-toast';
import { BugWithContext } from '../types';

interface BugDetailsPanelProps {
  bug: BugWithContext;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdate?: (bugId: string, data: any) => void;
}

export function BugDetailsPanel({ bug, open, onOpenChange, onUpdate }: BugDetailsPanelProps) {
  const [severity, setSeverity] = useState(bug.severity);
  const [notes, setNotes] = useState('');
  // const { toast } = useToast();

  const getSeverityIcon = (severity: string) => {
    switch (severity) {
      case 'critical':
        return <AlertCircle className="h-5 w-5 text-red-600" />;
      case 'high':
        return <AlertTriangle className="h-5 w-5 text-orange-600" />;
      case 'medium':
        return <Bug className="h-5 w-5 text-yellow-600" />;
      case 'low':
        return <Info className="h-5 w-5 text-blue-600" />;
      default:
        return <Bug className="h-5 w-5" />;
    }
  };

  const handleUpdateSeverity = async () => {
    if (onUpdate && severity !== bug.severity) {
      await onUpdate(bug.id, { severity });
      // toast({
      //   title: 'Bug updated',
      //   description: 'Severity has been updated successfully.',
      // });
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    // toast({
    //   title: 'Copied',
    //   description: 'Bug ID copied to clipboard.',
    // });
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-[400px] sm:w-[540px]">
        <SheetHeader>
          <SheetTitle className="flex items-center gap-2">
            {getSeverityIcon(bug.severity)}
            Bug Report
          </SheetTitle>
          <SheetDescription className="text-base">
            {bug.description}
          </SheetDescription>
        </SheetHeader>

        <div className="mt-6 space-y-6">
          {/* Quick Info */}
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <p className="text-sm text-muted-foreground">Occurrences</p>
              <p className="text-2xl font-bold">{bug.occurrence_count}</p>
            </div>
            <div className="space-y-1">
              <p className="text-sm text-muted-foreground">First Seen</p>
              <p className="text-sm font-medium">
                {formatDistanceToNow(new Date(bug.first_seen_at), { addSuffix: true })}
              </p>
            </div>
          </div>

          <Separator />

          {/* Details */}
          <div className="space-y-4">
            <div>
              <Label className="text-sm text-muted-foreground">Bug ID</Label>
              <div className="flex items-center gap-2 mt-1">
                <code className="text-sm bg-muted px-2 py-1 rounded">
                  {bug.id.slice(0, 8)}
                </code>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-6 w-6"
                  onClick={() => copyToClipboard(bug.id)}
                >
                  <Copy className="h-3 w-3" />
                </Button>
              </div>
            </div>

            {bug.flow_title && (
              <div>
                <Label className="text-sm text-muted-foreground">Flow</Label>
                <p className="text-sm mt-1 flex items-center gap-1">
                  <FileText className="h-4 w-4" />
                  {bug.flow_title}
                </p>
              </div>
            )}

            <div>
              <Label className="text-sm text-muted-foreground">URL</Label>
              <a
                href={bug.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-sm text-blue-600 hover:underline flex items-center gap-1 mt-1"
              >
                {bug.url}
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>

            {bug.error_type && (
              <div>
                <Label className="text-sm text-muted-foreground">Error Type</Label>
                <Badge variant="outline" className="mt-1">
                  {bug.error_type}
                </Badge>
              </div>
            )}

            <div>
              <Label className="text-sm text-muted-foreground">Severity</Label>
              <div className="flex items-center gap-2 mt-1">
                <Select value={severity} onValueChange={(value) => setSeverity(value as 'critical' | 'high' | 'medium' | 'low')}>
                  <SelectTrigger className="w-[140px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="critical">Critical</SelectItem>
                    <SelectItem value="high">High</SelectItem>
                    <SelectItem value="medium">Medium</SelectItem>
                    <SelectItem value="low">Low</SelectItem>
                  </SelectContent>
                </Select>
                {severity !== bug.severity && (
                  <Button size="sm" onClick={handleUpdateSeverity}>
                    Update
                  </Button>
                )}
              </div>
            </div>

            <div>
              <Label className="text-sm text-muted-foreground">Assignee</Label>
              <div className="flex items-center gap-2 mt-1">
                {bug.assigned_to_name ? (
                  <div className="flex items-center gap-2">
                    <User className="h-4 w-4" />
                    <span className="text-sm">{bug.assigned_to_name}</span>
                  </div>
                ) : (
                  <Button variant="outline" size="sm">
                    <User className="h-4 w-4 mr-2" />
                    Assign
                  </Button>
                )}
              </div>
            </div>
          </div>

          <Separator />

          {/* Reproduction Steps */}
          {bug.reproduction_steps && bug.reproduction_steps.length > 0 && (
            <>
              <div>
                <h3 className="text-sm font-medium mb-2">Reproduction Steps</h3>
                <ol className="space-y-2 text-sm">
                  {bug.reproduction_steps.map((step, index) => (
                    <li key={index} className="flex gap-2">
                      <span className="text-muted-foreground">{index + 1}.</span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              </div>
              <Separator />
            </>
          )}

          {/* Notes */}
          <div>
            <Label htmlFor="notes">Notes</Label>
            <Textarea
              id="notes"
              placeholder="Add notes about this bug..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1"
              rows={4}
            />
            <Button
              size="sm"
              className="mt-2"
              disabled={!notes.trim()}
            >
              Add Note
            </Button>
          </div>

          {/* Actions */}
          <div className="flex gap-2">
            <Button variant="outline" className="flex-1">
              Create Issue
            </Button>
            <Button variant="outline" className="flex-1">
              Mark as Fixed
            </Button>
          </div>

          {/* Timestamps */}
          <div className="text-xs text-muted-foreground space-y-1">
            <p>First seen: {format(new Date(bug.first_seen_at), 'PPpp')}</p>
            {bug.last_seen_at && (
              <p>Last seen: {format(new Date(bug.last_seen_at), 'PPpp')}</p>
            )}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

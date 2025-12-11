'use client';

import { useState } from 'react';
import { X, CheckCircle2 } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { Label } from '@/shared/ui/label';
import { Textarea } from '@/shared/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { BugReport } from '../hooks/useBugReports';

interface MarkResolvedModalProps {
  isOpen: boolean;
  onClose: () => void;
  bug: BugReport;
}

export function MarkResolvedModal({ isOpen, onClose, bug }: MarkResolvedModalProps) {
  const [resolution, setResolution] = useState('fixed');
  const [notes, setNotes] = useState('');
  const [isResolving, setIsResolving] = useState(false);

  const handleMarkResolved = async () => {
    setIsResolving(true);

    // TODO: Implement actual resolution logic

    // Simulate API call
    await new Promise(resolve => setTimeout(resolve, 1500));

    setIsResolving(false);
    onClose();
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[450px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CheckCircle2 className="h-5 w-5 text-green-600" />
            Mark as Resolved
          </DialogTitle>
          <button
            onClick={onClose}
            className="absolute right-4 top-4 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </DialogHeader>

        <div className="space-y-4 pt-4">
          {/* Resolution Type */}
          <div>
            <Label htmlFor="resolution">Resolution Type</Label>
            <Select value={resolution} onValueChange={setResolution}>
              <SelectTrigger id="resolution" className="mt-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="fixed">Fixed</SelectItem>
                <SelectItem value="wont-fix">Won&apos;t Fix</SelectItem>
                <SelectItem value="duplicate">Duplicate</SelectItem>
                <SelectItem value="invalid">Invalid</SelectItem>
                <SelectItem value="cannot-reproduce">Cannot Reproduce</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Resolution Notes */}
          <div>
            <Label htmlFor="resolution-notes">Resolution Notes</Label>
            <Textarea
              id="resolution-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Describe how the issue was resolved..."
              className="mt-1 min-h-[120px]"
            />
          </div>

          {/* Bug Summary */}
          <div className="rounded-lg bg-gray-50 p-4 text-sm">
            <p className="font-medium text-gray-900 mb-2">Resolving Bug</p>
            <p className="text-gray-600 mb-1">{bug.description}</p>
            <div className="flex items-center gap-4 text-xs text-gray-500 mt-2">
              <span>{bug.occurrence_count} occurrences</span>
              <span>•</span>
              <span className="capitalize">{bug.severity} severity</span>
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-3 mt-6">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={handleMarkResolved}
            disabled={isResolving || !notes.trim()}
            className="bg-green-600 hover:bg-green-700"
          >
            {isResolving ? 'Resolving...' : 'Mark as Resolved'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

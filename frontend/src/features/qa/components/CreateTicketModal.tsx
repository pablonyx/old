'use client';

import { useState } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { Label } from '@/shared/ui/label';
import { Textarea } from '@/shared/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { BugReport } from '../hooks/useBugReports';

interface CreateTicketModalProps {
  isOpen: boolean;
  onClose: () => void;
  bug: BugReport;
}

export function CreateTicketModal({ isOpen, onClose, bug }: CreateTicketModalProps) {
  const [ticketType, setTicketType] = useState('linear');
  const [priority, setPriority] = useState('medium');
  const [assignee, setAssignee] = useState('');
  const [additionalNotes, setAdditionalNotes] = useState('');
  const [isCreating, setIsCreating] = useState(false);

  const handleCreateTicket = async () => {
    setIsCreating(true);

    // TODO: Implement actual ticket creation logic
    // This would integrate with Linear/Jira/etc API

    // Simulate API call
    await new Promise(resolve => setTimeout(resolve, 1500));

    setIsCreating(false);
    onClose();
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle>Create Ticket</DialogTitle>
          <button
            onClick={onClose}
            className="absolute right-4 top-4 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </DialogHeader>

        <div className="space-y-4 pt-4">
          {/* Ticket System */}
          <div>
            <Label htmlFor="ticket-system">Ticket System</Label>
            <Select value={ticketType} onValueChange={setTicketType}>
              <SelectTrigger id="ticket-system" className="mt-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="linear">Linear</SelectItem>
                <SelectItem value="jira">Jira</SelectItem>
                <SelectItem value="github">GitHub Issues</SelectItem>
                <SelectItem value="asana">Asana</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Priority */}
          <div>
            <Label htmlFor="priority">Priority</Label>
            <Select value={priority} onValueChange={setPriority}>
              <SelectTrigger id="priority" className="mt-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="low">Low</SelectItem>
                <SelectItem value="medium">Medium</SelectItem>
                <SelectItem value="high">High</SelectItem>
                <SelectItem value="urgent">Urgent</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Assignee */}
          <div>
            <Label htmlFor="assignee">Assignee (optional)</Label>
            <Select value={assignee} onValueChange={setAssignee}>
              <SelectTrigger id="assignee" className="mt-1">
                <SelectValue placeholder="Select assignee" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="unassigned">Unassigned</SelectItem>
                <SelectItem value="john">John Doe</SelectItem>
                <SelectItem value="jane">Jane Smith</SelectItem>
                <SelectItem value="mike">Mike Johnson</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* Additional Notes */}
          <div>
            <Label htmlFor="notes">Additional Notes (optional)</Label>
            <Textarea
              id="notes"
              value={additionalNotes}
              onChange={(e) => setAdditionalNotes(e.target.value)}
              placeholder="Any additional context or notes for the ticket..."
              className="mt-1 min-h-[100px]"
            />
          </div>

          {/* Bug Summary */}
          <div className="rounded-lg bg-gray-50 p-4 text-sm">
            <p className="font-medium text-gray-900 mb-2">Bug Summary</p>
            <p className="text-gray-600 mb-1">{bug.description}</p>
            <p className="text-gray-500 text-xs">
              {bug.occurrence_count} occurrences • {bug.severity} severity
            </p>
          </div>
        </div>

        <div className="flex justify-end gap-3 mt-6">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleCreateTicket} disabled={isCreating}>
            {isCreating ? 'Creating...' : 'Create Ticket'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

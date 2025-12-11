import { useMyInvitations } from "../hooks";
import { InvitesList } from "./InvitesList";
import { Button } from "@/shared/ui/button";
import { useState } from "react";

interface PendingInvitationsProps {
  onDismiss?: () => void;
}

export function PendingInvitations({ onDismiss }: PendingInvitationsProps) {
  const { data } = useMyInvitations();
  const [isExpanded, setIsExpanded] = useState(false);

  // If there are no pending invitations, render nothing
  if (!data?.length) {
    return null;
  }

  if (!isExpanded) {
    return (
      <div className="p-4 mb-4 bg-primary/10 border border-primary/20 rounded-md">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-medium">You have {data.length} pending invitation{data.length !== 1 ? 's' : ''}</h3>
            <p className="text-sm text-muted-foreground">Review and respond to join organizations</p>
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={onDismiss}
            >
              Dismiss
            </Button>
            <Button
              size="sm"
              onClick={() => setIsExpanded(true)}
            >
              Review
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 mb-4 bg-card border rounded-md shadow-sm">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-lg font-semibold">Pending Invitations</h3>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setIsExpanded(false)}
        >
          Collapse
        </Button>
      </div>
      <InvitesList />
    </div>
  );
}

import { Button } from '@shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@shared/ui/dialog';

interface DeleteSuiteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  suiteName: string;
}

export function DeleteSuiteDialog({
  open,
  onOpenChange,
  onConfirm,
  suiteName
}: DeleteSuiteDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete Suite</DialogTitle>
          <DialogDescription>
            Are you sure you want to delete <strong>{suiteName}</strong>? This action cannot be undone.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="mt-4 flex justify-between gap-3">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={onConfirm}>
            Delete Suite
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

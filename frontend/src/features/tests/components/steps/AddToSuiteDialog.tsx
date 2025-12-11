import { Button } from '@shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter
} from '@shared/ui/dialog';
import { SuiteWithInfo } from '@/generated';

interface AddToSuiteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  availableSuites: SuiteWithInfo[];
  selectedSuite: number | null;
  onSelectSuite: (suiteId: number | null) => void;
  onConfirm: () => void;
  isPending: boolean;
}

export function AddToSuiteDialog({
  open,
  onOpenChange,
  availableSuites,
  selectedSuite,
  onSelectSuite,
  onConfirm,
  isPending
}: AddToSuiteDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add to Suite</DialogTitle>
        </DialogHeader>
        <div className="py-4">
          <label htmlFor="suite-select" className="block text-sm font-medium text-gray-700 mb-2">
            Select a suite
          </label>
          <select
            id="suite-select"
            value={selectedSuite ?? ''}
            onChange={(e) => onSelectSuite(e.target.value ? Number(e.target.value) : null)}
            className="w-full rounded-md border border-gray-300 px-3 py-2 focus:border-gray-500 focus:outline-none focus:ring-1 focus:ring-gray-500"
          >
            <option value="">Select a suite...</option>
            {availableSuites.map(suite => (
              <option key={suite.id} value={suite.id}>
                {suite.name}
              </option>
            ))}
          </select>
        </div>
        <DialogFooter className="flex justify-end gap-2 sm:justify-end">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant="default"
            onClick={onConfirm}
            disabled={!selectedSuite || isPending}
            className="bg-gray-900 hover:bg-gray-800"
          >
            Add
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

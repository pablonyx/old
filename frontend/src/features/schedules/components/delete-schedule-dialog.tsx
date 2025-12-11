'use client';

import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { Button } from '@/shared/ui/button';
import { useDeleteSchedule } from '@/features/schedules/hooks';
import type { BackendAppFeaturesSchedulesSchemasScheduleRead } from '@/generated';

interface DeleteScheduleDialogProps {
  isOpen: boolean;
  onClose: () => void;
  schedule: BackendAppFeaturesSchedulesSchemasScheduleRead;
  suiteName: string;
}

export function DeleteScheduleDialog({ isOpen, onClose, schedule, suiteName }: DeleteScheduleDialogProps) {
  const deleteScheduleMutation = useDeleteSchedule();

  const handleDelete = async () => {
    try {
      await deleteScheduleMutation.mutateAsync(schedule.id);
      onClose();
    } catch (error) {
      console.error('Error deleting schedule:', error);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete Schedule</DialogTitle>
        </DialogHeader>
        <div className="py-4">
          <p className="mb-4">
            Are you sure you want to delete the schedule for <strong>{suiteName}</strong>?
          </p>
          <p className="text-sm text-gray-500">
            This action cannot be undone.
          </p>
        </div>
        <div className="flex justify-end space-x-2">
          <Button
            variant="ghost"
            onClick={onClose}
            disabled={deleteScheduleMutation.isPending}
          >
            Cancel
          </Button>
          <Button
            variant="destructive"
            onClick={handleDelete}
            disabled={deleteScheduleMutation.isPending}
          >
            {deleteScheduleMutation.isPending ? 'Deleting...' : 'Delete Schedule'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

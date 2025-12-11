import { useEffect } from 'react';
import { Button } from '@shared/ui/button';
import { Input } from '@shared/ui/input';
import { Textarea } from '@shared/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@shared/ui/dialog';
import { useForm } from 'react-hook-form';
import * as z from 'zod';
import { zodResolver } from '@hookform/resolvers/zod';
import { Suite } from '@/features/suites';

// Form schema for suite editing
const formSchema = z.object({
  name: z.string().min(1, { message: "Suite name is required" }),
  description: z.string().optional(),
});

type FormData = z.infer<typeof formSchema>;

interface EditSuiteDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  suite: Suite | null;
  onSave: (data: FormData) => void;
}

export function EditSuiteDialog({
  open,
  onOpenChange,
  suite,
  onSave
}: EditSuiteDialogProps) {
  const { register, handleSubmit, reset, formState: { errors } } = useForm<FormData>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: suite?.name || "",
      description: suite?.description || "",
    },
  });

  // Update form values when suite changes
  useEffect(() => {
    if (suite) {
      reset({
        name: suite.name || "",
        description: suite.description || "",
      });
    }
  }, [suite, reset, open]);

  const handleFormSubmit = (data: FormData) => {
    onSave(data);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle>Edit Suite</DialogTitle>
          <DialogDescription>
            Update your suite information
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit(handleFormSubmit)} className="space-y-6">
          <div className="space-y-2">
            <label className="block text-sm font-medium text-gray-700">
              Suite Name
            </label>
            <Input
              placeholder="Enter suite name"
              {...register("name")}
            />
            {errors.name && (
              <p className="text-sm font-medium text-red-500">
                {errors.name.message}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <label className="block text-sm font-medium text-gray-700">
              Description
            </label>
            <Textarea
              placeholder="Describe your suite (optional)"
              className="min-h-[100px]"
              {...register("description")}
            />
          </div>

          <DialogFooter>
            <Button variant="outline" type="button" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Changes</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

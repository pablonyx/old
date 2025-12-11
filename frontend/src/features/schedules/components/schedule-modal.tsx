'use client';



import { z } from 'zod';
import { useForm, SubmitHandler } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Switch } from '@/shared/ui/switch';
import { useCreateSchedule, useUpdateSchedule } from '@/features/schedules/hooks';
import { useSuites } from '@/features/suites/hooks';
import type { BackendAppFeaturesSchedulesSchemasScheduleRead } from '@/generated';
import type { ScheduleCreate } from '@/features/schedules/api';
import { ScheduleDialog } from './schedule-dialog';

// Zod schema for form validation
const baseScheduleSchema = z.object({
  frequency: z.enum(['custom', 'hourly', 'daily', 'weekly', 'monthly']),
  customCron: z.string().optional(),
  active: z.boolean(),
  timezone: z.string(),
});

const createScheduleSchema = baseScheduleSchema.extend({
  suite_id: z.number().min(1, 'Please select a test suite'),
});

const updateScheduleSchema = baseScheduleSchema.extend({
  suite_id: z.number(),
});

type ScheduleFormValues = z.infer<typeof createScheduleSchema>;

interface ScheduleModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingSchedule?: BackendAppFeaturesSchedulesSchemasScheduleRead;
  defaultSuiteId?: number;
}

export function ScheduleModal({ isOpen, onClose, existingSchedule, defaultSuiteId }: ScheduleModalProps) {
  const { data: suites = [] } = useSuites({});
  const createScheduleMutation = useCreateSchedule();
  const updateScheduleMutation = useUpdateSchedule();

  // Create the form with react-hook-form and zod validation
  const { register, handleSubmit, watch, setValue, formState: { errors } } = useForm<ScheduleFormValues>({
    resolver: zodResolver(existingSchedule ? updateScheduleSchema : createScheduleSchema),
    defaultValues: {
      suite_id: existingSchedule?.suite_id || defaultSuiteId || 0,
      frequency: existingSchedule ? getCronFrequency(existingSchedule.cron) : 'daily',
      customCron: existingSchedule?.cron || '',
      active: existingSchedule?.active !== undefined ? existingSchedule.active : true,
      timezone: existingSchedule?.timezone || 'UTC',
    },
  });

  const frequency = watch('frequency');

  // Convert form frequency selection to cron expression
  const frequencyToCron = (frequency: string, customCron?: string): string => {
    switch (frequency) {
      case 'hourly':
        return '0 * * * *';
      case 'daily':
        return '0 0 * * *';
      case 'weekly':
        return '0 0 * * 0';
      case 'monthly':
        return '0 0 1 * *';
      case 'custom':
        return customCron || '0 0 * * *';
      default:
        return '0 0 * * *';
    }
  };

  // Get frequency from cron expression (for editing)
  function getCronFrequency(cron: string): ScheduleFormValues['frequency'] {
    if (cron.includes('0 * * * *')) return 'hourly';
    if (cron.includes('0 0 * * *')) return 'daily';
    if (cron.includes('0 0 * * 0')) return 'weekly';
    if (cron.includes('0 0 1 * *')) return 'monthly';
    return 'custom';
  }

  // Handle form submission using explicit typing
  const onSubmit: SubmitHandler<ScheduleFormValues> = async (data) => {
    try {
      const scheduleData: ScheduleCreate = {
        suite_id: data.suite_id,
        cron: frequencyToCron(data.frequency, data.customCron),
        timezone: data.timezone,
        active: data.active,
      };

      if (existingSchedule) {
        await updateScheduleMutation.mutateAsync({
          id: existingSchedule.id,
          data: {
            cron: scheduleData.cron,
            timezone: scheduleData.timezone,
            active: scheduleData.active,
          },
        });
      } else {
        await createScheduleMutation.mutateAsync(scheduleData);
      }
      onClose();
    } catch (error) {
      console.error('Error saving schedule:', error);
    }
  };

  const isPending = createScheduleMutation.isPending || updateScheduleMutation.isPending;

  return (
    <ScheduleDialog
      isOpen={isOpen}
      onClose={onClose}
      title={existingSchedule ? 'Edit Schedule' : 'Create Schedule'}
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 mt-2">
        <div className="space-y-2">
          <label className="text-sm font-medium" htmlFor="suite_id">
            Select Test Suite
          </label>
          {errors.suite_id && (
            <p className="text-xs text-red-500">{errors.suite_id.message}</p>
          )}
          {existingSchedule ? (
            // For existing schedules, show the suite name as non-editable
            <div className="p-2 border rounded-md bg-gray-50">
              {suites.find(s => s.id === existingSchedule.suite_id)?.name || `Suite ${existingSchedule.suite_id}`}
              <p className="text-xs text-gray-500 mt-1">
                The test suite cannot be changed after creation
              </p>
            </div>
          ) : (
            // For new schedules, show the dropdown
            <Select
              value={watch('suite_id').toString()}
              onValueChange={(value) => setValue('suite_id', parseInt(value, 10))}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select a test suite" />
              </SelectTrigger>
              <SelectContent>
                {suites.map((suite) => (
                  <SelectItem key={suite.id} value={suite.id.toString()}>
                    {suite.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>

        <div className="space-y-2">
          <label className="text-sm font-medium" htmlFor="frequency">
            Frequency
          </label>
          {errors.frequency && (
            <p className="text-xs text-red-500">{errors.frequency.message}</p>
          )}
          <Select
            value={frequency}
            onValueChange={(value) => setValue('frequency', value as ScheduleFormValues['frequency'])}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select frequency" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="hourly">Hourly</SelectItem>
              <SelectItem value="daily">Daily</SelectItem>
              <SelectItem value="weekly">Weekly</SelectItem>
              <SelectItem value="monthly">Monthly</SelectItem>
              <SelectItem value="custom">Custom Cron</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {frequency === 'custom' && (
          <div className="space-y-2">
            <label className="text-sm font-medium" htmlFor="customCron">
              Custom Cron Expression
            </label>
            {errors.customCron && (
              <p className="text-xs text-red-500">{errors.customCron.message}</p>
            )}
            <Input
              id="customCron"
              {...register('customCron')}
              placeholder="0 0 * * *"
              className="w-full"
            />
            <p className="text-xs text-gray-500">
              Format: minute hour day month weekday (e.g., &apos;0 0 * * *&apos; for daily at midnight)
            </p>
          </div>
        )}

        <div className="space-y-2">
          <label className="text-sm font-medium" htmlFor="timezone">
            Timezone
          </label>
          {errors.timezone && (
            <p className="text-xs text-red-500">{errors.timezone.message}</p>
          )}
          <Select
            value={watch('timezone')}
            onValueChange={(value) => setValue('timezone', value)}
          >
            <SelectTrigger>
              <SelectValue placeholder="Select timezone" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="UTC">UTC</SelectItem>
              <SelectItem value="America/New_York">America/New_York</SelectItem>
              <SelectItem value="America/Los_Angeles">America/Los_Angeles</SelectItem>
              <SelectItem value="Europe/London">Europe/London</SelectItem>
              <SelectItem value="Asia/Tokyo">Asia/Tokyo</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-2">
          <label className="text-sm font-medium" htmlFor="active">
            Active
          </label>
          <div className="flex items-center space-x-2">
            <Switch
              id="active"
              checked={watch('active')}
              onCheckedChange={(checked) => setValue('active', checked)}
            />
            <span>{watch('active') ? 'Enabled' : 'Disabled'}</span>
          </div>
        </div>

        <div className="flex justify-end space-x-2 pt-4">
          <Button
            variant="ghost"
            onClick={onClose}
            disabled={isPending}
            type="button"
          >
            Cancel
          </Button>
          <Button
            variant="primary"
            type="submit"
            disabled={isPending}
          >
            {isPending ? 'Saving...' : existingSchedule ? 'Update Schedule' : 'Create Schedule'}
          </Button>
        </div>
      </form>
    </ScheduleDialog>
  );
}

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import * as api from '../api';
import type { ScheduleUpdate } from '@/generated';
import type { ScheduleCreate } from '../api';



export const useSchedules = () =>
  useQuery({ queryKey: ['schedules'], queryFn: api.fetchSchedules });

export const useCreateSchedule = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ScheduleCreate) => api.createSchedule(body),
    onSuccess: () => {
      toast.success('Schedule created');
      qc.invalidateQueries({ queryKey: ['schedules'] });
    },
    onError: (e: Error) => {
      toast.error(e.message);
    },
  });
};

export const useUpdateSchedule = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: ScheduleUpdate }) =>
      api.updateSchedule(id, data),
    onSuccess: () => {
      toast.success('Schedule updated');
      qc.invalidateQueries({ queryKey: ['schedules'] });
    },
    onError: (e: Error) => {
      toast.error(e.message);
    },
  });
};

export const useDeleteSchedule = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: number) => api.deleteSchedule(id),
    onSuccess: () => {
      toast.success('Schedule deleted');
      qc.invalidateQueries({ queryKey: ['schedules'] });
    },
    onError: (e: Error) => {
      toast.error(e.message);
    },
  });
};

export { useTimezone } from './useTimezone';

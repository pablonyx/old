import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { http as api } from '@/shared/api/client';

export interface File {
  id: number;
  name: string;
  url?: string;
  size?: number;
  description?: string;
  created_at: string;
}

export function useFiles({ ids }: { ids: number[] }) {
  return useQuery<File[]>({
    queryKey: ['files', ids],
    queryFn: async () => {
      if (ids.length === 0) return [];
      const response = await api.get('/api/v1/files', {
        params: { ids: ids.join(',') }
      });
      return response.data;
    },
    enabled: ids.length > 0,
  });
}

export function useFileUpload() {
  const queryClient = useQueryClient();

  return useMutation<File, Error, FormData>({
    mutationFn: async (formData: FormData) => {
      const response = await api.post('/api/v1/files/upload', formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
      });
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['files'] });
    },
  });
}

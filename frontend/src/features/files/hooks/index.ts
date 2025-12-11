import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import * as api from '../api';
import type { FileLibraryUpdate } from '../api';

export const useFiles = () =>
  useQuery({
    queryKey: ['files'],
    queryFn: api.fetchFiles,
    staleTime: 30000 // Cache for 30 seconds
  });

export const useFile = (fileId: string) =>
  useQuery({
    queryKey: ['files', fileId],
    queryFn: () => api.fetchFile(fileId),
    enabled: !!fileId,
    staleTime: 60000 // Cache individual files for 1 minute
  });

export const useDownloadUrl = (fileId: string) =>
  useQuery({
    queryKey: ['files', fileId, 'download-url'],
    queryFn: () => api.getDownloadUrl(fileId),
    enabled: !!fileId,
    staleTime: 300000 // Cache download URLs for 5 minutes
  });

export const useUploadFile = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (file: File) => {
      // Step 1: Request upload URL
      const response = await api.requestFileUpload(
        file.name,
        file.type || 'application/octet-stream',
        file.size,
        file.name
      );

      // Step 2: Upload to S3
      await api.uploadFileToS3(file, response.upload_url);

      return response.file;
    },
    onSuccess: () => {
      toast.success('File uploaded successfully');
      queryClient.invalidateQueries({ queryKey: ['files'] });
    },
    onError: (error: Error) => {
      toast.error(`Upload failed: ${error.message}`);
    }
  });
};

export const useDeleteFile = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: api.deleteFile,
    onSuccess: () => {
      toast.success('File deleted');
      queryClient.invalidateQueries({ queryKey: ['files'] });
    },
    onError: (error: any) => {
      const message = error.message || 'Failed to delete file';
      toast.error(message);
    }
  });
};

export const useUpdateFileMetadata = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ fileId, update }: { fileId: string; update: FileLibraryUpdate }) =>
      api.updateFileMetadata(fileId, update),
    onSuccess: (updatedFile) => {
      toast.success('File metadata updated');
      queryClient.invalidateQueries({ queryKey: ['files'] });
      queryClient.invalidateQueries({ queryKey: ['files', updatedFile.id] });
    },
    onError: (error: any) => {
      const message = error.message || 'Failed to update file metadata';
      toast.error(message);
    }
  });
};

export const useBulkUpdateReferences = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: api.bulkUpdateReferences,
    onSuccess: () => {
      toast.success('File references updated');
      queryClient.invalidateQueries({ queryKey: ['files'] });
      // Also invalidate other queries that might reference files
      queryClient.invalidateQueries({ queryKey: ['tests'] });
      queryClient.invalidateQueries({ queryKey: ['suites'] });
    },
    onError: (error: any) => {
      const message = error.message || 'Failed to update file references';
      toast.error(message);
    }
  });
};

export const useBulkDeleteFiles = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (fileIds: string[]) => api.bulkDeleteFiles({ file_ids: fileIds }),
    onSuccess: (response) => {
      if (response.deleted_count > 0) {
        toast.success(response.message);
      } else {
        toast.warning(response.message);
      }
      queryClient.invalidateQueries({ queryKey: ['files'] });
      // Also invalidate other queries that might reference files
      queryClient.invalidateQueries({ queryKey: ['tests'] });
      queryClient.invalidateQueries({ queryKey: ['suites'] });
    },
    onError: (error: any) => {
      const message = error.message || 'Failed to delete files';
      toast.error(message);
    }
  });
};

export * from './useOrgFiles';

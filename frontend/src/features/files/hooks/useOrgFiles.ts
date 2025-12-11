import { useQuery } from '@tanstack/react-query';

import { apiConfig } from '@/shared/api/client';
import { FileLibraryApi } from '@/generated';

const filesApi = new FileLibraryApi(apiConfig);

export function useOrgFiles() {
  return useQuery({
    queryKey: ['org-files'],
    queryFn: async () => {
      return await filesApi.listFilesApiV1FilesGet();
    }
  });
}

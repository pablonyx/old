import { useQuery, useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import * as api from '../api';
import type {
  SuiteExportResponse,
  TestExportResponse
} from '@/generated';

/* ------ Playwright exports ------ */
export const useExportTestToPlaywright = (slug: string, branch?: string) =>
  useQuery<TestExportResponse>({
    queryKey: ['export', 'test', 'playwright', slug, branch],
    queryFn: () => api.exportTestToPlaywright({ slug, branch }),
    enabled: !!slug,
  });

export const useExportSuiteToPlaywright = (suiteId: number) =>
  useQuery<SuiteExportResponse>({
    queryKey: ['export', 'suite', 'playwright', suiteId],
    queryFn: () => api.exportSuiteToPlaywright({ suiteId }),
    enabled: !!suiteId,
  });

/* ------ Downloads ------ */
// These are implemented as mutations since they initiate file downloads
// rather than fetching data for display
export const useDownloadPlaywrightTest = () => {
  return useMutation({
    mutationFn: ({ slug, branch }: { slug: string; branch?: string }) =>
      api.downloadPlaywrightTestFile(slug, branch),
    onSuccess: () => {
      toast.success('Test download started');
    },
    onError: (error: Error) => {
      toast.error(`Download failed: ${error.message}`);
    },
  });
};

export const useDownloadPlaywrightSuite = () => {
  return useMutation({
    mutationFn: ({ suiteId }: { suiteId: number }) =>
      api.downloadPlaywrightSuiteFile(suiteId),
    onSuccess: () => {
      toast.success('Suite download started');
    },
    onError: (error: Error) => {
      toast.error(`Download failed: ${error.message}`);
    },
  });
};

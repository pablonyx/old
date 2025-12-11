import { makeClient } from '@/shared/api/client';
import { http } from '@/shared/api/http';  // axios instance with baseURL/cookies
import {
  ExportApi,
  ExportSuiteToPlaywrightApiV1ExportPlaywrightSuiteSuiteIdGetRequest,
  ExportTestToPlaywrightApiV1ExportPlaywrightSlugGetRequest,
  DownloadPlaywrightTestApiV1ExportPlaywrightSlugDownloadGetRequest
} from '@/generated';

const sdk = makeClient(ExportApi);

/* queries -------------------------------------------------- */
// Export test to Playwright
export const exportTestToPlaywright = (params: ExportTestToPlaywrightApiV1ExportPlaywrightSlugGetRequest) =>
  sdk.exportTestToPlaywrightApiV1ExportPlaywrightSlugGet(params);

// Export suite to Playwright
export const exportSuiteToPlaywright = (params: ExportSuiteToPlaywrightApiV1ExportPlaywrightSuiteSuiteIdGetRequest) =>
  sdk.exportSuiteToPlaywrightApiV1ExportPlaywrightSuiteSuiteIdGet(params);

/* downloads ------------------------------------------------ */
// Download test as Playwright project
export const downloadPlaywrightTest = (params: DownloadPlaywrightTestApiV1ExportPlaywrightSlugDownloadGetRequest) =>
  sdk.downloadPlaywrightTestApiV1ExportPlaywrightSlugDownloadGet(params);

// Direct download method for test projects
export const downloadPlaywrightTestFile = async (slug: string, branch?: string) => {
  const url = `/api/v1/export/playwright/${slug}/download${branch ? `?branch=${branch}` : ''}`;
  const { data, headers } = await http.get(
    url,
    { responseType: 'blob', withCredentials: true },
  );

  const disposition = headers['content-disposition'] as string | undefined;
  const filename =
    disposition?.match(/filename="?([^"]+)"?/)?.[1] ??
    `${slug}_playwright.zip`;

  const blob = new Blob([data], { type: 'application/zip' });
  const downloadUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = downloadUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(downloadUrl);
};

// Download suite as Playwright project
// NOTE: the SDK swallows the blob – we need custom download logic.
export const downloadPlaywrightSuiteFile = async (suiteId: number) => {
  const { data, headers } = await http.get(
    `/api/v1/export/playwright/suite/${suiteId}/download`,
    { responseType: 'blob', withCredentials: true },
  );

  const disposition = headers['content-disposition'] as string | undefined;
  const filename =
    disposition?.match(/filename="?([^"]+)"?/)?.[1] ??
    `suite_${suiteId}_playwright.zip`;

  const blob = new Blob([data], { type: 'application/zip' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
};

/* raw sdk fallback ----------------------------------------- */
export { sdk as _sdk };  // if some edge/server code needs the full class, import this.

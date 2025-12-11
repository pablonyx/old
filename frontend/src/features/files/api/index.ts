import { makeClient } from '@/shared/api/client';
import {
  FileLibraryApi,
  FileLibraryOut,
  FileUploadResponse,
  FileLibraryUpdate,
  BulkUpdateRequest,
  BulkDeleteRequest,
} from '@/generated';

const sdk = makeClient(FileLibraryApi);

/* queries -------------------------------------------------- */
export const fetchFiles = () => sdk.listFilesApiV1FilesGet();
export const fetchFile = (fileId: string) => sdk.getFileApiV1FilesFileIdGet({ fileId });
export const getDownloadUrl = (fileId: string) => sdk.getDownloadUrlApiV1FilesFileIdDownloadUrlGet({ fileId });

/* mutations ------------------------------------------------ */
export const requestFileUpload = (
  fileName: string,
  contentType: string,
  size: number,
  displayName?: string
) => sdk.requestFileUploadApiV1FilesUploadRequestPost({
  fileName,
  contentType,
  size,
  displayName
});

export const deleteFile = (fileId: string) => sdk.deleteFileEndpointApiV1FilesFileIdDelete({ fileId });

export const updateFileMetadata = (fileId: string, update: FileLibraryUpdate) =>
  sdk.updateFileMetadataApiV1FilesFileIdPatch({ fileId, fileLibraryUpdate: update });

export const bulkUpdateReferences = (bulkUpdateRequest: BulkUpdateRequest) =>
  sdk.bulkUpdateFileReferencesApiV1FilesBulkUpdatePost({ bulkUpdateRequest });

export const bulkDeleteFiles = (bulkDeleteRequest: BulkDeleteRequest) =>
  sdk.bulkDeleteFilesEndpointApiV1FilesBulkDeletePost({ bulkDeleteRequest });

/* S3 upload helper ----------------------------------------- */
export const uploadFileToS3 = async (file: File, uploadUrl: string) => {
  const response = await fetch(uploadUrl, {
    method: 'PUT',
    body: file,
    headers: {
      'Content-Type': file.type,
      'Content-Length': file.size.toString(),
    },
  });

  if (!response.ok) {
    throw new Error(`S3 upload failed: ${response.statusText}`);
  }
};

/* raw sdk fallback ----------------------------------------- */
export { sdk as _sdk };      // if some edge/server code needs the full class, import this.

/* re-export types ------------------------------------------ */
export type { FileLibraryOut, FileUploadResponse, FileLibraryUpdate, BulkUpdateRequest };

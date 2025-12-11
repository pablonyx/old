'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { DashboardLayout } from '@/shared/ui/dashboard-layout';
import { SearchInput } from '@/shared/ui/search-input';
import { ConfirmationModal } from '@/shared/ui/confirmation-modal';
import { EmptyState } from '@/shared/ui/empty-state';
import { Badge } from '@/shared/ui/badge';
import { BasicLoader } from '@/shared/ui/loader';
import { Table, TableBody, TableHead, TableHeader, TableRow, TableCell } from '@shared/ui/table';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import {
  Upload,
  File,
  MoreHorizontal,
  Download,
  Trash2,
  AlertCircle
} from 'lucide-react';
import { useFiles, useUploadFile, useDeleteFile } from '@/features/files/hooks/index';
import { getDownloadUrl } from '@/features/files/api';
import { formatFileSize, formatRelativeTime } from '@/shared/utils/utils';
import { toast } from 'sonner';
import { Title } from '@/shared/ui/Title';

export default function FilesPage() {
  const [searchTerm, setSearchTerm] = useState('');
  const [uploadDialogOpen, setUploadDialogOpen] = useState(false);
  const [fileToDelete, setFileToDelete] = useState<any>(null);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [uploadingFiles, setUploadingFiles] = useState<string[]>([]);
  const dragCounterRef = useRef(0);

  const { data: files = [], refetch, isLoading, error } = useFiles();
  const uploadFile = useUploadFile();
  const deleteFile = useDeleteFile();

  // Filter files based on search term
  const filteredFiles = files.filter(file =>
    file.display_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
    file.file_name.toLowerCase().includes(searchTerm.toLowerCase())
  );


  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;

    await handleMultipleFileUploads(Array.from(files));
    setUploadDialogOpen(false);
    // Reset input
    event.target.value = '';
  };

  const handleMultipleFileUploads = useCallback(async (files: File[]) => {
    const fileNames = files.map(f => f.name);
    setUploadingFiles(fileNames);

    try {
      // Upload files sequentially to avoid overwhelming the server
      for (const file of files) {
        await uploadFile.mutateAsync(file);
        setUploadingFiles(prev => prev.filter(name => name !== file.name));
      }
    } catch (error) {
      console.error('Upload failed:', error);
      setUploadingFiles([]);
    }
  }, [uploadFile]);

  // Drag and drop handlers
  const handleDragEnter = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current++;
    if (e.dataTransfer?.items && e.dataTransfer.items.length > 0) {
      setIsDragOver(true);
    }
  };

  const handleDragLeave = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    dragCounterRef.current--;
    if (dragCounterRef.current === 0) {
      setIsDragOver(false);
    }
  };

  const handleDragOver = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleDrop = useCallback(async (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    dragCounterRef.current = 0;

    const files = e.dataTransfer?.files;
    if (files && files.length > 0) {
      await handleMultipleFileUploads(Array.from(files));
    }
  }, [handleMultipleFileUploads]);


  // Set up global drag and drop listeners
  useEffect(() => {
    const preventDefaults = (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
    };

    // Add event listeners to document
    document.addEventListener('dragenter', handleDragEnter);
    document.addEventListener('dragleave', handleDragLeave);
    document.addEventListener('dragover', handleDragOver);
    document.addEventListener('drop', handleDrop);

    // Prevent default drag behaviors
    document.addEventListener('dragover', preventDefaults);
    document.addEventListener('drop', preventDefaults);

    return () => {
      document.removeEventListener('dragenter', handleDragEnter);
      document.removeEventListener('dragleave', handleDragLeave);
      document.removeEventListener('dragover', handleDragOver);
      document.removeEventListener('drop', handleDrop);
      document.removeEventListener('dragover', preventDefaults);
      document.removeEventListener('drop', preventDefaults);
    };
  }, [handleDrop]);

  const handleDownload = async (file: any) => {
    try {
      const data = await getDownloadUrl(file.id);

      if (!data.download_url) {
        toast.error('Download URL not available');
        return;
      }

      // Create download link
      const link = document.createElement('a');
      link.href = data.download_url;
      link.download = file.file_name;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      toast.success('Download started');
    } catch {
      toast.error('Failed to download file');
    }
  };

  const handleDeleteFile = (file: any) => {
    if ((file.reference_count || 0) > 0) {
      toast.error(`Cannot delete file. It is used in ${file.reference_count} test(s).`);
      return;
    }
    setFileToDelete(file);
    setShowDeleteModal(true);
  };

  const confirmDeleteFile = async () => {
    if (!fileToDelete) return;

    try {
      await deleteFile.mutateAsync(fileToDelete.id);
    } catch (error) {
      console.error('Delete failed:', error);
    } finally {
      setShowDeleteModal(false);
      setFileToDelete(null);
    }
  };

  return (
    <div className={`${isDragOver ? 'bg-gray-50/50' : ''} min-h-screen transition-all duration-200`}>
      {isDragOver && (
        <div className="fixed inset-0 bg-white/80 backdrop-blur-sm z-40 flex items-center justify-center">
          <div className="bg-white rounded-lg border border-gray-200 shadow-sm p-6 text-center">
            <Upload className="mx-auto h-12 w-12 text-gray-400 mb-3" />
            <h3 className="text-lg font-medium text-gray-900 mb-1">Drop files to upload</h3>
            <p className="text-sm text-gray-500">Release to upload {uploadingFiles.length > 0 ? 'additional ' : ''}files</p>
          </div>
        </div>
      )}
    <DashboardLayout
      breadcrumbs={[
        { label: 'Files' }
      ]}
    >
      <div className="flex items-center mt-6 justify-between mb-4">
        <Title removeMargin title="Files" />
        <Button
          variant="primary"
          size="sm"
          onClick={() => setUploadDialogOpen(true)}
        >
          <Upload className="h-4 w-4 mr-2" />
          Upload File
        </Button>
      </div>
      <div className="flex items-center gap-4 mb-4">
        <SearchInput
          value={searchTerm}
          onChange={setSearchTerm}
          placeholder="Search files..."
          className="max-w-md flex-grow"
        />
      </div>
      {isLoading ? (
        <div className="p-8 text-center">
          <p className="text-gray-500">Loading files...</p>
        </div>
      ) : error ? (
        <div className="flex flex-col items-center p-8 text-center text-red-500">
          <AlertCircle className="mb-2 h-8 w-8" />
          <p>Error loading files. Please try again.</p>
          <Button
            variant="secondary"
            size="sm"
            className="mt-4"
            onClick={() => {
              setSearchTerm('');
              refetch();
            }}
          >
            Reset and try again
          </Button>
        </div>
      ) : filteredFiles.length === 0 ? (
        <EmptyState
          icon={File}
          title={searchTerm ? 'No files match your search' : 'No files yet'}
          description={
            searchTerm
              ? 'Try adjusting your search terms'
              : 'Upload files to use in your test file upload steps. Click anywhere or drag files here.'
          }
          action={
            !searchTerm
              ? {
                  label: 'Upload Files',
                  onClick: () => setUploadDialogOpen(true),
                }
              : undefined
          }
          clickable={!searchTerm}
          onCardClick={() => !searchTerm && setUploadDialogOpen(true)}
        />
      ) : (
        // List view - Table format
        <Table>
          <TableHeader>
            <TableRow isHeader>
              <TableHead>
                Name
              </TableHead>
              <TableHead className="text-right">
                Size
              </TableHead>
              <TableHead>
                Type
              </TableHead>
              <TableHead>
                Uploaded
              </TableHead>
              <TableHead className="text-center">
                Usage
              </TableHead>
              <TableHead>
                Actions
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredFiles.map(file => (
              <TableRow key={file.id}>
                <TableCell className="whitespace-nowrap">
                        <div className="flex items-center">
                          <File className="h-5 w-5 text-gray-400 mr-3" />
                          <div>
                            <div className="text-sm font-medium text-gray-900">
                              {file.display_name}
                            </div>
                            {file.file_name !== file.display_name && (
                              <div className="text-xs text-gray-500">{file.file_name}</div>
                            )}
                          </div>
                        </div>
                </TableCell>
                <TableCell className="text-sm whitespace-nowrap text-right text-gray-500">
                  {formatFileSize(file.size_bytes)}
                </TableCell>
                <TableCell className="text-sm whitespace-nowrap text-gray-500">
                  <span className="font-mono text-xs">
                    {file.content_type?.split('/')[1] || 'unknown'}
                  </span>
                </TableCell>
                <TableCell className="text-sm whitespace-nowrap text-gray-500">
                  {formatRelativeTime(file.created_at)}
                </TableCell>
                <TableCell className="text-sm whitespace-nowrap text-center">
                  {(file.reference_count || 0) > 0 ? (
                    <Badge variant="secondary">
                      {file.reference_count} test{(file.reference_count || 0) > 1 ? 's' : ''}
                    </Badge>
                  ) : (
                    <span className="text-gray-400">Unused</span>
                  )}
                </TableCell>
                <TableCell className="text-sm whitespace-nowrap">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onClick={() => handleDownload(file)}>
                              <Download className="mr-2 h-4 w-4" />
                              Download
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => handleDeleteFile(file)}
                              disabled={(file.reference_count || 0) > 0}
                              className="text-red-600 focus:text-red-600"
                            >
                              <Trash2 className="mr-2 h-4 w-4" />
                              Delete
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      {/* Upload Dialog */}
      <Dialog open={uploadDialogOpen} onOpenChange={setUploadDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Upload New File</DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            <div className="border-2 border-dashed border-gray-300 rounded-lg p-8">
              <Label htmlFor="file-upload" className="cursor-pointer">
                <div className="text-center">
                  <Upload className="mx-auto h-12 w-12 text-gray-400" />
                  <div className="mt-4">
                    <span className="text-lg font-medium text-blue-600 hover:text-blue-500">
                      Choose files to upload
                    </span>
                    <p className="text-sm text-gray-500 mt-2">
                      Max 50MB per file • PDF, Images, Documents, CSV, JSON, XML
                    </p>
                  </div>
                </div>
              </Label>
              <Input
                id="file-upload"
                type="file"
                multiple
                className="hidden"
                onChange={handleFileUpload}
                disabled={uploadFile.isPending || uploadingFiles.length > 0}
                accept=".pdf,.jpg,.jpeg,.png,.gif,.webp,.csv,.txt,.doc,.docx,.xls,.xlsx,.zip,.json,.xml"
              />
            </div>

            {(uploadFile.isPending || uploadingFiles.length > 0) && (
              <div className="text-center">
                <BasicLoader size={32} color="#2563EB" className="mx-auto" />
                <p className="text-sm text-gray-500 mt-2">
                  {uploadingFiles.length > 0
                    ? `Uploading ${uploadingFiles.length} file${uploadingFiles.length > 1 ? 's' : ''}...`
                    : 'Uploading...'
                  }
                </p>
                {uploadingFiles.length > 0 && (
                  <div className="mt-2 text-xs text-gray-400">
                    {uploadingFiles.map(fileName => (
                      <div key={fileName}>{fileName}</div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Modal */}
      {showDeleteModal && fileToDelete && (
        <ConfirmationModal
          entityType="File"
          entityName={fileToDelete.display_name}
          onClose={() => {
            setShowDeleteModal(false);
            setFileToDelete(null);
          }}
          onSubmit={confirmDeleteFile}
          actionButtonText="Delete"
          variant="destructive"
        />
      )}
    </DashboardLayout>
    </div>
  );
}

'use client';

import { useState } from 'react';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Label } from '@/shared/ui/label';
import { Badge } from '@/shared/ui/badge';
import { BasicLoader } from '@/shared/ui/loader';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from '@/shared/ui/dialog';
import {
  Upload,
  File,
  X,
  ExternalLink,
  RefreshCw
} from 'lucide-react';
import { useFiles, useUploadFile } from '../hooks/index';
import { getDownloadUrl } from '../api';
import { formatFileSize, formatRelativeTime } from '@/shared/utils/utils';
import { toast } from 'sonner';
import type { FileRead, FileLibraryOut } from '@/generated';

// Normalized file interface that works with both FileRead and FileLibraryOut
interface NormalizedFile {
  id: string;
  display_name: string;
  size_bytes: number;
  content_type: string;
  created_at: Date;
  reference_count?: number;
}

interface FilePickerProps {
  value: string[]; // Array of file IDs
  onChange: (fileIds: string[]) => void;
  multiple?: boolean;
  label?: string;
  placeholder?: string;
  availableFiles?: FileRead[]; // Restrict to specific files if provided
}

// Helper to normalize different file types to a common interface
const normalizeFile = (file: FileRead | FileLibraryOut): NormalizedFile => {
  if ('display_name' in file) {
    // FileLibraryOut
    return {
      id: file.id,
      display_name: file.display_name,
      size_bytes: file.size_bytes,
      content_type: file.content_type || '',
      created_at: file.created_at,
      reference_count: file.reference_count
    };
  } else {
    // FileRead
    return {
      id: file.id,
      display_name: file.file_name,
      size_bytes: file.size_bytes,
      content_type: file.content_type,
      created_at: file.created_at,
      reference_count: 0
    };
  }
};

export default function FilePicker({
  value = [],
  onChange,
  multiple = false,
  label = "Files",
  placeholder = "Select files...",
  availableFiles
}: FilePickerProps) {
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const { data: allFiles = [], refetch, isLoading } = useFiles();

  // Use availableFiles if provided, otherwise use all files, and normalize them
  const files = (availableFiles || allFiles).map(normalizeFile);
  const uploadFile = useUploadFile();

  // Get selected files from the library
  const selectedFiles = files.filter(file => value.includes(file.id));

  const handleFileSelect = (fileId: string) => {
    if (multiple) {
      if (value.includes(fileId)) {
        onChange(value.filter(id => id !== fileId));
      } else {
        onChange([...value, fileId]);
      }
    } else {
      onChange([fileId]);
      setIsDialogOpen(false);
    }
  };

  const handleRemoveFile = (fileId: string) => {
    onChange(value.filter(id => id !== fileId));
  };

  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    try {
      const uploadedFile = await uploadFile.mutateAsync(file);
      toast.success(`Uploaded ${uploadedFile.display_name}`);

      // Add to selection
      if (multiple) {
        onChange([...value, uploadedFile.id]);
      } else {
        onChange([uploadedFile.id]);
      }

      // Reset input
      event.target.value = '';
    } catch (error) {
      console.error('Upload failed:', error);
    }
  };

  const handleDownload = async (file: any) => {
    try {
      const data = await getDownloadUrl(file.id);

      if (!data.download_url) {
        toast.error('Download URL not available');
        return;
      }

      // Open download in new tab
      window.open(data.download_url, '_blank');
    } catch {
      toast.error('Failed to download file');
    }
  };

  return (
    <div className="space-y-2">
      {label && <Label>{label}</Label>}

      {/* Selected files display */}
      {selectedFiles.length > 0 && (
        <div className="space-y-2">
          {selectedFiles.map(file => (
            <div key={file.id} className="flex items-center justify-between p-2 border rounded">
              <div className="flex items-center space-x-2">
                <File className="h-4 w-4" />
                <span className="text-sm font-medium">{file.display_name}</span>
                <span className="text-xs text-gray-500">
                  {formatFileSize(file.size_bytes)}
                </span>
              </div>
              <div className="flex items-center space-x-1">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleDownload(file)}
                >
                  <ExternalLink className="h-3 w-3" />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleRemoveFile(file.id)}
                >
                  <X className="h-3 w-3" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* File selection trigger */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogTrigger asChild>
          <Button variant="outline" className="w-full justify-start">
            <File className="h-4 w-4 mr-2" />
            {selectedFiles.length === 0 ? placeholder :
             multiple ? `${selectedFiles.length} file(s) selected` : selectedFiles[0].display_name}
          </Button>
        </DialogTrigger>

        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center justify-between">
              Select Files
              <Button
                variant="ghost"
                size="sm"
                onClick={() => refetch()}
                disabled={isLoading}
              >
                {isLoading ? <BasicLoader size={16} color="currentColor" className="inline-block" /> : <RefreshCw className="h-4 w-4" />}
              </Button>
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4">
            {/* Upload new file */}
            <div className="border-2 border-dashed border-gray-300 rounded-lg p-4">
              <Label htmlFor="file-upload" className="cursor-pointer">
                <div className="text-center">
                  <Upload className="mx-auto h-8 w-8 text-gray-400" />
                  <div className="mt-2">
                    <span className="text-sm font-medium text-blue-600 hover:text-blue-500">
                      Upload new file
                    </span>
                    <p className="text-xs text-gray-500 mt-1">
                      Max 50MB • PDF, Images, Documents, CSV, JSON
                    </p>
                  </div>
                </div>
              </Label>
              <Input
                id="file-upload"
                type="file"
                className="hidden"
                onChange={handleFileUpload}
                disabled={uploadFile.isPending}
                accept=".pdf,.jpg,.jpeg,.png,.gif,.webp,.csv,.txt,.doc,.docx,.xls,.xlsx,.zip,.json,.xml"
              />
            </div>

            {/* Restriction notice */}
            {availableFiles && (
              <div className="p-3 bg-blue-50 border border-blue-200 rounded-md">
                <p className="text-sm text-blue-800">
                  📁 Only files associated with this test are available for FILE_UPLOAD steps.
                  {files.length === 0 && " No files are currently associated with this test."}
                </p>
              </div>
            )}

            {/* File library */}
            <div className="max-h-96 overflow-y-auto space-y-2">
              {files.length === 0 ? (
                <p className="text-center text-gray-500 py-8">
                  {availableFiles
                    ? "No files are associated with this test yet."
                    : "No files in your library yet. Upload one above."
                  }
                </p>
              ) : (
                files.map(file => {
                  const isSelected = value.includes(file.id);
                  return (
                    <div
                      key={file.id}
                      className={`p-3 border rounded cursor-pointer hover:bg-gray-50 ${
                        isSelected ? 'border-blue-500 bg-blue-50' : ''
                      }`}
                      onClick={() => handleFileSelect(file.id)}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center space-x-3">
                          <File className="h-5 w-5 text-gray-400" />
                          <div>
                            <div className="font-medium text-sm">{file.display_name}</div>
                            <div className="text-xs text-gray-500">
                              {formatFileSize(file.size_bytes)} • {formatRelativeTime(file.created_at)}
                              {(file.reference_count || 0) > 0 && (
                                <Badge variant="secondary" className="ml-2">
                                  Used in {file.reference_count} test{(file.reference_count || 0) > 1 ? 's' : ''}
                                </Badge>
                              )}
                            </div>
                          </div>
                        </div>
                        {isSelected && (
                          <Badge variant="default">Selected</Badge>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Action buttons */}
            <div className="flex justify-end space-x-2">
              <Button variant="outline" onClick={() => setIsDialogOpen(false)}>
                Cancel
              </Button>
              <Button onClick={() => setIsDialogOpen(false)} disabled={value.length === 0}>
                Select {value.length > 0 ? `(${value.length})` : ''}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

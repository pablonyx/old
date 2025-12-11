'use client';

import { useState } from 'react';
import { Upload, FileText, X, Download, Loader2 } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Card } from '@/shared/ui/card';
import { Alert, AlertDescription } from '@/shared/ui/alert';
import { useUploadFile as useFileUpload } from '@/features/files/hooks/index';
import { useFiles, type File as FileType } from '@/features/files/hooks';

interface FileAttachmentsProps {
  flowId: string;
  fileIds: number[];
  onUpdate: (fileIds: number[]) => void;
  readOnly?: boolean;
}

export function FileAttachments({ flowId, fileIds, onUpdate, readOnly = false }: FileAttachmentsProps) {
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const uploadMutation = useFileUpload();
  const { data: files = [] } = useFiles({ ids: fileIds });

  const handleFileSelect = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = event.target.files;
    if (!selectedFiles || selectedFiles.length === 0) return;

    setUploading(true);
    setError(null);

    try {
      const uploadPromises = Array.from(selectedFiles).map(async (file) => {
        return uploadMutation.mutateAsync(file);
      });

      const uploadedFiles = await Promise.all(uploadPromises);
      const newFileIds = uploadedFiles.map(f => parseInt(f.id));

      onUpdate([...fileIds, ...newFileIds]);
    } catch (err) {
      console.error('Error uploading files:', err);
      setError('Failed to upload files. Please try again.');
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveFile = (fileId: number) => {
    onUpdate(fileIds.filter(id => id !== fileId));
  };

  const handleDownloadFile = (file: FileType) => {
    // Create a temporary link to download the file
    const link = document.createElement('a');
    link.href = file.url || '#';
    link.download = file.name;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-lg font-medium">Attached Files</h3>
        {!readOnly && (
          <div className="relative">
            <input
              type="file"
              id={`file-upload-${flowId}`}
              multiple
              onChange={handleFileSelect}
              className="sr-only"
              disabled={uploading}
            />
            <label htmlFor={`file-upload-${flowId}`}>
              <Button
                variant="outline"
                size="sm"
                disabled={uploading}
                asChild
              >
                <span>
                  {uploading ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Uploading...
                    </>
                  ) : (
                    <>
                      <Upload className="h-4 w-4 mr-2" />
                      Upload Files
                    </>
                  )}
                </span>
              </Button>
            </label>
          </div>
        )}
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {files.length === 0 ? (
        <Card className="p-8 text-center">
          <FileText className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
          <p className="text-sm text-muted-foreground">
            No files attached to this flow yet.
          </p>
          {!readOnly && (
            <p className="text-xs text-muted-foreground mt-2">
              Upload test data, configuration files, or any relevant documentation.
            </p>
          )}
        </Card>
      ) : (
        <div className="grid gap-2">
          {files.map((file) => (
            <Card
              key={file.id}
              className="flex items-center justify-between p-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <FileText className="h-5 w-5 text-muted-foreground flex-shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{file.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {file.size ? `${(file.size / 1024).toFixed(1)} KB` : 'Unknown size'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => handleDownloadFile(file)}
                >
                  <Download className="h-4 w-4" />
                </Button>
                {!readOnly && (
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => handleRemoveFile(file.id)}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

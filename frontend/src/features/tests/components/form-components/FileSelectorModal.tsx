import { useState, useMemo } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/shared/ui/dialog';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Checkbox } from '@/shared/ui/checkbox';
import { Search, FileText, FileSpreadsheet, FileImage, File } from 'lucide-react';
import type { FileLibraryOut } from '@/generated';
import { cn } from '@/lib/utils';

interface FileSelectorModalProps {
  isOpen: boolean;
  onClose: () => void;
  files: FileLibraryOut[];
  selectedFileIds: string[];
  onSelectFiles: (fileIds: string[]) => void;
}

const getFileIcon = (fileName: string) => {
  const extension = fileName.split('.').pop()?.toLowerCase();
  switch (extension) {
    case 'csv':
    case 'xlsx':
    case 'xls':
      return FileSpreadsheet;
    case 'png':
    case 'jpg':
    case 'jpeg':
    case 'gif':
      return FileImage;
    case 'txt':
    case 'json':
    case 'xml':
      return FileText;
    default:
      return File;
  }
};

export function FileSelectorModal({
  isOpen,
  onClose,
  files,
  selectedFileIds,
  onSelectFiles,
}: FileSelectorModalProps) {
  const [search, setSearch] = useState('');
  const [tempSelectedIds, setTempSelectedIds] = useState<string[]>(selectedFileIds);

  const filteredFiles = useMemo(() => {
    if (!search) return files;
    const searchLower = search.toLowerCase();
    return files.filter(file =>
      file.display_name.toLowerCase().includes(searchLower) ||
      file.file_name.toLowerCase().includes(searchLower)
    );
  }, [files, search]);

  const handleToggle = (fileId: string) => {
    setTempSelectedIds(prev =>
      prev.includes(fileId)
        ? prev.filter(id => id !== fileId)
        : [...prev, fileId]
    );
  };

  const handleConfirm = () => {
    onSelectFiles(tempSelectedIds);
    onClose();
  };

  const handleCancel = () => {
    setTempSelectedIds(selectedFileIds);
    onClose();
  };

  return (
    <Dialog open={isOpen} onOpenChange={handleCancel}>
      <DialogContent className="max-w-2xl max-h-[80vh]">
        <DialogHeader>
          <DialogTitle>Select Files</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search files..."
              className="pl-10"
            />
          </div>

          <div className="border rounded-lg max-h-[400px] overflow-y-auto">
            {filteredFiles.length === 0 ? (
              <div className="p-8 text-center text-gray-500">
                {search ? 'No files found matching your search' : 'No files available'}
              </div>
            ) : (
              <div className="divide-y">
                {filteredFiles.map((file) => {
                  const Icon = getFileIcon(file.file_name);
                  const isSelected = tempSelectedIds.includes(file.id);

                  return (
                    <label
                      key={file.id}
                      className={cn(
                        "flex items-center p-4 cursor-pointer hover:bg-gray-50 transition-colors",
                        isSelected && "bg-blue-50"
                      )}
                    >
                      <Checkbox
                        checked={isSelected}
                        onCheckedChange={() => handleToggle(file.id)}
                        className="mr-3"
                      />
                      <Icon className="h-5 w-5 text-gray-400 mr-3" />
                      <div className="flex-1 min-w-0">
                        <div className="font-medium text-sm text-gray-900">
                          {file.display_name}
                        </div>
                        <div className="text-xs text-gray-500">
                          {file.file_name}
                        </div>
                      </div>
                      {/* File size display removed as file_size is not in the schema */}
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          <div className="text-sm text-gray-600">
            {tempSelectedIds.length} file{tempSelectedIds.length !== 1 ? 's' : ''} selected
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={handleCancel}>
            Cancel
          </Button>
          <Button onClick={handleConfirm}>
            Confirm Selection
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

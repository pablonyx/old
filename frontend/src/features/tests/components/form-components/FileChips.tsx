import { X, Paperclip, Plus } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { cn } from '@/lib/utils';
import type { FileLibraryOut } from '@/generated';

interface FileChipsProps {
  files: FileLibraryOut[];
  onRemove: (fileId: string) => void;
  onAdd: () => void;
  className?: string;
}

export function FileChips({ files, onRemove, onAdd, className }: FileChipsProps) {
  return (
    <div className={cn("flex flex-wrap gap-2", className)}>
      {files.map((file) => (
        <div
          key={file.id}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 bg-gray-100 text-gray-700 rounded-md text-sm"
        >
          <Paperclip className="h-3 w-3" />
          <span className="max-w-[150px] truncate">{file.display_name}</span>
          <button
            type="button"
            onClick={() => onRemove(file.id)}
            className="ml-1 hover:text-gray-900 transition-colors"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      ))}

      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={onAdd}
        className="h-8"
      >
        <Plus className="h-3 w-3 mr-1" />
        Add Files
      </Button>
    </div>
  );
}

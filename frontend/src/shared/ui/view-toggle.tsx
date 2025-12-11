import { Grid, List } from 'lucide-react';
import { cn } from '@/lib/utils';

type ViewMode = 'list' | 'grid';

interface ViewToggleProps {
  value: ViewMode;
  onChange: (value: ViewMode) => void;
  className?: string;
}

export function ViewToggle({ value, onChange, className }: ViewToggleProps) {
  return (
    <div className={cn('flex overflow-hidden rounded-md border border-gray-300', className)}>
      <button
        className={cn('p-2', value === 'list' ? 'bg-gray-100' : 'bg-white')}
        onClick={() => onChange('list')}
        title="List view"
      >
        <List size={18} className="text-gray-500" />
      </button>
      <button
        className={cn('p-2', value === 'grid' ? 'bg-gray-100' : 'bg-white')}
        onClick={() => onChange('grid')}
        title="Grid view"
      >
        <Grid size={18} className="text-gray-500" />
      </button>
    </div>
  );
}

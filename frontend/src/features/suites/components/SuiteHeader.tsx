import { Trash2, Edit, Play, Plus, MoreHorizontal, CalendarDays } from 'lucide-react';
import { Button } from '@shared/ui/button';
import { Suite } from '@/features/suites';
import { SuiteWithInfo } from '@/generated';
import { Title } from '@/shared/ui/Title';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/shared/ui/dropdown-menu';
interface SuiteHeaderProps {
  suite: Suite | SuiteWithInfo | null;
  onDelete: () => void;
  onEdit: () => void;
  onRun: () => void;
  onAddTest: () => void;
  // onGenerateWithAI: () => void;
  onSchedule: () => void;
  runLoading?: boolean;
}

export function SuiteHeader({ suite, onDelete, onEdit, onRun, onAddTest,
  //  onGenerateWithAI,
  onSchedule, runLoading }: SuiteHeaderProps) {
  if (!suite) return null;


  return (
    <div className="flex flex-col gap-2 mt-6 md:flex-row md:items-center md:justify-between">
      {/* Suite name & description */}
      <div className='-mb-5'>
        <Title title={suite.name} removeMargin />

        <p className="text-sm  h-5 text-neutral-600 max-w-prose truncate">
          {suite.description ? suite.description : null}
        </p>

      </div>

      {/* Action buttons */}
      <div className="flex items-center gap-2">
        {/* <Button
          variant="secondary"
          size="default"
          className="flex items-center gap-1"
          onClick={onGenerateWithAI}
        >
          <Sparkles className="h-4 w-4" />
          Generate with AI
        </Button> */}
        <Button
          variant="primary"
          size="default"
          className="flex items-center gap-1 px-6"
          onClick={onAddTest}
        >
          <Plus className="h-4 w-4" />
          Add Test
        </Button>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="default">
              <MoreHorizontal className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={onRun} disabled={runLoading}>
              <Play className="mr-2 h-4 w-4" />
              {runLoading ? 'Running...' : 'Run'}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onSchedule}>
              <CalendarDays className="mr-2 h-4 w-4" />
              Schedule
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onEdit}>
              <Edit className="mr-2 h-4 w-4" />
              Edit
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onDelete} className="text-red-600">
              <Trash2 className="mr-2 h-4 w-4" />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}

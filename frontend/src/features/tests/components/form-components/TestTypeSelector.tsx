import { RadioGroup, RadioGroupItem } from '@/shared/ui/radio-group';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/shared/ui/tooltip';
import { cn } from '@/lib/utils';
import { FileText, Lock, Layers, ArrowUp, ArrowDown } from 'lucide-react';

export type TestType = 'regular' | 'auth' | 'step' | 'setup' | 'teardown';

interface TestTypeSelectorProps {
  value: TestType;
  onChange: (value: TestType) => void;
  disabled?: boolean;
}

const testTypes = [
  {
    value: 'regular' as const,
    label: 'Regular Test',
    icon: FileText,
    description: 'Standard test case'
  },
  {
    value: 'auth' as const,
    label: 'Auth',
    icon: Lock,
    description: 'Saves browser context'
  },
  {
    value: 'step' as const,
    label: 'Step',
    icon: Layers,
    description: 'Reusable in other tests'
  },
  {
    value: 'setup' as const,
    label: 'Setup',
    icon: ArrowUp,
    description: 'Runs at start of testing suite'
  },
  {
    value: 'teardown' as const,
    label: 'Teardown',
    icon: ArrowDown,
    description: 'Runs at end of testing suite'
  }
];

export function TestTypeSelector({ value, onChange, disabled }: TestTypeSelectorProps) {
  return (
    <TooltipProvider>
      <RadioGroup
        value={value}
        onValueChange={(val) => onChange(val as TestType)}
        disabled={disabled}
        className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2"
      >
        {testTypes.map((type) => {
          const Icon = type.icon;
          const isSelected = value === type.value;

          return (
            <Tooltip key={type.value}>
              <TooltipTrigger asChild>
                <label
                  className={cn(
                    "relative flex flex-col items-center p-3 rounded-lg border-2 cursor-pointer transition-all",
                    "hover:border-gray-400 hover:bg-gray-50",
                    isSelected ? "border-blue-500 bg-blue-50" : "border-gray-200",
                    disabled && "opacity-50 cursor-not-allowed"
                  )}
                >
                  <RadioGroupItem
                    value={type.value}
                    className="sr-only"
                  />
                  <Icon className={cn(
                    "h-6 w-6 mb-2",
                    isSelected ? "text-blue-600" : "text-gray-600"
                  )} />
                  <span className={cn(
                    "text-sm font-medium text-center",
                    isSelected ? "text-blue-900" : "text-gray-900"
                  )}>
                    {type.label}
                  </span>
                </label>
              </TooltipTrigger>
              <TooltipContent>
                <p>{type.description}</p>
              </TooltipContent>
            </Tooltip>
          );
        })}
      </RadioGroup>
    </TooltipProvider>
  );
}

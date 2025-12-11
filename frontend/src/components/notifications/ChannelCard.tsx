import { Card } from '@shared/ui/card';
import { Button } from '@shared/ui/button';
import { Badge } from '@shared/ui/badge';
import { cn } from '@/lib/utils';

interface ChannelCardProps {
  icon: React.ReactNode;
  title: string;
  status: 'active' | 'inactive' | 'not-configured';
  statusText: string;
  description?: string;
  onConfigure: () => void;
  configureText?: string;
}

export function ChannelCard({
  icon,
  title,
  status,
  statusText,
  description,
  onConfigure,
  configureText = 'Configure',
}: ChannelCardProps) {
  return (
    <Card className="p-6 border border-neutral-300 bg-white shadow-sm hover:shadow-md transition-shadow flex flex-col h-full">
      <div className="flex-1 space-y-4">
        {/* Header */}
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className={cn(
              "flex h-10 w-10 items-center justify-center rounded-lg",
              status === 'active' ? "bg-gray-100 text-gray-900" :
              "bg-gray-50 text-gray-500"
            )}>
              {icon}
            </div>
            <div>
              <h3 className="text-base font-medium text-gray-900">{title}</h3>
              {description && (
                <p className="text-sm text-gray-600 mt-1">{description}</p>
              )}
            </div>
          </div>
          <Badge
            variant={status === 'active' ? 'default' : 'secondary'}
            className={cn(
              "font-medium",
              status === 'active' && "bg-gray-900 text-white hover:bg-gray-800",
              status === 'inactive' && "bg-gray-100 text-gray-700 border-gray-200",
              status === 'not-configured' && "bg-white text-gray-500 border-gray-300"
            )}
          >
            {statusText}
          </Badge>
        </div>
      </div>

      {/* Action - Always at the bottom */}
      <div className="pt-4 mt-auto">
        <Button
          variant="outline"
          size="sm"
          onClick={onConfigure}
          className="w-full border-neutral-300 hover:bg-gray-50"
        >
          {configureText}
        </Button>
      </div>
    </Card>
  );
}

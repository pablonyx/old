import { Badge } from '@shared/ui/badge';

interface StatusBadgeProps {
  status: string;
}

export function StatusBadge({ status }: StatusBadgeProps) {
  switch (status) {
    case 'success':
      return <Badge className="bg-green-50 text-green-700 hover:bg-green-100 border-green-200">Passed</Badge>;
    case 'failure':
      return <Badge className="bg-red-50 text-red-700 hover:bg-red-100 border-red-200">Failed</Badge>;
    case 'running':
      return <Badge className="bg-blue-50 text-blue-700 hover:bg-blue-100 border-blue-200">Running</Badge>;
    case 'not_run':
    default:
      return <Badge className="bg-gray-50 text-gray-700 hover:bg-gray-100 border-gray-200">Not Run</Badge>;
  }
}

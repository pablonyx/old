import { Card, CardHeader, CardContent } from '@shared/ui/card';
import { HistoryIcon, GitBranch, Clock, Code } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { TestVersionResponse } from '@/generated';

interface VersionsListProps {
  versions: TestVersionResponse[];
  loading: boolean;
}

export function VersionsList({ versions, loading }: VersionsListProps) {
  // Function to format the created_at date
  const formatDate = (date: Date) => {
    return formatDistanceToNow(new Date(date), { addSuffix: true });
  };

  return (
    <Card className="border border-gray-200">
      <CardHeader className="border-b border-gray-100 flex items-center justify-between p-4">
        <h2 className="text-lg font-medium">Version History</h2>
      </CardHeader>

      <CardContent className="p-0">
        {loading ? (
          <div className="flex items-center justify-center p-8">
            <div className="h-6 w-6 animate-spin rounded-full border-2 border-gray-200 border-t-gray-600"></div>
            <p className="ml-2 text-gray-500">Loading versions...</p>
          </div>
        ) : versions.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-16 text-center">
            <div className="mb-4 rounded-full bg-gray-100 p-3">
              <HistoryIcon className="h-6 w-6 text-gray-400" />
            </div>
            <p className="text-gray-600">No versions available for this test</p>
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {versions.map((version) => (
              <div key={version.id} className="group flex items-center justify-between p-4 hover:bg-gray-50">
                <div className="flex items-center gap-4">
                  <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gray-100">
                    <Code className="h-4 w-4 text-gray-600" />
                  </div>
                  <div>
                    <div className="flex items-center">
                      <p className="font-medium text-gray-900">
                        Version {version.version_int}
                      </p>
                      <div className="ml-3 flex items-center text-sm text-gray-500">
                        <GitBranch className="mr-1 h-3.5 w-3.5" />
                        {version.branch}
                      </div>
                    </div>
                    <div className="mt-1 flex items-center text-sm text-gray-500">
                      <Clock className="mr-1 h-3.5 w-3.5" />
                      {formatDate(version.created_at)}
                    </div>
                  </div>
                </div>
                {/* TODO when necessary */}
                {/* <div className="flex items-center gap-2">
                  <Link href={`/tests/${slug}/view/${version.id}`} passHref>
                    <Button variant="outline" size="sm">
                      View
                    </Button>
                  </Link>
                  <Button variant="outline" size="sm">
                    Run
                  </Button>
                </div> */}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

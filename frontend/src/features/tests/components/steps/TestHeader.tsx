import { Card, CardHeader, CardContent, CardFooter } from '@shared/ui/card';
import { Button } from '@shared/ui/button';
import { Badge } from '@shared/ui/badge';
import { Trash2, Edit, Play, TagIcon, BarChart2, History } from 'lucide-react';
import { useRouter } from 'next/navigation';
// import { TestDetail } from '@/features/tests/models';
import { useRunTest } from '@/features/tests/hooks';
import { TestResponse } from '@/generated';

interface TestHeaderProps {
  test: TestResponse;
  onDelete: () => void;

}

export function TestHeader({
  test,
  onDelete,

}: TestHeaderProps) {
  const router = useRouter();
  const runTestMutation = useRunTest();

  const handleRunTest = async (testId: number) => {
    try {
      await runTestMutation.mutateAsync({
        testId,
        payload: {
          trigger: 'manual'
        }
      });
    } catch {
      // Error handling is managed by the hook
    }
  };

  return (
    <Card className="border border-gray-200">
      <CardHeader className="border-b border-gray-100 p-6">
        <div className="space-y-2">
          <h2 className="text-2xl font-semibold text-gray-900">{test.name}</h2>
          {test.description && (
            <p className="text-gray-600">{test.description}</p>
          )}
        </div>
      </CardHeader>

      <CardContent className="grid grid-cols-1 gap-6 p-6 md:grid-cols-2 lg:grid-cols-4">
        <div className="flex items-start space-x-3">
          <TagIcon className="mt-1 h-5 w-5 text-gray-400" />
          <div>
            <h3 className="text-sm font-medium text-gray-500">Tags</h3>
            <div className="mt-1 flex flex-wrap gap-1">
              {test.default_tags && test.default_tags.length > 0 ? (
                test.default_tags.map((tag: string) => (
                  <Badge key={tag} variant="outline" className="bg-gray-50">{tag}</Badge>
                ))
              ) : (
                <span className="text-sm text-gray-400">No tags</span>
              )}
            </div>
          </div>
        </div>





        <div className="flex items-start space-x-3">
          <BarChart2 className="mt-1 h-5 w-5 text-gray-400" />
          <div>
            <h3 className="text-sm font-medium text-gray-500">Total Runs</h3>
            <p className="mt-1 text-sm text-gray-700">
              {test.runCount ?? 0}
            </p>
          </div>
        </div>
      </CardContent>

      <CardFooter className="flex justify-between gap-2 border-t border-gray-100 bg-gray-50 p-4">
        <Button
          variant="outline"
          size="sm"
          className="text-red-600 hover:bg-red-50 hover:text-red-700"
          onClick={onDelete}
        >
          <Trash2 className="h-4 w-4" />
          Delete
        </Button>

        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => router.push(`/tests/${test.slug}/versions`)}
          >
            <History className="h-4 w-4" />
            Versions
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => router.push(`/studio/${test.slug}`)}
          >
            <Edit className="h-4 w-4" />
            Edit
          </Button>

          <Button
            variant="default"
            size="sm"
            className="bg-gray-900 hover:bg-gray-800"
            onClick={() => {
              if (test.id) {
                handleRunTest(Number(test.id));
              }
            }}
          >
            <Play className="h-4 w-4" />
            Run Test
          </Button>
        </div>
      </CardFooter>
    </Card>
  );
}

import { Button } from '@shared/ui/button';
import { Card, CardHeader, CardContent } from '@shared/ui/card';
import { PlusCircle, ListFilter, MoreHorizontal, MinusCircle, Eye, Copy } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@shared/ui/dropdown-menu';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Tag } from '@shared/ui/tag';
import { useDuplicateTest, useTests } from '@/features/tests/hooks';

type Test = {
  id: string;
  name: string;
  description: string | null;
  slug: string;
  default_tags?: string[];
};

interface TestsListProps {
  tests: Test[];
  suiteId: number;
  onRemoveTest: (testId: string) => void;
}

export function TestsList({
  tests,
  suiteId,
  onRemoveTest
}: TestsListProps) {
  const { refetch: refetchTests } = useTests({ suite_id: suiteId });
  const router = useRouter();
  const duplicateMutation = useDuplicateTest();

  return (
    <Card className="border border-gray-200">
      <CardHeader className="border-b border-gray-100 flex items-center justify-between p-4">
        <h2 className="text-lg font-medium">Tests</h2>
        <Button
          variant="outline"
          size="sm"
          className="gap-1.5"
          onClick={() => router.push(`/suites/${suiteId}/add-tests`)}
        >
          <PlusCircle className="h-4 w-4" />
          Add Tests
        </Button>
      </CardHeader>

      <CardContent className="p-0">
        {tests.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-16 text-center">
            <div className="mb-4 rounded-full bg-gray-100 p-3">
              <ListFilter className="h-6 w-6 text-gray-400" />
            </div>
            <p className="text-gray-600">This suite doesn&apos;t contain any tests</p>
            <Button
              variant="outline"
              size="sm"
              className="mt-4 gap-1.5"
              onClick={() => router.push(`/suites/${suiteId}/add-tests`)}
            >
              <PlusCircle className="h-4 w-4" />
              Add Tests
            </Button>
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {tests.map(test => (
              <div key={test.id} className="flex items-center justify-between p-4 hover:bg-gray-50">
                <div>
                  <Link href={`/tests/${test.slug}`}>
                    <p className="font-medium hover:text-blue-600 hover:underline">{test.name}</p>
                  </Link>
                  {test.description && (
                    <p className="text-sm text-gray-600">{test.description}</p>
                  )}
                  {test.default_tags && test.default_tags.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {test.default_tags.map((tag: string) => (
                        <Tag key={tag} text={tag} color="auto" size="sm" />
                      ))}
                    </div>
                  )}
                </div>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem asChild>
                      <Link href={`/tests/${test.slug}`} className="flex items-center">
                        <Eye className="mr-2 h-4 w-4" />
                        View
                      </Link>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={async () => {

                        await duplicateMutation.mutateAsync(Number(test.id));
                        // Navigate to the studio to edit the duplicated test
                        await refetchTests();

                      }}
                    >
                      <Copy className="mr-2 h-4 w-4" />
                      Duplicate
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => onRemoveTest(test.id)}
                      className="text-red-600 focus:text-red-600"
                    >
                      <MinusCircle className="mr-2 h-4 w-4" />
                      Remove
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

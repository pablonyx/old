import { useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { TestDetailPanel } from './TestDetailPanel';
import { useTests } from '../hooks';
import { Card, CardContent } from '@shared/ui/card';
import { Badge } from '@shared/ui/badge';
import { formatDistanceToNow } from 'date-fns';
import { EmptyState } from '@/shared/ui/empty-state';
import { TestTube } from 'lucide-react';

export function TestsListWithDrawer() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);

  // Get drawer state from URL
  const drawerSlug = searchParams.get('drawer');

  // Sync drawer state with URL
  useEffect(() => {
    setSelectedSlug(drawerSlug);
  }, [drawerSlug]);

  // Fetch tests
  const { data: tests = [], isLoading } = useTests();

  // Handle test click
  const handleTestClick = (slug: string) => {
    const params = new URLSearchParams(searchParams);
    params.set('drawer', slug);
    router.push(`?${params.toString()}`);
  };

  // Handle drawer close
  const handleDrawerClose = () => {
    const params = new URLSearchParams(searchParams);
    params.delete('drawer');
    router.push(`?${params.toString()}`);
  };

  return (
    <>
      {/* Tests List */}
      <div className="space-y-4">
        {isLoading ? (
          <Card>
            <CardContent className="p-8 text-center">
              <div className="h-8 w-8 animate-spin rounded-full border-4 border-gray-200 border-t-gray-600 mx-auto" />
              <p className="mt-4 text-gray-500">Loading tests...</p>
            </CardContent>
          </Card>
        ) : tests.length === 0 ? (
          <EmptyState
            icon={TestTube}
            title="No tests yet"
            description="Create your first test to start automating your workflows"
            variant="subtle"
            action={{
              label: "Create Test",
              onClick: () => router.push('/tests/new'),
            }}
          />
        ) : (
          tests.map((test) => (
            <div
              key={test.id}
              className="cursor-pointer"
              onClick={() => test.slug && handleTestClick(test.slug)}
            >
              <Card className="hover:shadow-md transition-shadow">
                <CardContent className="p-6">
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <h3 className="text-lg font-semibold text-gray-900">{test.name}</h3>
                    {test.description && (
                      <p className="text-sm text-gray-500 mt-1">{test.description}</p>
                    )}
                    <div className="flex items-center gap-4 mt-3">
                      <span className="text-xs text-gray-500">
                        Created {formatDistanceToNow(new Date(test.created_at), { addSuffix: true })}
                      </span>
                      {test.runCount && test.runCount > 0 && (
                        <span className="text-xs text-gray-500">
                          {test.runCount} {test.runCount === 1 ? 'run' : 'runs'}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 ml-4">
                    {test.tags?.map((tag: string) => (
                      <Badge key={tag} variant="secondary" className="text-xs">
                        {tag}
                      </Badge>
                    ))}
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
          ))
        )}
      </div>

      {/* Test Detail Panel */}
      <TestDetailPanel
        testSlug={selectedSlug}
        onClose={handleDrawerClose}
      />
    </>
  );
}

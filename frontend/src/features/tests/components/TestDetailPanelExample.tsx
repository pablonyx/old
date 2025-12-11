'use client';

import { useState } from 'react';
import { Button } from '@/shared/ui/button';
import { TestDetailPanel } from './TestDetailPanel';

// Example component to test the TestDetailPanel
export function TestDetailPanelExample() {
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);

  // Mock test slugs for testing
  const mockTestSlugs = [
    'user-login-test',
    'product-search-test',
    'checkout-flow-test'
  ];

  return (
    <div className="p-8">
      <h1 className="text-2xl font-bold mb-6">Test Detail Panel Example</h1>

      <div className="space-y-4 mb-8">
        <p className="text-gray-600">Click on a test to open the new professional detail panel:</p>

        {mockTestSlugs.map((slug) => (
          <Button
            key={slug}
            variant="outline"
            onClick={() => setSelectedSlug(slug)}
            className="mr-4"
          >
            Open {slug.replace(/-/g, ' ')}
          </Button>
        ))}
      </div>

      {/* Test Detail Panel */}
      <TestDetailPanel
        testSlug={selectedSlug}
        onClose={() => setSelectedSlug(null)}
        onEdit={(test) => {
          alert(`Edit test: ${test.name}`);
        }}
      />
    </div>
  );
}

'use client';

import { Button } from '@/shared/ui/button';
import { Card, CardBody, CardFooter } from '@/shared/ui/card';
import { Tag } from '@/shared/ui/tag';
import { TestListItem } from '@/generated';
import { TestConfigStatusBadge, getTestConfigStatus } from './TestConfigStatus';

interface TestCardProps {
  test: TestListItem;
  onRun: (id: string) => void;
  onEdit: (slug: string) => void;
  onDelete: (test: TestListItem) => void;
  onTagSelect: (tag: string) => void;
  selectedTag?: string;
}

export const TestCard = ({
  test,
  onRun,
  onEdit,
  onDelete,
  onTagSelect,
  selectedTag,
}: TestCardProps) => {
  return (
    <Card className="border border-gray-200 transition-shadow hover:shadow-md">
      <CardBody>
        <div className="flex items-start justify-between">
          <h3 className="text-lg font-medium text-gray-900">{test.name}</h3>
          <TestConfigStatusBadge
            firstSavedAt={test.first_saved_at ? test.first_saved_at.toISOString() : null}
            hasDraft={test.has_draft || false}
            updatedAt={test.updated_at ? test.updated_at.toISOString() : null}
            executionMode={test.execution_mode}
            hasBusinessLogicDescription={!!test.business_logic_description}
          />
        </div>

        {test.description && (
          <p className="mt-2 text-sm text-gray-500">{test.description}</p>
        )}

        <div className="mt-3 flex flex-wrap gap-1">
          {test.tags?.map(tag => (
            <Tag
              key={tag}
              text={tag}
              color="auto"
              onClick={() => onTagSelect(tag)}
              selected={selectedTag === tag}
            />
          ))}
        </div>

        <div className="mt-4 flex items-center justify-between text-xs text-gray-500">
          {test.base_url && (
            <div>Base URL: {test.base_url.url}</div>
          )}
          {test.scenario_table_enabled && test.scenario_count && test.scenario_count > 0 && (
            <div className="ml-auto rounded bg-blue-50 px-2 py-1 text-blue-700">
              {test.scenario_count} scenario{test.scenario_count && test.scenario_count > 1 ? 's' : ''}
            </div>
          )}
        </div>
      </CardBody>
      <CardFooter className="flex justify-end space-x-2 border-t border-gray-100 p-3">
        <Button
          onClick={() => onRun(test.id)}
          variant="secondary"
          size="sm"
          disabled={getTestConfigStatus(test.first_saved_at ? test.first_saved_at.toISOString() : null, test.has_draft || false, test.updated_at ? test.updated_at.toISOString() : null, test.execution_mode, !!test.business_logic_description) === 'incomplete'}
        >
          Run
        </Button>
        <Button onClick={() => test.slug && onEdit(test.slug)} variant="secondary" size="sm">
          Edit
        </Button>
        <Button onClick={() => onDelete(test)} variant="destructive" size="sm">
          Delete
        </Button>
      </CardFooter>
    </Card>
  );
};

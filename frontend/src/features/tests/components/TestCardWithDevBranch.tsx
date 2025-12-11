'use client';

import React from 'react';
import { Globe, PlayCircle, Edit } from 'lucide-react';
import { Card, CardContent } from '@/shared/ui/card';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import type { TestListItem } from '@/generated';

interface TestCardWithDevBranchProps {
  test: TestListItem;
  onRun: (testId: number) => void;
  onEdit: (testSlug: string) => void;
}

export function TestCardWithDevBranch({
  test,
  onRun,
  onEdit
}: TestCardWithDevBranchProps) {
  // TODO: Add dev branch fields to TestListItem in backend

  return (
    <Card className="transition-all hover:shadow-md">
      <CardContent className="p-4">
        <div className="space-y-3">
          {/* Header */}
          <div className="flex items-start justify-between">
            <div className="flex-1">
              <h3 className="font-medium text-lg">{test.name}</h3>
              {test.description && (
                <p className="text-sm text-muted-foreground mt-1">{test.description}</p>
              )}
            </div>

            {/* Status badges */}
            <div className="flex items-center gap-2">
              {test.status && (
                <Badge
                  variant={test.status === 'success' ? 'success' : 'danger'}
                  className="text-xs"
                >
                  {test.status}
                </Badge>
              )}
            </div>
          </div>

          {/* Dev branch indicator - TODO: Enable when backend includes dev branch fields */}
          {/* test.is_dev_branch_test && (
            <div className="flex items-center gap-4 text-sm">
              <div className="flex items-center gap-1 text-blue-600">
                <GitBranch className="w-4 h-4" />
                <span className="font-mono">{test.dev_branch_name}</span>
              </div>

              {isOnDevBranch && (
                <Badge variant="outline" className="text-xs">
                  Active on current branch
                </Badge>
              )}

              {hasLocalhostUrl && (
                <div className="flex items-center gap-1 text-amber-600">
                  <AlertCircle className="w-4 h-4" />
                  <span className="text-xs">Localhost URL</span>
                </div>
              )}
            </div>
          )} */}

          {/* URL indicator */}
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Globe className="w-3 h-3" />
            <span className="truncate">
              {test.base_url?.url || 'No base URL set'}
            </span>
          </div>

          {/* Tags */}
          {test.tags && test.tags.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {test.tags.map(tag => (
                <Badge key={tag} variant="secondary" className="text-xs">
                  {tag}
                </Badge>
              ))}
            </div>
          )}

          {/* Actions */}
          <div className="flex items-center gap-2 pt-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => onRun(parseInt(test.id))}
              className="flex items-center gap-1"
            >
              <PlayCircle className="w-4 h-4" />
              Run
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => onEdit(test.slug || '')}
              className="flex items-center gap-1"
            >
              <Edit className="w-4 h-4" />
              Edit
            </Button>
          </div>

          {/* Last run info */}
          {test.last_run_at && (
            <div className="text-xs text-muted-foreground">
              Last run: {new Date(test.last_run_at).toLocaleString()}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

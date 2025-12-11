'use client';

import React, { useState } from 'react';
import { GitBranch, AlertCircle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import { Label } from '@/shared/ui/label';
import { Switch } from '@/shared/ui/switch';
import { Alert, AlertDescription } from '@/shared/ui/alert';
import { Button } from '@/shared/ui/button';
import type { TestCaseRead } from '@/generated';
import { useConfigureDevBranch } from '../hooks';

interface DevBranchConfigProps {
  test: TestCaseRead;
  onUpdate?: () => void;
}

export function DevBranchConfig({ test, onUpdate }: DevBranchConfigProps) {
  const [isDevBranchTest, setIsDevBranchTest] = useState(test.is_dev_branch_test || false);
  const configureDevBranch = useConfigureDevBranch();

  const handleSave = async () => {
    try {
      await configureDevBranch.mutateAsync({
        testId: test.id,
        config: {
          is_dev_branch_test: isDevBranchTest,
        }
      });

      if (onUpdate) {
        onUpdate();
      }
    } catch {
      // Error handling is done by the hook
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <GitBranch className="w-5 h-5" />
          Development Mode
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center space-x-2">
          <Switch
            checked={isDevBranchTest}
            onCheckedChange={setIsDevBranchTest}
            id="dev-branch-toggle"
          />
          <Label htmlFor="dev-branch-toggle">
            Enable development mode for this test
          </Label>
        </div>

        {isDevBranchTest && (
          <Alert>
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>
              <strong>Development Mode Enabled</strong>
              <br />
              When opening this test in Studio, you&apos;ll be able to specify your local development URL.
              This allows you to test against different localhost ports without saving URLs to the database.
              <br />
              <br />
              <strong>Production URL:</strong> {test.base_url?.url || 'Not set'}
              <br />
              This URL will be used in CI/CD and production environments.
            </AlertDescription>
          </Alert>
        )}

        <Button onClick={handleSave} disabled={configureDevBranch.isPending}>
          {configureDevBranch.isPending ? 'Saving...' : 'Save Configuration'}
        </Button>
      </CardContent>
    </Card>
  );
}

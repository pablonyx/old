'use client';

import React from 'react';
import { GitBranch } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { DevBranchConfig } from './DevBranchConfig';
import type { TestCaseRead } from '@/generated';

interface TestDetailWithDevBranchProps {
  test: TestCaseRead;
  children: React.ReactNode;
  onTestUpdate?: () => void;
}

export function TestDetailWithDevBranch({
  test,
  children,
  onTestUpdate
}: TestDetailWithDevBranchProps) {
  return (
    <Tabs defaultValue="test" className="w-full">
      <TabsList>
        <TabsTrigger value="test">Test Steps</TabsTrigger>
        <TabsTrigger value="dev-branch" className="flex items-center gap-2">
          <GitBranch className="w-4 h-4" />
          Dev Branch
        </TabsTrigger>
      </TabsList>

      <TabsContent value="test" className="mt-4">
        {children}
      </TabsContent>

      <TabsContent value="dev-branch" className="mt-4">
        <DevBranchConfig test={test} onUpdate={onTestUpdate} />
      </TabsContent>
    </Tabs>
  );
}

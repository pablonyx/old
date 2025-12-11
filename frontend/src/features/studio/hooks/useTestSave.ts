'use client';

import { useState, useCallback } from 'react';
import { toast } from 'sonner';
import { useQueryClient } from '@tanstack/react-query';
import { _sdk as testsApi } from '@/features/tests/api';
import type { TestCaseCreate } from '@/generated';
import { useDefaultSuiteId } from '@/features/suites/hooks/useDefaultSuite';

interface SaveTestArgs {
  testSlug: string;
  name: string;
  description: string;
  businessLogicDescription?: string;
}

export default function useTestSave() {
  const [isSaving, setIsSaving] = useState(false);
  const queryClient = useQueryClient();
  const defaultSuiteId = useDefaultSuiteId();

  const saveTest = useCallback(async ({
    testSlug,
    name,
    description,
    businessLogicDescription,
  }: SaveTestArgs) => {
    try {
      setIsSaving(true);


      // Determine if we're creating or updating
      const isUpdate = testSlug && testSlug.length > 0;
      let response;

      if (isUpdate) {
        // If businessLogicDescription is provided, update the test metadata first
        if (businessLogicDescription) {
          // Get the test ID by fetching the test details
          const testDetails = await testsApi.getTestDetailsApiV1TestsSlugGet({ slug: testSlug });
          if (testDetails.test?.id) {
            await testsApi.updateTestMetadataApiV1TestsTestIdPatch({
              testId: testDetails.test.id,
              testCaseUpdate: {
                name,
                description,
                business_logic_description: businessLogicDescription,
              }
            });
          }
        }

        response = await testsApi.saveDraftStepsApiV1TestsSlugDraftSavePost({
          slug: testSlug
        });
      } else {
        // Create new test
        const slug = name.toLowerCase().replace(/\s+/g, '-');

        // First create the test case
        if (!defaultSuiteId) {
          throw new Error('No suite available. Please create a suite first.');
        }

        const createPayload: TestCaseCreate = {
          slug,
          name,
          description,
          business_logic_description: businessLogicDescription,
          suite_id: defaultSuiteId,
        };

        // Create the test
        await testsApi.createTestCaseApiV1TestsPost({
          testCaseCreate: createPayload
        });

        response = await testsApi.saveDraftStepsApiV1TestsSlugDraftSavePost({
          slug
        });
      }

      toast.success(isUpdate ? 'Test updated successfully' : 'Test created successfully', {
        id: 'test-save',
      });

      // Invalidate queries to refetch fresh data
      // This ensures the UI updates with the new first_saved_at timestamp
      queryClient.invalidateQueries({ queryKey: ['test', testSlug] });
      // Also invalidate draft steps to ensure they're cleared
      queryClient.invalidateQueries({ queryKey: ['test', testSlug, 'draftSteps'] });

      return response;
    } catch (error) {
      console.error('Error saving test:', error);
      toast.error(`Error saving test: ${error instanceof Error ? error.message : 'Unknown error'}`, {
        id: 'test-save',
      });
      throw error;
    } finally {
      setIsSaving(false);
    }
  }, [queryClient, defaultSuiteId]);

  return {
    saveTest,
    isSaving
  };
}

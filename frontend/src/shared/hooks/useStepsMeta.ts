'use client';

import { useQuery } from '@tanstack/react-query';
import { fetchStepsMetadata } from '@/features/workers/api';
import React from 'react';
import {  StepMetadataItem } from '@/generated';

/**
 * Hook to fetch and cache steps metadata
 */
export const useStepsMeta = () => {
  return useQuery({
    queryKey: ['steps-metadata'],
    queryFn: fetchStepsMetadata,
    staleTime: 1000 * 60 * 5, // 5 minutes
  });
};

/**
 * Hook to get steps metadata organized by type
 */
export const useStepMetaByType = () => {
  const { data } = useStepsMeta();
  return data || {};
};

/**
 * Hook to get steps organized by category for UI display
 */
export const useCategorizedStepsMeta = () => {
  const { data, isLoading, error } = useStepsMeta();

  // Process the raw metadata into categories if data is available
  const categorized: Record<string, { steps: Record<string, StepMetadataItem> }> = React.useMemo(() => {
    if (!data || !data.meta) return {};

    const result: Record<string, { steps: Record<string, StepMetadataItem> }> = {};

    (data.meta as StepMetadataItem[]).forEach((meta) => {
      const category = meta.category || 'Uncategorized';
      if (!result[category]) {
        result[category] = { steps: {} };
      }
      result[category].steps[meta.type] = meta;
    });

    return result;
  }, [data]);

  return { data: categorized, isLoading, error };
};

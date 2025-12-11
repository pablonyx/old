import { useQuery } from '@tanstack/react-query';
import { http } from '@/shared/api/client';
import { QAFlowsResponse } from '@/generated';
import { generateMockFlows, isMockDataEnabled } from '../utils/mockData';

// Filter interface derived from how it's used in queryParams
interface QAFlowFilter {
  suite_ids?: number[];
  confidence_min?: number;
  status?: string;
  search?: string;
}

interface UseQAFlowsParams {
  page?: number;
  pageSize?: number;
  filters?: QAFlowFilter;
}

export function useQAFlows({
  page = 0,
  pageSize = 20,
  filters,
}: UseQAFlowsParams = {}) {
  const queryParams = new URLSearchParams();

  queryParams.append('page', page.toString());
  queryParams.append('page_size', pageSize.toString());

  if (filters?.suite_ids?.length) {
    queryParams.append('suite_ids', filters.suite_ids.join(','));
  }

  if (filters?.confidence_min !== undefined) {
    queryParams.append('confidence_min', filters.confidence_min.toString());
  }

  if (filters?.status) {
    queryParams.append('status', filters.status);
  }

  if (filters?.search) {
    queryParams.append('search', filters.search);
  }

  return useQuery({
    queryKey: ['qa-flows', page, pageSize, filters],
    queryFn: async () => {
      // Check if mock data is enabled
      if (isMockDataEnabled()) {
        const allFlows = generateMockFlows();

        // Apply filters
        let filteredFlows = [...allFlows];

        if (filters?.search) {
          const searchLower = filters.search.toLowerCase();
          filteredFlows = filteredFlows.filter(flow =>
            flow.title.toLowerCase().includes(searchLower) ||
            flow.description.toLowerCase().includes(searchLower)
          );
        }

        if (filters?.confidence_min !== undefined) {
          const minConfidence = filters.confidence_min;
          filteredFlows = filteredFlows.filter(flow =>
            (flow.success_rate || 0) >= minConfidence
          );
        }

        // Paginate
        const start = page * pageSize;
        const paginatedFlows = filteredFlows.slice(start, start + pageSize);
        const totalPages = Math.ceil(filteredFlows.length / pageSize);

        return {
          flows: paginatedFlows,
          total_count: filteredFlows.length,
          page,
          page_size: pageSize,
          total_pages: totalPages
        } as QAFlowsResponse;
      }

      const response = await http.get<QAFlowsResponse>(
        `/api/v1/qa/flows?${queryParams.toString()}`
      );
      return response.data;
    },
  });
}

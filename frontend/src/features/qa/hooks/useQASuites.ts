import { useQuery } from '@tanstack/react-query';
import { http } from '@/shared/api/client';
import { SuiteRead } from '@/generated';
import { isMockDataEnabled } from '../utils/mockData';

type Suite = SuiteRead;

export function useQASuites() {
  return useQuery({
    queryKey: ['suites'],
    queryFn: async () => {
      if (isMockDataEnabled()) {
        // Return mock suites
        const mockSuites: Suite[] = [
          {
            id: 1,
            organization_id: 1,
            name: 'E-commerce Test Suite',
            description: 'Complete e-commerce flow testing',
            created_at: new Date('2024-01-01'),
          },
          {
            id: 2,
            organization_id: 1,
            name: 'User Management Suite',
            description: 'User registration, login, and profile tests',
            created_at: new Date('2024-01-05'),
          },
          {
            id: 3,
            organization_id: 1,
            name: 'Admin Dashboard Suite',
            description: 'Admin panel and dashboard functionality',
            created_at: new Date('2024-01-10'),
          }
        ];
        return mockSuites;
      }

      const response = await http.get<Suite[]>('/api/v1/suites');
      return response.data;
    },
  });
}

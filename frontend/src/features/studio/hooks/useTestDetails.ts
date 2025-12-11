import { useQuery } from '@tanstack/react-query';
import { fetchTest } from '@/features/tests/api';

export function useTestDetails(slug: string | null) {
  return useQuery({
    queryKey: ['test', slug],
    queryFn: () => slug ? fetchTest(slug) : null,
    enabled: !!slug,
  });
}

import { http } from '@/shared/api/http';

export const restartWorker = (startUrl?: string) =>
  http.post('/api/v1/worker/restart', { startUrl });

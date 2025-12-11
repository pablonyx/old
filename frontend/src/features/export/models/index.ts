import { z } from 'zod';

// Define Zod schemas for the export feature
export const exportSchema = z.object({
  id: z.number(),
  name: z.string(),
  // Add more fields as needed
});

export type Export = z.infer<typeof exportSchema>;

import { z } from 'zod';

// Define Zod schemas for the ai feature
export const aiSchema = z.object({
  id: z.number(),
  name: z.string(),
  // Add more fields as needed
});

export type Ai = z.infer<typeof aiSchema>;

import { z } from 'zod';

// Define Zod schemas for the organizations feature
export const organizationsSchema = z.object({
  id: z.number(),
  name: z.string(),
  // Add more fields as needed
});

export type Organizations = z.infer<typeof organizationsSchema>;

import { z } from 'zod';

// Interaction messages

export const ClickSchema = z.object({
  type: z.literal('runner.click'),
  selector: z.string(),
  options: z.object({
    button: z.enum(['left', 'right', 'middle']).optional(),
    clickCount: z.number().optional(),
    delay: z.number().optional(),
    position: z.object({
      x: z.number(),
      y: z.number(),
    }).optional(),
  }).optional(),
});

export const TypeSchema = z.object({
  type: z.literal('runner.type'),
  selector: z.string(),
  text: z.string(),
  options: z.object({
    delay: z.number().optional(),
    clear: z.boolean().optional(),
  }).optional(),
});

export const SelectSchema = z.object({
  type: z.literal('runner.select'),
  selector: z.string(),
  value: z.union([z.string(), z.array(z.string())]),
});

export const CheckSchema = z.object({
  type: z.literal('runner.check'),
  selector: z.string(),
  checked: z.boolean(),
});

export const HoverSchema = z.object({
  type: z.literal('runner.hover'),
  selector: z.string(),
});

export const FocusSchema = z.object({
  type: z.literal('runner.focus'),
  selector: z.string(),
});

export const ScrollSchema = z.object({
  type: z.literal('runner.scroll'),
  direction: z.enum(['up', 'down', 'left', 'right']),
  amount: z.number().optional(),
  selector: z.string().optional(),
});

export const UploadFileSchema = z.object({
  type: z.literal('runner.uploadFile'),
  selector: z.string(),
  fileId: z.string(), // Reference to provisioned file
});

// Type exports
export type Click = z.infer<typeof ClickSchema>;
export type Type = z.infer<typeof TypeSchema>;
export type Select = z.infer<typeof SelectSchema>;
export type Check = z.infer<typeof CheckSchema>;
export type Hover = z.infer<typeof HoverSchema>;
export type Focus = z.infer<typeof FocusSchema>;
export type Scroll = z.infer<typeof ScrollSchema>;
export type UploadFile = z.infer<typeof UploadFileSchema>;

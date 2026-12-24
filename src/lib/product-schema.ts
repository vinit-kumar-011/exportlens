import { z } from "zod";

export const productSchema = z.object({
  name: z.string().trim().min(1).max(200),
  category: z.string().trim().min(1).max(100),
  description: z.string().trim().max(5000).nullable().optional(),
  hsCode: z.string().trim().max(20).nullable().optional(),
  exportPrice: z.string().trim().max(100).nullable().optional(),
  moq: z.string().trim().max(100).nullable().optional(),
  specifications: z.string().trim().max(5000).nullable().optional(),
  websiteUrl: z.string().trim().url("Enter a valid URL, e.g. https://example.com").max(300).nullable().optional().or(z.literal("").transform(() => null)),
});

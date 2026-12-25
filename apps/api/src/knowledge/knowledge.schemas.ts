import { z } from 'zod';

export const createTextDocumentSchema = z.object({
  title: z.string().trim().min(1).max(200),
  text: z.string().trim().min(1).max(400_000),
});
export type CreateTextDocumentInput = z.infer<typeof createTextDocumentSchema>;

export const createUrlDocumentSchema = z.object({
  url: z.string().trim().url().max(2000),
  title: z.string().trim().max(200).optional(),
});
export type CreateUrlDocumentInput = z.infer<typeof createUrlDocumentSchema>;

export const uploadFieldsSchema = z.object({
  title: z.string().trim().max(200).optional(),
});

export const searchQuerySchema = z.object({
  q: z.string().trim().min(1).max(1000),
});
export type SearchQuery = z.infer<typeof searchQuerySchema>;

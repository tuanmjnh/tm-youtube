import { z } from 'zod';

export const YOUTUBE_MAX_RESULTS_ALLOWLIST = [5, 10, 20, 25] as const;
export const YOUTUBE_SEARCH_MAX_RESULTS_ALLOWLIST = [5, 10, 20] as const;

const regionCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, 'regionCode must be a 2-letter country code');

const pageTokenSchema = z.string().trim().min(1).max(512);
const videoCategoryIdSchema = z.string().trim().regex(/^\d{1,3}$/, 'videoCategoryId must be numeric');

export const youtubeSearchParamsSchema = z.object({
  q: z.string().trim().min(1, 'q is required').max(150, 'q is too long'),
  regionCode: regionCodeSchema.default('VN'),
  videoCategoryId: videoCategoryIdSchema.optional(),
  order: z.enum(['relevance', 'date', 'viewCount']).default('relevance'),
  pageToken: pageTokenSchema.optional(),
  maxResults: z
    .string()
    .regex(/^\d+$/, 'maxResults must be numeric')
    .transform((value) => Number(value))
    .pipe(z.union([z.literal(5), z.literal(10), z.literal(20), z.literal(25)]))
    .optional(),
});

export type YouTubeSearchParams = z.infer<typeof youtubeSearchParamsSchema>;

export const youtubeHomeParamsSchema = z.object({
  regionCode: regionCodeSchema.default('VN'),
  videoCategoryId: videoCategoryIdSchema.optional(),
  pageToken: pageTokenSchema.optional(),
  maxResults: z
    .string()
    .regex(/^\d+$/, 'maxResults must be numeric')
    .transform((value) => Number(value))
    .pipe(z.union([z.literal(5), z.literal(10), z.literal(20), z.literal(25)]))
    .optional(),
});

export type YouTubeHomeParams = z.infer<typeof youtubeHomeParamsSchema>;

export const youtubeSuggestParamsSchema = z.object({
  q: z.string().trim().min(2, 'q must be at least 2 characters').max(150, 'q is too long'),
  regionCode: regionCodeSchema.default('VN'),
});

export const youtubeCategoriesParamsSchema = z.object({
  regionCode: regionCodeSchema.default('VN'),
});

export const youtubeVideoIdSchema = z.string().regex(/^[a-zA-Z0-9_-]{4,64}$/, 'Invalid video ID');

export function parseSearchParamsWithSchema<T extends z.ZodType>(
  searchParams: URLSearchParams,
  schema: T
): { success: true; data: z.infer<T> } | { success: false; message: string } {
  const raw: Record<string, string> = {};
  searchParams.forEach((value, key) => {
    if (value.trim() !== '') raw[key] = value;
  });
  const result = schema.safeParse(raw);
  if (!result.success) {
    return {
      success: false,
      message: result.error.issues[0]?.message ?? 'Invalid query parameters',
    };
  }
  return { success: true, data: result.data };
}

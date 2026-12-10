import { z } from 'zod';

const thumbnailEntrySchema = z.object({
  url: z.string().optional(),
  width: z.number().optional(),
  height: z.number().optional(),
});

const thumbnailsMapSchema = z
  .object({
    default: thumbnailEntrySchema.optional(),
    medium: thumbnailEntrySchema.optional(),
    high: thumbnailEntrySchema.optional(),
    standard: thumbnailEntrySchema.optional(),
    maxres: thumbnailEntrySchema.optional(),
  })
  .partial();

export const ytChannelApiItemSchema = z.object({
  id: z.string().min(1),
  snippet: z
    .object({
      title: z.string().optional(),
      description: z.string().optional(),
      customUrl: z.string().optional(),
      publishedAt: z.string().optional(),
      thumbnails: thumbnailsMapSchema.optional(),
    })
    .optional(),
  contentDetails: z
    .object({
      relatedPlaylists: z
        .object({
          uploads: z.string().optional(),
        })
        .optional(),
    })
    .optional(),
  statistics: z
    .object({
      viewCount: z.string().optional(),
      subscriberCount: z.string().optional(),
      videoCount: z.string().optional(),
    })
    .optional(),
});

export const ytChannelsListResponseSchema = z.object({
  items: z.array(ytChannelApiItemSchema).optional(),
  nextPageToken: z.string().optional(),
  pageInfo: z
    .object({
      totalResults: z.number().optional(),
      resultsPerPage: z.number().optional(),
    })
    .optional(),
});

export const ytSubscriptionApiItemSchema = z.object({
  id: z.string().min(1),
  snippet: z
    .object({
      publishedAt: z.string().optional(),
      title: z.string().optional(),
      description: z.string().optional(),
      resourceId: z
        .object({
          kind: z.string().optional(),
          channelId: z.string().optional(),
        })
        .optional(),
      thumbnails: thumbnailsMapSchema.optional(),
    })
    .optional(),
  contentDetails: z
    .object({
      totalItemCount: z.number().optional(),
      newItemCount: z.number().optional(),
    })
    .optional(),
});

export const ytSubscriptionsListResponseSchema = z.object({
  items: z.array(ytSubscriptionApiItemSchema).optional(),
  nextPageToken: z.string().optional(),
  pageInfo: z
    .object({
      totalResults: z.number().optional(),
      resultsPerPage: z.number().optional(),
    })
    .optional(),
});

export const ytPlaylistApiItemSchema = z.object({
  id: z.string().min(1),
  snippet: z
    .object({
      publishedAt: z.string().optional(),
      channelId: z.string().optional(),
      title: z.string().optional(),
      description: z.string().optional(),
      channelTitle: z.string().optional(),
      thumbnails: thumbnailsMapSchema.optional(),
    })
    .optional(),
  contentDetails: z
    .object({
      itemCount: z.number().optional(),
    })
    .optional(),
  status: z
    .object({
      privacyStatus: z.string().optional(),
    })
    .optional(),
});

export const ytPlaylistsListResponseSchema = z.object({
  items: z.array(ytPlaylistApiItemSchema).optional(),
  nextPageToken: z.string().optional(),
  pageInfo: z
    .object({
      totalResults: z.number().optional(),
      resultsPerPage: z.number().optional(),
    })
    .optional(),
});

export const ytPlaylistItemApiSchema = z.object({
  id: z.string().min(1),
  snippet: z
    .object({
      publishedAt: z.string().optional(),
      channelId: z.string().optional(),
      title: z.string().optional(),
      channelTitle: z.string().optional(),
      position: z.number().optional(),
      resourceId: z
        .object({
          kind: z.string().optional(),
          videoId: z.string().optional(),
        })
        .optional(),
      thumbnails: thumbnailsMapSchema.optional(),
    })
    .optional(),
  contentDetails: z
    .object({
      videoId: z.string().optional(),
      videoPublishedAt: z.string().optional(),
    })
    .optional(),
});

export const ytPlaylistItemsListResponseSchema = z.object({
  items: z.array(ytPlaylistItemApiItemSchemaFix()).optional(),
  nextPageToken: z.string().optional(),
  pageInfo: z
    .object({
      totalResults: z.number().optional(),
      resultsPerPage: z.number().optional(),
    })
    .optional(),
});

function ytPlaylistItemApiItemSchemaFix() {
  return ytPlaylistItemApiSchema;
}

export const ytVideoApiItemSchema = z.object({
  id: z.string().min(1),
  snippet: z
    .object({
      title: z.string().optional(),
      channelId: z.string().optional(),
      channelTitle: z.string().optional(),
      publishedAt: z.string().optional(),
      thumbnails: thumbnailsMapSchema.optional(),
    })
    .optional(),
  contentDetails: z
    .object({
      duration: z.string().optional(),
    })
    .optional(),
});

export const ytVideosListResponseSchema = z.object({
  items: z.array(ytVideoApiItemSchema).optional(),
});

export type YTChannelApiItem = z.infer<typeof ytChannelApiItemSchema>;
export type YTSubscriptionApiItem = z.infer<typeof ytSubscriptionApiItemSchema>;
export type YTPlaylistApiItem = z.infer<typeof ytPlaylistApiItemSchema>;
export type YTPlaylistItemApiItem = z.infer<typeof ytPlaylistItemApiSchema>;
export type YTVideoApiItem = z.infer<typeof ytVideoApiItemSchema>;

export interface YouTubePaginatedPage<T> {
  items: T[];
  nextPageToken?: string;
  totalResults?: number;
}

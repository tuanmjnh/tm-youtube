import type { YouTubeVideoItem } from '../domain/types';

export type { YouTubeVideoItem, YouTubeSearchResponse } from '../domain/types';

// 0 = seed data; the 30-day refresh policy treats these as stale on purpose.
const CURATED_FETCHED_AT = 0;

// Every entry is verified to embed and to have a live thumbnail (hqdefault).
export const OFFICIAL_CURATED_YOUTUBE_VIDEOS: YouTubeVideoItem[] = [
  {
    videoId: '36YnV9STBqc',
    title:
      'The Good Life Radio • 24/7 Live Radio | Best Relax House, Chillout, Study, Running, Gym, Happy Music',
    channelTitle: 'The Good Life Radio x Sensual Musique',
    channelId: 'UChs0pSaEoNLV4mevBFGaoKA',
    thumbnailUrl: 'https://i.ytimg.com/vi/36YnV9STBqc/hqdefault.jpg',
    publishedAt: '2020-03-27T17:19:07-07:00',
    durationLabel: 'LIVE',
    liveBroadcastContent: 'live',
    description: 'Official 24/7 live radio stream inside the official YouTube IFrame player.',
    metadataFetchedAt: CURATED_FETCHED_AT,
  },
  {
    videoId: 'lTRiuFIWV54',
    title: '1 A.M Study Session 📚 [lofi hip hop]',
    channelTitle: 'Lofi Girl',
    channelId: 'UCSJ4gkVC6NrvII8umztf0Ow',
    thumbnailUrl: 'https://i.ytimg.com/vi/lTRiuFIWV54/hqdefault.jpg',
    publishedAt: '2019-12-08T14:02:06-08:00',
    durationSeconds: 3674,
    description: 'Official Lofi Girl study session streamed in the official YouTube IFrame player.',
    metadataFetchedAt: CURATED_FETCHED_AT,
  },
  {
    videoId: 'aqz-KE-bpKQ',
    title: 'Big Buck Bunny 60fps 4K - Official Blender Foundation Short Film',
    channelTitle: 'Blender',
    channelId: 'UCSMOQeBJ2RAnuFungnQOxLg',
    thumbnailUrl: 'https://i.ytimg.com/vi/aqz-KE-bpKQ/hqdefault.jpg',
    publishedAt: '2014-11-10T06:05:55-08:00',
    durationSeconds: 635,
    description: 'Open-source animated short film hosted on the official YouTube player.',
    metadataFetchedAt: CURATED_FETCHED_AT,
  },
  {
    videoId: 'YE7VzlLtp-4',
    title: 'Big Buck Bunny',
    channelTitle: 'Blender',
    channelId: 'UCSMOQeBJ2RAnuFungnQOxLg',
    thumbnailUrl: 'https://i.ytimg.com/vi/YE7VzlLtp-4/hqdefault.jpg',
    publishedAt: '2008-05-29T04:24:26-07:00',
    durationSeconds: 597,
    description: 'Official HD Blender animation showcase.',
    metadataFetchedAt: CURATED_FETCHED_AT,
  },
  {
    videoId: 'M7lc1UVf-VE',
    title: 'YouTube Developers Live: Embedded Web Player Customization',
    channelTitle: 'Google for Developers',
    channelId: 'UC_x5XG1OV2P6uZZ5FSM9Ttw',
    thumbnailUrl: 'https://i.ytimg.com/vi/M7lc1UVf-VE/hqdefault.jpg',
    publishedAt: '2013-04-10T10:25:04-07:00',
    durationSeconds: 1344,
    description: 'Official YouTube IFrame Player API reference video.',
    metadataFetchedAt: CURATED_FETCHED_AT,
  },
  {
    videoId: 'LXb3EKWsInQ',
    title: 'COSTA RICA IN 4K 60fps HDR (ULTRA HD)',
    channelTitle: 'Jacob + Katie Schwarz',
    channelId: 'UCYq-iAOSZBvoUxvfzwKIZWA',
    thumbnailUrl: 'https://i.ytimg.com/vi/LXb3EKWsInQ/hqdefault.jpg',
    publishedAt: '2018-06-12T19:49:29-07:00',
    durationSeconds: 314,
    description: 'Ultra HD nature cinematography inside the official YouTube embed.',
    metadataFetchedAt: CURATED_FETCHED_AT,
  },
  {
    videoId: 'BHACKCNDMW8',
    title: '3 Hours of Amazing Nature Scenery & Relaxing Music for Stress Relief.',
    channelTitle: 'Cat Trumpet',
    channelId: 'UCI-Ho-GaKYbtMzXJWmWAsrg',
    thumbnailUrl: 'https://i.ytimg.com/vi/BHACKCNDMW8/hqdefault.jpg',
    publishedAt: '2019-05-07T07:41:33-07:00',
    durationSeconds: 10809,
    description: 'Long-form nature showcase rendered exclusively in the official YouTube IFrame.',
    metadataFetchedAt: CURATED_FETCHED_AT,
  },
];

export function findCuratedVideo(videoId: string): YouTubeVideoItem | undefined {
  return OFFICIAL_CURATED_YOUTUBE_VIDEOS.find((v) => v.videoId === videoId);
}

export function searchCuratedVideos(query: string): YouTubeVideoItem[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return OFFICIAL_CURATED_YOUTUBE_VIDEOS;
  return OFFICIAL_CURATED_YOUTUBE_VIDEOS.filter(
    (item) =>
      item.title.toLowerCase().includes(normalized) ||
      item.channelTitle.toLowerCase().includes(normalized)
  );
}

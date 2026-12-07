export interface YouTubeVideoItem {
  videoId: string;
  title: string;
  channelTitle: string;
  channelId: string;
  thumbnailUrl: string;
  publishedAt: string;
  durationLabel?: string;
  description?: string;
}

export interface YouTubeSearchResponse {
  items: YouTubeVideoItem[];
  source: 'youtube-api' | 'curated-official';
  notice?: string;
}

export const OFFICIAL_CURATED_YOUTUBE_VIDEOS: YouTubeVideoItem[] = [
  {
    videoId: 'jfKfPfyJRdk',
    title: 'Lofi Hip Hop Radio — Beats to Relax/Study to',
    channelTitle: 'Lofi Girl',
    channelId: 'UCSJ4gkVC6NrvII8umztf0Ow',
    thumbnailUrl: 'https://i.ytimg.com/vi/jfKfPfyJRdk/hqdefault.jpg',
    publishedAt: 'Live Official Stream',
    durationLabel: 'LIVE',
    description: 'Official YouTube Embedded Player stream for focus and ambient listening.',
  },
  {
    videoId: 'aqz-KE-bpKQ',
    title: 'Big Buck Bunny 60fps 4K — Blender Open Movie',
    channelTitle: 'Blender Foundation',
    channelId: 'UCSMOQeBJ2RAnuFungnQOxLg',
    thumbnailUrl: 'https://i.ytimg.com/vi/aqz-KE-bpKQ/hqdefault.jpg',
    publishedAt: 'Open Movie Showcase',
    durationLabel: '10:34',
    description: 'Open-source animated short film hosted on official YouTube player.',
  },
  {
    videoId: 'YE7VzlLtp-4',
    title: 'Big Buck Bunny — Official Blender Foundation Release',
    channelTitle: 'Blender Foundation',
    channelId: 'UCSMOQeBJ2RAnuFungnQOxLg',
    thumbnailUrl: 'https://i.ytimg.com/vi/YE7VzlLtp-4/hqdefault.jpg',
    publishedAt: 'Open Movie Archive',
    durationLabel: '09:56',
    description: 'Official HD Blender animation showcase.',
  },
  {
    videoId: 'M7lc1UVf-VE',
    title: 'YouTube Developers Live: Embedded Player API Demo',
    channelTitle: 'Google for Developers',
    channelId: 'UC_x5XG1OV2P6uZZ5FSM9Ttw',
    thumbnailUrl: 'https://i.ytimg.com/vi/M7lc1UVf-VE/hqdefault.jpg',
    publishedAt: 'Developer Reference',
    durationLabel: '22:15',
    description: 'Official YouTube IFrame Player API reference video.',
  },
  {
    videoId: 'LXb3EKWsInQ',
    title: 'COSTA RICA IN 4K 60fps HDR (Ultra HD)',
    channelTitle: 'Jacob + Katie Schwarz',
    channelId: 'UCa1yUix initial',
    thumbnailUrl: 'https://i.ytimg.com/vi/LXb3EKWsInQ/hqdefault.jpg',
    publishedAt: '4K HDR Showcase',
    durationLabel: '05:14',
    description: 'Ultra HD nature cinematography inside the official YouTube embed.',
  },
  {
    videoId: 'BHACKCNDMW8',
    title: 'Relaxing Nature & Rainforest Ambience 4K',
    channelTitle: 'Scenic Relaxation',
    channelId: 'UCwTRjvjVge51X-ILJ4i22ew',
    thumbnailUrl: 'https://i.ytimg.com/vi/BHACKCNDMW8/hqdefault.jpg',
    publishedAt: 'Scenic Showcase',
    durationLabel: '3:00:00',
    description: 'Long-form nature showcase rendered exclusively in official YouTube IFrame.',
  },
];

export function findCuratedVideo(videoId: string): YouTubeVideoItem | undefined {
  return OFFICIAL_CURATED_YOUTUBE_VIDEOS.find((v) => v.videoId === videoId);
}

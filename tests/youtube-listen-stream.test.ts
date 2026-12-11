import { beforeEach, describe, expect, it, vi } from 'vitest';

let coordinatorGeneration = 0;
const selectTrackSpy = vi.fn(async (_track: { id: string }, _queue: unknown[], _options: unknown) => {
  coordinatorGeneration += 1;
});
const stopPlaybackSpy = vi.fn(() => {
  coordinatorGeneration += 1;
});
const getGenerationSpy = vi.fn(() => coordinatorGeneration);
const extractMediaInBrowserSpy = vi.fn();
const downloadInBrowserSpy = vi.fn();
const hasJspiSupportSpy = vi.fn(() => true);
const openOpfsWritableSpy = vi.fn();
const tracksPutSpy = vi.fn();
const tracksGetSpy = vi.fn();

vi.mock('@/modules/player/controller/playerCoordinator', () => ({
  playerCoordinator: {
    selectTrack: selectTrackSpy,
    stopPlayback: stopPlaybackSpy,
    getGeneration: getGenerationSpy,
  },
}));

vi.mock('@/modules/downloader/extractors/ytDlpClient', () => ({
  extractMediaInBrowser: extractMediaInBrowserSpy,
  downloadInBrowser: downloadInBrowserSpy,
  hasJspiSupport: hasJspiSupportSpy,
}));

vi.mock('@/storage/opfs/opfsStorage', () => ({
  openOpfsWritable: openOpfsWritableSpy,
  readOpfsFile: vi.fn(),
}));

vi.mock('@/storage/db/mediaDb', () => ({
  db: {
    tracks: {
      put: tracksPutSpy,
      get: tracksGetSpy,
    },
    youtubeBookmarks: {
      where: vi.fn(),
    },
  },
}));


function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeVideo(videoId: string) {
  return {
    videoId,
    title: `Video ${videoId}`,
    channelId: 'UC123',
    channelTitle: 'Channel Name',
    thumbnailUrl: '',
    metadataFetchedAt: Date.now(),
  };
}

function makeAudioDescriptor(videoId: string) {
  return {
    id: `src_${videoId}`,
    providerId: 'yt-dlp',
    engine: 'client',
    canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
    title: `Video ${videoId}`,
    durationSeconds: 100,
    mediaType: 'audio-video',
    transport: 'progressive',
    formats: [
      {
        id: '140',
        label: 'M4A audio 128k',
        container: 'm4a',
        audioCodec: 'mp4a.40.2',
        bitrate: 128000,
        isMuxed: false,
        requiresMux: false,
        mimeType: 'audio/mp4',
        protocol: 'https',
        directUrl: `https://rr1---sn-4g5ednsd.googlevideo.com/videoplayback?video=${videoId}`,
      },
    ],
    capabilities: {
      canPlay: false,
      canDownload: true,
      canResume: false,
      requiresMux: false,
      requiresProxy: false,
      requiresHelper: false,
    },
    policy: { status: 'allowed', code: 'ALLOWED' },
  };
}

describe('listenToYouTubeVideo direct streaming', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    coordinatorGeneration = 0;
    hasJspiSupportSpy.mockReturnValue(true);
  });

  it('streams progressive audio directly via /api/media/stream without OPFS download or IndexedDB db.tracks writes', async () => {
    extractMediaInBrowserSpy.mockResolvedValueOnce({
      id: 'src_1',
      providerId: 'yt-dlp',
      engine: 'client',
      canonicalUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      title: 'Sample Song',
      durationSeconds: 212,
      mediaType: 'audio-video',
      transport: 'progressive',
      formats: [
        {
          id: '140',
          label: 'M4A audio 128k',
          container: 'm4a',
          audioCodec: 'mp4a.40.2',
          bitrate: 128000,
          isMuxed: false,
          requiresMux: false,
          mimeType: 'audio/mp4',
          protocol: 'https',
          directUrl: 'https://rr1---sn-4g5ednsd.googlevideo.com/videoplayback?itag=140',
        },
      ],
      capabilities: {
        canPlay: false,
        canDownload: true,
        canResume: false,
        requiresMux: false,
        requiresProxy: false,
        requiresHelper: false,
      },
      policy: { status: 'allowed', code: 'ALLOWED' },
    });

    const { listenToYouTubeVideo } = await import('@/modules/youtube/services/youtubeLibraryService');
    const stages: string[] = [];

    await listenToYouTubeVideo(
      {
        videoId: 'dQw4w9WgXcQ',
        title: 'Sample Song',
        channelId: 'UC123',
        channelTitle: 'Channel Name',
        thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
        metadataFetchedAt: Date.now(),
      },
      (stage) => stages.push(stage)
    );

    expect(stages).toEqual(['extract', 'stream']);
    expect(stopPlaybackSpy).toHaveBeenCalledTimes(1);
    expect(downloadInBrowserSpy).not.toHaveBeenCalled();
    expect(openOpfsWritableSpy).not.toHaveBeenCalled();
    expect(tracksPutSpy).not.toHaveBeenCalled();
    expect(tracksGetSpy).not.toHaveBeenCalled();

    expect(selectTrackSpy).toHaveBeenCalledTimes(1);
    const [track, queue, opts] = selectTrackSpy.mock.calls[0] as unknown as [
      { sourceType: string; url: string; opfsKey?: string; sourceProviderId: string },
      unknown[],
      { autoplay: boolean; origin: string },
    ];
    expect(track.sourceType).toBe('direct-audio');
    expect(track.sourceProviderId).toBe('youtube');
    expect(track.opfsKey).toBeUndefined();
    expect(track.url).toBe(
      '/api/media/stream?url=https%3A%2F%2Frr1---sn-4g5ednsd.googlevideo.com%2Fvideoplayback%3Fitag%3D140'
    );
    expect(queue).toHaveLength(1);
    expect(opts).toEqual({ autoplay: true, origin: 'user-action' });
  });

  it('stops the previous source and ignores an older extraction that finishes late', async () => {
    const first = deferred<ReturnType<typeof makeAudioDescriptor>>();
    const second = deferred<ReturnType<typeof makeAudioDescriptor>>();
    extractMediaInBrowserSpy
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    const { listenToYouTubeVideo } = await import('@/modules/youtube/services/youtubeLibraryService');
    const firstRequest = listenToYouTubeVideo(makeVideo('videoA'));
    const secondRequest = listenToYouTubeVideo(makeVideo('videoB'));

    expect(stopPlaybackSpy).toHaveBeenCalledTimes(2);

    first.resolve(makeAudioDescriptor('videoA'));
    await expect(firstRequest).rejects.toMatchObject({ name: 'AbortError' });

    second.resolve(makeAudioDescriptor('videoB'));
    await secondRequest;

    expect(selectTrackSpy).toHaveBeenCalledTimes(1);
    expect(selectTrackSpy.mock.calls[0]?.[0]).toMatchObject({ id: 'trk_yt_videoB' });
  });

  it('does not let a pending Listen action replace a newer Watch or player selection', async () => {
    const pending = deferred<ReturnType<typeof makeAudioDescriptor>>();
    extractMediaInBrowserSpy.mockReturnValueOnce(pending.promise);

    const { listenToYouTubeVideo } = await import('@/modules/youtube/services/youtubeLibraryService');
    const request = listenToYouTubeVideo(makeVideo('videoA'));

    // Any later coordinator selection/stop increments this shared playback generation.
    coordinatorGeneration += 1;
    pending.resolve(makeAudioDescriptor('videoA'));

    await expect(request).rejects.toMatchObject({ name: 'AbortError' });
    expect(selectTrackSpy).not.toHaveBeenCalled();
  });

  it('throws cleanly if the browser lacks JSPI support', async () => {
    hasJspiSupportSpy.mockReturnValue(false);
    const { listenToYouTubeVideo } = await import('@/modules/youtube/services/youtubeLibraryService');

    await expect(
      listenToYouTubeVideo({
        videoId: 'dQw4w9WgXcQ',
        title: 'Sample Song',
        channelId: 'UC123',
        channelTitle: 'Channel Name',
        thumbnailUrl: '',
        metadataFetchedAt: 0,
      })
    ).rejects.toThrow(/JSPI is required/);
  });
});

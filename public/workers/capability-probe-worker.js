const YOUTUBE_HOSTS = [
  'youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
];

function isYouTubeHost(urlString) {
  try {
    const host = new URL(urlString).hostname.toLowerCase();
    return YOUTUBE_HOSTS.some(
      (yt) => host === yt || host.endsWith('.' + yt)
    );
  } catch {
    return false;
  }
}

self.addEventListener('message', (event) => {
  const { requestId, action, payload } = event.data || {};
  if (!requestId) return;

  if (action === 'ping') {
    self.postMessage({
      requestId,
      ok: true,
      result: {
        pong: true,
        workerReady: true,
        hasJspiInWorker:
          typeof WebAssembly !== 'undefined' && 'Suspending' in WebAssembly,
        timestamp: Date.now(),
      },
    });
    return;
  }

  if (action === 'probe') {
    self.postMessage({
      requestId,
      ok: true,
      result: {
        hasJspiInWorker:
          typeof WebAssembly !== 'undefined' && 'Suspending' in WebAssembly,
        hasOpfsInWorker:
          typeof navigator !== 'undefined' &&
          'storage' in navigator &&
          typeof navigator.storage?.getDirectory === 'function',
        hardwareConcurrency:
          typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 1 : 1,
      },
    });
    return;
  }

  if (action === 'inspect-url') {
    const rawUrl = payload && typeof payload.url === 'string' ? payload.url : '';
    if (isYouTubeHost(rawUrl)) {
      self.postMessage({
        requestId,
        ok: false,
        error:
          'YOUTUBE_OFFICIAL_PLAYER_ONLY: Worker refused YouTube URL extraction.',
      });
      return;
    }

    self.postMessage({
      requestId,
      ok: true,
      result: {
        url: rawUrl,
        policyCleared: true,
      },
    });
    return;
  }

  self.postMessage({
    requestId,
    ok: false,
    error: `Unknown worker RPC action: ${String(action)}`,
  });
});

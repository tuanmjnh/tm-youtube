# Architecture Decision Record 003: in-browser YouTube listening supersedes 002

**Supersedes ADR 002.**

> Superseded in part by [ADR-004](./004-youtube-playback-boundary.md). The player boundary
> changed; the Listen mechanism did not.

## Context

ADR 002 kept YouTube to the official IFrame player because the YouTube API Services Developer
Policies forbid isolating, downloading or archiving YouTube content. The product owner has
since asked for a "Listen" action that plays YouTube audio inside the app, with extraction,
download and playback all performed in the browser. That is a deliberate reversal of the ADR
002 boundary, taken with the policy risk on record.

## Decision

- The home feed (`/`) is the only YouTube surface besides the watch page. The separate
  `/youtube` discovery route is gone; `/?q=` carries the search state.
- Each video card offers **Watch** (official IFrame embed at `/youtube/watch/[videoId]`,
  unchanged) and **Listen**.
- **Listen** runs in the client only: `@project516/yt-dlp-wasm` extracts an audio-only format,
  `downloadInBrowser` returns the bytes, they are written to OPFS, and the global player
  (`audioPlaybackService`) plays them. Nothing is uploaded and no server job is created. The
  only server involvement is the existing CORS proxy (`/api/ytdlp-proxy`), because
  `googlevideo` refuses browser fetches.
- A listened video becomes a local track (`trk_yt_<videoId>`, `sourceType: 'opfs-file'`) so a
  second play is instant. Its `rights` is `unknown`, not `user-owned`.
- `/music` and `/music/podcasts` are removed. Music playback is the persistent global player;
  the Library (`/library`) is the audio/file/playlist/history surface.
- The generic downloader keeps blocking the YouTube host family. Listening is a separate path:
  it never queues a `DownloadJobRecord`, so no YouTube link enters the download queue.

## Consequences

- Policy risk is real: the app uses the YouTube Data API, and its terms forbid this. Losing
  API access (or the whole project) is an accepted, owner-approved risk.
- First Listen on a cold tab pulls the ~43 MB Pyodide/yt-dlp engine and needs JSPI
  (Chrome 137+, Firefox 153+, Safari 27+). Older browsers get a clear toast instead.
- Local file import and playlist creation lived only on `/music`; they have no replacement UI
  yet. Existing playlists stay visible (and deletable) in the Library.
- `tests/downloader-policies.test.ts` and `tests/youtube-policy-guard.test.ts` still assert the
  downloader block; they describe the download queue, not the Listen path.

## Related

- `docs/decisions/002-youtube-audio-extraction-tradeoff.md` (superseded).
- `modules/youtube/services/youtubeLibraryService.ts` (`listenToYouTubeVideo`).

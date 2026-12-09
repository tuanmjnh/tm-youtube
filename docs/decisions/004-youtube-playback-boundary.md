# Architecture Decision Record 004: one player shell, in-place YouTube viewing

**Supersedes ADR 003 in part** (the player boundary only; the Listen mechanism is unchanged).

## Context

ADR 003 built Listen around a singleton audio service and kept viewing on a separate watch
page `/youtube/watch/[videoId]`. That left two player surfaces with different lifetimes: the
watch page owned the iframe, the audio service owned its `<audio>`, and nothing prevented both
from playing at once. Cards could only navigate, so every video click re-rendered the whole page.

## Decision

- **One coordinator owns playback.** `modules/player/controller/playerCoordinator.ts` holds at
  most one live adapter (`audio`, `video`, `youtube-embed`), exposes capabilities per kind, and
  the store mirrors only what the adapter reports from real media events.
- **Engines stay native.** `<audio>`/`<video>` plus a lazy-imported `hls.js` for HLS audio. No
  Video.js, no wrapper library.
- **Viewing is in place.** Video cards link to `/?v=<id>` and the theater renders above the
  discovery feed. `/youtube/watch/<id>` redirects there, so old links keep working.
- **Listen keeps its path.** `Listen` still runs `yt-dlp-wasm` in the browser into OPFS and
  plays through the same audio service. Only one engine plays at a time: starting audio tears
  down a visible embed, and starting an embed tears down audio.

## Consequences

- Media bytes come from the origin to the browser; only metadata passes through the Next API.
- The audio adapter is the single place that branches service-vs-HLS. HLS audio resolves the
  master playlist's DEFAULT audio rendition before handing it to `hls.js`, because `hls.js` would
  otherwise download the muxed video variant onto an `<audio>` element.
- The shell mounts `PlayerHost` once; a route change no longer creates or destroys the player.
- ADR 003's policy risk note is unchanged and still applies.

## Related

- `docs/decisions/003-youtube-client-side-listening.md` (superseded in part).
- `docs/superpowers/specs/2026-12-09-unified-player-design.md`.

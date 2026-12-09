# Architecture Decision Record 002: YouTube stays with the official player

> **Superseded by [ADR 003](./003-youtube-client-side-listening.md).** Kept for history; the
> player-only boundary no longer describes the shipped app.

## Context

`tm-youtube` is a YouTube API Client: discovery goes through the YouTube Data API v3 and viewing through the official IFrame Player. The YouTube API Services Developer Policies forbid downloading, isolating, archiving, or building a separate audio/video experience from YouTube content, and they apply to any client of the API — there is no personal-use exemption.

ADR 001 recorded a `YouTubePolicyGuard` that blocked YouTube URLs from the downloader. ADR 002 first reversed it, allowing extraction; this revision reverses that reversal and supersedes it.

## Decision

YouTube resources are discovery/viewing only, through the official player:

- Video viewing uses the visible YouTube Embedded Player. No raw stream extraction, no proxying, no audio-track isolation, no hidden or background playback.
- Music listening leaves the app: the watch page links to `https://music.youtube.com/watch?v=…`.
- The generic downloader blocks the whole YouTube host family (`youtube.com`, `youtu.be`, `m.`, `music.`, `gaming.`) in `modules/downloader/policies/policyRegistry.ts` before any provider is dispatched. `tests/downloader-policies.test.ts` asserts the block.
- Jobs queued before the gate fail on resume/retry instead of reaching the extractor, and a finished YouTube audio job is never promoted to a Music track (`shouldCreateAudioTrack`).
- The Music library only accepts permitted non-YouTube audio (local files, direct permitted URLs, podcast RSS/HLS). There is no YouTube search tab and no save-audio action in Music.

Consequences:

- yt-dlp (client WASM engine and server fallback) remains available for the non-YouTube sites it is permitted to handle; the provider no longer advertises YouTube.
- Existing local files and OPFS copies are preserved. No automatic cleanup runs, because deleting a user's stored files is not this decision's call.
- Embeddable/made-for-kids handling stays in the player layer: unembeddable videos link out, and made-for-kids videos use the privacy-enhanced embed and are not recorded in local history.

## Related

- `docs/TM-Youtube-UI-Playback-Review-v3.md` §1 and §11.
- `docs/decisions/001-*.md` (superseded on the downloader point).

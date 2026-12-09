# Architecture Decision Record 002: YouTube audio extraction stays enabled

## Context

`tm-youtube` is a YouTube API Client: search goes through the YouTube Data API v3 and playback through the official IFrame Player. The YouTube API Services Developer Policies forbid downloading, isolating, or storing audio or video content. `SaveAudioButton` plus the permissive YouTube entry in `modules/downloader/policies/policyRegistry.ts` therefore is a policy risk, not a bug — and `tests/downloader-policies.test.ts` asserts YouTube stays downloadable.

ADR 001 recorded the opposite decision (a `YouTubePolicyGuard` that blocked YouTube URLs from the downloader). That guard was removed when the owner asked for the downloader to support as many formats as possible; this ADR supersedes ADR 001 on that one point.

## Decision

Keep YouTube audio extraction enabled (owner call, 2026-12-08). This is a personal-use tool, not a published YouTube integration, so the API Services ToS obligation does not apply to an audience we do not have.

Consequences:

- `policyRegistry.ts` stays permissive for YouTube and `tests/downloader-policies.test.ts` stays green. Treat that test as intent, not as an accident.
- The official routes remain the only recommended listening paths in the product: the IFrame player for video, **Open in YouTube Music** for music. The downloader is a secondary, user-initiated action.
- Extracted `googlevideo` URLs are never streamed directly. They expire within hours, are bound to the requesting IP, and streaming them would turn OPFS into a proxy. Playback is from the OPFS copy only (`opfs-file` tracks); the guard in `audioPlaybackService.ts` / `hlsVideoAdapter.ts` enforces that.
- If this ever ships as a YouTube API product, delete `SaveAudioButton`, re-block YouTube in `policyRegistry.ts`, restore the guard test, and move listening to YouTube Music.

## Related

- `docs/TM-Youtube-Playback-WASM-Architecture-Review-v2.md` §5 and §9.

# Direct Download Support Matrix

**Related plan:** `TM-Youtube-Direct-Download-Stabilization-Plan-v1.md`
**Date:** 2026-12-13

This table says what `/downloads` can do today. It separates "works by design" from
"depends on the source server".

## Modes

| Mode | Media bytes pass through a TM-Youtube server? | Server routes used |
|---|---|---|
| `client-only` (default) | No | None. No `/api/downloader/fetch`, `/api/downloader/inspect`, `/api/ytdlp-proxy` |
| `server-assisted` (opt-in) | Yes, for yt-dlp jobs | `/api/downloader/fetch`, `/api/downloader/inspect`, `/api/ytdlp-proxy` |

The mode is a setting in **Downloads → Download network mode**. The build-time default can be pinned with `NEXT_PUBLIC_DOWNLOAD_NETWORK_MODE=server-assisted`.

## Supported cases

| Case | Mode | Notes |
|---|---|---|
| Direct HTTPS audio/video file with CORS permission | client-only | Browser `fetch` → OPFS stream → Save to device |
| Direct HTTPS file with `HEAD` blocked (405/501) | client-only | Bounded `Range: bytes=0-1` probe |
| Direct HTTPS file with Range support and ETag / Last-Modified | client-only | Resume continues from the saved offset |
| Direct HTTPS file without Range support | client-only | Download starts from byte 0; resume is unavailable |
| Public non-DRM HLS VOD with CORS-readable playlist and segments | client-only | Segments staged per segment in OPFS temp dir, then merged |
| Podcast RSS / XML feed | client-only | Feed is parsed locally; enclosure is a direct URL |
| Android APK with a direct media URL | client-only | Android native downloader writes to the device Downloads folder |
| Page URL (YouTube, Vimeo, SoundCloud, …) in a browser with JSPI | client-only | In-tab yt-dlp engine. Needs `NEXT_PUBLIC_YTDLP_PROXY_URL`; the same-origin proxy route is not used |

## Unsupported cases

| Case | Mode | Why |
|---|---|---|
| Source without `Access-Control-Allow-Origin` | client-only | Browser cannot read the response. The UI reports `CORS_BLOCKED` |
| `http://` media URL | both | HTTPS is required for remote direct downloads |
| Private / loopback / link-local host | both | Blocked by the source policy |
| `text/html` response | client-only | Not a media file. `NOT_MEDIA` |
| HTTP 401 / 403 | both | The source needs a login or denies access |
| DRM-protected HLS / DASH | both | Not supported |
| YouTube watch page without JSPI and without server-assisted mode | client-only | No in-browser engine, no server route allowed |
| Page extraction with no configured proxy | client-only | `EXTRACTION_PROXY_NOT_CONFIGURED` |
| File larger than the in-browser engine limit | client-only | `CLIENT_ONLY_SIZE_LIMIT`; the job fails instead of using a server |
| Browser storage full | both | `QUOTA_EXCEEDED` |
| Browser without OPFS | both | `OPFS_UNSUPPORTED` |

## CORS requirements for a publisher

For a reliable browser direct download, the source host must send:

- `Access-Control-Allow-Origin` for the app origin (or `*` for public resources)
- `Access-Control-Allow-Methods` with `GET` and `HEAD`
- `Access-Control-Allow-Headers` with `Range`
- `Access-Control-Expose-Headers` with `Content-Length`, `Content-Range`, `Accept-Ranges`, `ETag`, `Last-Modified`, `Content-Disposition`

Hosting changes cannot add these headers to a domain you do not control.

## Error codes shown in diagnostics

`CORS_BLOCKED`, `NETWORK_ERROR` / `CORS_OR_NETWORK_ERROR`, `NOT_MEDIA`, `RANGE_UNSUPPORTED`,
`OPFS_UNSUPPORTED`, `QUOTA_EXCEEDED`, `CLIENT_ENGINE_UNSUPPORTED`,
`EXTRACTION_PROXY_NOT_CONFIGURED`, `CLIENT_ONLY_SIZE_LIMIT`, `POLICY_BLOCKED`,
`HTTP_401` / `HTTP_403` / `HTTP_404` (reported through the HTTP status message).

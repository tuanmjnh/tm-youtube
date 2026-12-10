# TM-Youtube — Google Read-Only Integration & Local-First Data Specification

**Version:** 1.0  
**Date:** 2026-12-10  
**Project:** TM-Youtube  
**Document type:** AI Coding Agent Implementation Specification  
**Primary goal:** Add optional Google sign-in and read-only YouTube account data mapping, while keeping all application data local to the user's device.

---

## 1. Executive Summary

Implement an optional Google integration for TM-Youtube. A user can connect a Google account, grant read-only YouTube permission, and view the Google/YouTube data that Google officially makes available to the application.

The application must remain **local-first and browser-only** for this feature:

- No MongoDB.
- No SQL database.
- No server-side database of any kind.
- No TM-Youtube account system.
- No custom backend authentication/session service.
- No server-side storage of user profile, YouTube data, OAuth tokens, or activity.
- No cloud synchronization between devices.
- No write operations against the user's YouTube account.
- No requirement to sign in before using the app.

Google is only an external identity/data source. TM-Youtube maps supported Google/YouTube responses into its own frontend read models. Cached data is stored on the current device using the existing IndexedDB/Dexie storage layer. `localStorage` is reserved for small non-sensitive preferences only.

This is **not** a replacement for YouTube's official app and must not pretend that the YouTube Data API exposes private watch history or the personalized Home recommendation feed. Those data are not available through the ordinary YouTube Data API.

### 1.1 Product decisions

| Decision | Required behavior |
|---|---|
| App usage without Google | Must continue to work fully for existing local features |
| Google login | Optional |
| YouTube data permission | Separate, explicit consent after sign-in |
| Data access | Read-only only |
| Data source | Official Google Identity Services and YouTube Data API v3 |
| Data persistence | Current device only |
| Main persistent store | Existing IndexedDB/Dexie database, extended carefully |
| `localStorage` | Small UI preferences only; never OAuth tokens or large API datasets |
| Backend / MongoDB | Prohibited for this feature |
| Cross-device sync | Out of scope; do not imply that Google login provides it |
| Delete data | User can clear cached Google data and disconnect/revoke access |
| API token | Memory only; do not persist to localStorage, IndexedDB, CacheStorage, OPFS, cookies, or URL |
| YouTube mutations | Not allowed: no like, subscribe, create playlist, edit playlist, delete, comment, upload, or other write action |

---

## 2. Important API Capabilities and Limitations

The AI agent must verify the latest official Google documentation before implementing API behavior. Do not infer API capability from the YouTube website UI.

### 2.1 Supported data (subject to the user's consent and API availability)

Use the YouTube Data API v3 with the minimum scope:

`https://www.googleapis.com/auth/youtube.readonly`

Potentially useful read operations include:

| Data | Official API method / approach | Implementation notes |
|---|---|---|
| Google account identity | Google Identity Services sign-in | Display name, email and avatar only when returned and consented to |
| Authenticated YouTube channel | `channels.list` with `mine=true` | Use for the current authorized YouTube channel; account/channel may not always map 1:1 |
| User subscriptions | `subscriptions.list` with `mine=true` | Paginate using `nextPageToken`; respect quota |
| User playlists | `playlists.list` with `mine=true` | Only playlists exposed to the authenticated account; respect privacy and API response |
| Playlist entries | `playlistItems.list` with the selected accessible playlist ID | Load on demand when a user opens a playlist; do not eagerly load every playlist's contents |
| Video metadata | `videos.list` by known video IDs | Use for title, channel, thumbnail, duration and other returned public/authorized metadata |
| Public channel information | `channels.list` by channel ID | Public channel data can be shown without assuming it belongs to the user |

The `youtube.readonly` scope is a read-only scope. Do not request broad `youtube`, `youtube.force-ssl`, `youtube.upload`, or partner scopes for this feature.

### 2.2 Data the normal YouTube Data API does NOT provide

The UI and code must not claim that these are available through ordinary YouTube Data API calls:

1. **Private watch history:** YouTube watch-history playlist items are not accessible through the API.
2. **Watch Later playlist:** The special Watch Later playlist is not accessible through the API.
3. **Personalized YouTube Home feed:** `activities.list(home=true)` is deprecated/unsupported and returns an empty response.
4. **YouTube's private recommendation model:** There is no general public Data API method that returns the exact personalized Home recommendations shown in youtube.com for the signed-in user.
5. **A complete history of everything watched on the Google account:** Do not derive this from subscriptions, playlist items, channel activities, or local playback history.

If any requested feature requires one of these unavailable datasets, show a truthful unsupported/empty state and explain the limitation. Do not scrape private YouTube pages, copy session cookies, impersonate browser requests, or bypass API authorization.

### 2.3 Optional future import path — not part of the first implementation

Google Data Portability API includes a YouTube activity export scope such as:

`https://www.googleapis.com/auth/dataportability.myactivity.youtube`

This is a separate data portability/export workflow, not a live watch-history or recommendation feed API. It involves restricted/sensitive permission handling and Google verification requirements. Do not request this scope in the initial implementation.

A future optional feature may let users manually import a Google Takeout / Data Portability export file in the browser and parse it locally. That feature must:

- Be explicitly initiated by the user.
- Parse the selected file locally in the browser.
- Never upload the archive to a TM-Youtube server.
- Store imported records in the existing IndexedDB database.
- Provide preview, duplicate detection, import scope selection and delete controls.
- Keep imported records clearly labeled as **imported archive data**, not live Google API data.

---

## 3. Required User Experience

### 3.1 Connection states

Implement clear UI states, not one generic signed-in boolean:

1. `disconnected` — no Google identity connected.
2. `google-signed-in` — Google identity is known, but YouTube read access has not been granted.
3. `youtube-authorized` — Google identity is connected and a valid in-memory YouTube access token is available.
4. `token-expired` — access token expired or became invalid; request authorization again when needed.
5. `permission-denied` — user declined or revoked YouTube access.
6. `loading` — an API request is in progress.
7. `offline-with-cache` — no network, but locally cached data exists.
8. `error` — API/network/quota/configuration error, with a recoverable explanation.

Represent this as a typed state machine or equivalent discriminated union. Avoid scattered booleans that can become inconsistent.

### 3.2 Account connection flow

The desired interaction is:

1. User opens **Settings → Accounts / Google** (or the existing settings section best suited to the current app structure).
2. User selects **Sign in with Google**.
3. Use Google Identity Services to obtain identity information using the sign-in flow.
4. Show the account identity in the app. This does not grant YouTube Data API access by itself.
5. Show a separate action: **Connect YouTube account (read-only)**.
6. Before opening Google's consent dialog, explain in plain language which YouTube data will be read: channel information, subscriptions and accessible playlists.
7. Request only `youtube.readonly` using Google Identity Services authorization.
8. If permission succeeds, obtain the access token in memory and fetch only the minimum initial dataset.
9. Save sanitized API data locally in IndexedDB.
10. Allow the user to refresh data, disconnect the connection, clear local Google data, or revoke access.

Do not make Google login mandatory for audio playback, video playback, downloads, local playlists, or any existing feature.

### 3.3 First-run and returning user behavior

- If the user has not connected Google, show the current app exactly as a usable local-first app.
- Do not trigger a Google popup automatically on page load.
- Do not request YouTube scope during an unrelated feature flow.
- Do not repeatedly prompt for consent after denial.
- On a later visit, restore the local profile/cache display if present, but treat the OAuth access token as unavailable until reacquired.
- A cached account profile is a local display snapshot, not proof that the Google session is still active.
- When an API request needs authorization and there is no valid in-memory access token, show a deliberate **Reconnect / Authorize** action.

### 3.4 User-facing data labels

Every view that displays mapped data should identify its source:

- `Google account` for identity details.
- `YouTube account data` for API results.
- `Cached on this device` for local snapshots.
- `Last refreshed: ...` for freshness metadata.
- `Offline / cached copy` when showing data without a successful live refresh.
- `Imported archive` for future manual imports, if implemented later.

Never label TM-Youtube playback records as YouTube account watch history. Use a distinct term such as **TM-Youtube listening history** or **TM-Youtube playback history**.

---

## 4. Authentication and Authorization Architecture

### 4.1 Separate authentication from YouTube authorization

Use Google Identity Services (GIS) in the browser. Treat the two flows as independent:

**Authentication / identity**
- Purpose: display which Google account the user selected.
- Use the official Sign in with Google flow.
- Request only identity scopes (`openid`, `email`, `profile`) through the supported GIS sign-in integration.
- Do not use identity sign-in as evidence that YouTube API access is granted.

**YouTube API authorization**
- Purpose: request permission to read supported YouTube account data.
- Use the GIS OAuth 2.0 authorization/token client supported for browser applications.
- Request `https://www.googleapis.com/auth/youtube.readonly` only after explicit user action.
- Keep granted scopes and token expiry in runtime memory/state only.

Do not use deprecated Google Sign-In libraries. Do not invent a custom OAuth implementation if GIS already supports the required browser flow.

### 4.2 No backend and no client secret

This feature must not add a backend OAuth callback or token exchange server because the chosen product architecture is browser-only.

- Use a Google OAuth **Web application client ID** configured for authorized JavaScript origins.
- The client ID is public application configuration, not a secret.
- Never put a Google client secret in `NEXT_PUBLIC_*`, frontend bundles, Git, or app configuration.
- Use an API key only for YouTube Data API requests that require one; restrict it in Google Cloud Console to the YouTube Data API and the deployed web origins/referrers where applicable.
- Do not treat a browser-exposed API key as a secret.
- Keep runtime config consistent with the existing Next.js environment/config conventions.

### 4.3 Access token lifecycle

Because there is no backend token vault:

- Store access tokens in memory only (for example in a provider/controller module and transient state).
- Never persist access tokens or ID tokens to localStorage, IndexedDB, CacheStorage, OPFS, cookies, service worker messages, URL parameters, logs, analytics, or error reports.
- Do not request or store refresh tokens in this browser-only implementation.
- Treat tokens as temporary and reacquire authorization through GIS when necessary.
- Track `expires_in` / expiry time and proactively mark token state as expired shortly before expiry.
- On `401` or `invalid_grant`/authorization errors, invalidate the current in-memory token and ask the user to reconnect.
- Do not spin in automatic authorization loops.
- On disconnect, clear tokens from memory and revoke authorization using the documented GIS revoke mechanism where supported.

### 4.4 Identity data trust model

There is no TM-Youtube backend to protect, so Google identity is a local personalization convenience, not a server security boundary.

- Treat profile fields returned by GIS as display data.
- Do not use a decoded, unverified JWT payload for security-sensitive authorization.
- If the app later introduces protected server resources, stop and redesign authentication with proper server-side ID token validation before adding those resources.
- Never build a pseudo-account password system on top of the locally cached Google profile.

---

## 5. Local-First Storage Architecture

### 5.1 Storage responsibilities

Use the existing local storage architecture already present in TM-Youtube. Inspect current Dexie schema, migration conventions and stores before adding new structures. Avoid introducing a second IndexedDB database or duplicate persistence layer.

| Storage | Use | Must not store |
|---|---|---|
| IndexedDB / existing Dexie | Google profile snapshot, channel metadata, subscriptions, playlists, playlist items, cache metadata, optional imported archive data | OAuth access/refresh/ID tokens |
| `localStorage` | Small UI preferences such as whether Google section is collapsed, last selected tab, opt-in display preferences | Large API payloads, token data, full history, playlist collections |
| CacheStorage | Existing PWA/runtime asset caching only | Google API JSON responses or OAuth secrets by default |
| OPFS | Existing user media/download data only | Google profile and API records |
| React/Zustand/provider memory | Temporary access token and transient connection state | Long-lived persistent identity secrets |

IndexedDB is a browser-local database. It does not imply MongoDB or a remote service.

### 5.2 Data isolation by Google account

- Use Google's stable account subject identifier (`sub`) as the local account key when available.
- Do not key data only by email because email can change.
- Scope all Google-derived records to `googleAccountSub`.
- Never merge data from two Google accounts automatically.
- If the connected account changes, display only that account's records.
- Keep old account caches locally until the user deletes them, unless the user selects a clear-on-disconnect preference.

### 5.3 Suggested local schema

Adapt names to the existing Dexie schema; do not copy this blindly if equivalent stores already exist.

```ts
interface LocalGoogleAccount {
  id: string; // Google OIDC sub
  email?: string;
  name?: string;
  pictureUrl?: string;
  connectedAt: number;
  lastIdentitySeenAt: number;
  youtubeAuthorizationState: 'not-authorized' | 'authorized-before' | 'revoked' | 'unknown';
}

interface LocalYouTubeChannel {
  id: string; // channel ID
  googleAccountSub: string;
  title?: string;
  description?: string;
  customUrl?: string;
  thumbnails?: Record<string, unknown>;
  publishedAt?: string;
  statistics?: Record<string, unknown>;
  rawResource?: unknown; // optional; keep only fields needed by product
  fetchedAt: number;
}

interface LocalYouTubeSubscription {
  id: string; // subscription resource ID or stable composite key
  googleAccountSub: string;
  channelId: string;
  channelTitle?: string;
  channelDescription?: string;
  thumbnails?: Record<string, unknown>;
  subscribedAt?: string;
  resource?: unknown;
  fetchedAt: number;
}

interface LocalYouTubePlaylist {
  id: string; // YouTube playlist ID
  googleAccountSub: string;
  title: string;
  description?: string;
  channelId?: string;
  channelTitle?: string;
  itemCount?: number;
  privacyStatus?: string;
  thumbnails?: Record<string, unknown>;
  fetchedAt: number;
}

interface LocalYouTubePlaylistItem {
  id: string; // playlist item resource ID
  googleAccountSub: string;
  playlistId: string;
  videoId?: string;
  position?: number;
  title?: string;
  channelTitle?: string;
  thumbnails?: Record<string, unknown>;
  publishedAt?: string;
  fetchedAt: number;
}

interface GoogleDataCacheMetadata {
  id: string; // `${googleAccountSub}:${resourceType}:${resourceId ?? 'all'}`
  googleAccountSub: string;
  resourceType: 'channel' | 'subscriptions' | 'playlists' | 'playlist-items' | 'video-details';
  resourceId?: string;
  fetchedAt: number;
  expiresAt: number;
  pageToken?: string;
  isComplete: boolean;
  lastErrorCode?: string;
}
```

Schema principles:

- Store normalized, minimal fields required by the UI.
- Keep an optional raw response only when required for forward compatibility; if stored, it must be account-scoped and deletable.
- Avoid storing redundant large response objects when normalized fields are enough.
- Preserve source identifiers so records can be refreshed and deduplicated.
- Use IndexedDB transactions for multi-store updates so a failed refresh does not leave half-updated data.
- Apply schema version migrations consistent with the current Dexie setup.
- Add indexes for `googleAccountSub`, `channelId`, `playlistId`, `fetchedAt` and other real query patterns.

### 5.4 Cache freshness policy

Define explicit cache freshness rather than fetching the same data every time the app opens. Starting values (tune after reviewing quota and actual use):

| Resource | Suggested TTL | Fetch behavior |
|---|---:|---|
| Google identity snapshot | 7 days (display cache only) | Refresh on explicit sign-in |
| Own channel profile | 24 hours | Fetch after authorization; manual refresh available |
| Subscriptions | 6 hours | First page on initial connection; paginate when user opens/scrolls |
| Playlists | 6 hours | Fetch list on first visit to library; manual refresh |
| Playlist items | 30 minutes | Fetch only when user opens a playlist; paginate |
| Video details | 24 hours | Batch known IDs; deduplicate requests |

Rules:

- TTL controls whether a network refresh is recommended; it must not prevent the user from viewing an existing local cache.
- When offline, show cached data with a visible stale/offline label.
- Never silently replace valid cached data with an empty response caused by a transient API error.
- Update cache timestamps only after a successful response and successful local transaction.
- A user-triggered refresh may bypass TTL but must still respect API quotas.
- Provide per-section refresh controls and a global **Refresh Google data** action.

### 5.5 Delete and disconnect semantics

Provide separate actions with confirmation and clear explanations:

1. **Sign out / Disconnect Google identity**
   - Clear in-memory tokens and identity runtime state.
   - Attempt OAuth revocation when the user chooses to revoke permissions.
   - Keep local cached data only if user chooses to retain it.
2. **Clear cached Google data on this device**
   - Delete all IndexedDB records for the selected `googleAccountSub` from Google integration stores.
   - Do not delete downloads, local playlists, local playback history, user preferences outside this integration, or WASM runtime cache.
3. **Clear all Google accounts and cached Google data**
   - Delete all account-scoped Google integration records.
   - Clear related small preferences if appropriate.
4. **Revoke YouTube access**
   - Use documented Google GIS revoke behavior where supported.
   - Explain that disconnecting locally and revoking Google permission are related but distinct operations.

Do not claim that deleting TM-Youtube's local cache deletes records from the Google account. This app is read-only and must not attempt to delete Google-side history or playlists.

---

## 6. Data Mapping / Repository Layer

### 6.1 Suggested module boundaries

Follow the current repository conventions; suggested conceptual boundaries:

```text
modules/
  google/
    auth/
      googleIdentityClient.ts
      googleAuthorizationClient.ts
      googleConnectionController.ts
      googleConnection.types.ts
    youtube-data/
      youtubeDataApiClient.ts
      youtubeAccountRepository.ts
      youtubeMappers.ts
      youtubeData.types.ts
      youtubeApiErrors.ts
    storage/
      googleLocalRepository.ts
      googleCachePolicy.ts
    hooks/ or stores/
      useGoogleConnection.ts
      useGoogleYouTubeData.ts
```

Possible UI locations (adapt to existing routes/components):

```text
app/settings/accounts/ or app/settings/providers/
components/settings/google-account-card.tsx
components/settings/youtube-data-permission-card.tsx
components/google/subscription-list.tsx
components/google/playlist-list.tsx
components/google/playlist-detail.tsx
```

Do not create all these paths if the repo already has appropriate equivalents. First inspect current architecture and reuse its patterns.

### 6.2 Repository pattern

UI components must not call Google endpoints directly. Use this flow:

```text
UI component
  -> application hook/controller
    -> account repository
      -> YouTube Data API client (network GET only)
      -> mapper/normalizer
      -> local IndexedDB repository
```

The UI should read from local repositories and ask the controller to refresh when necessary. This keeps offline rendering and deletion predictable.

### 6.3 Mapping rules

- Map Google API response fields into stable internal TypeScript types.
- Validate unknown network JSON at the API boundary with the project's existing schema validation library (reuse existing Zod setup if present).
- Use safe optional fields: API fields may be omitted depending on `part`, account privacy, or endpoint response.
- Preserve YouTube IDs exactly; never derive IDs from title or thumbnail URL.
- Use the proper playlist ID and video ID separately.
- Preserve `nextPageToken` for pagination; do not assume a list is complete after the first page.
- Do not sort by local assumptions when YouTube returns a meaningful order (for example subscription relevance/unread ordering); allow explicit sort controls if needed.
- Escape/sanitize display text in React normally; do not inject HTML from API responses.
- Treat remote thumbnail URLs as untrusted input and render only supported HTTPS image URLs.
- Do not put raw access tokens into request logs or error messages.

### 6.4 API client requirements

Implement a narrow client with only GET methods needed by the app:

- `getMyChannel()` → `channels.list?part=snippet,contentDetails,statistics&mine=true`
- `listMySubscriptions({ pageToken, maxResults })` → `subscriptions.list?part=snippet,contentDetails&mine=true`
- `listMyPlaylists({ pageToken, maxResults })` → `playlists.list?part=snippet,contentDetails,status&mine=true`
- `listPlaylistItems({ playlistId, pageToken, maxResults })` → `playlistItems.list?part=snippet,contentDetails&playlistId=...`
- `getVideos({ ids })` → `videos.list?part=snippet,contentDetails,statistics&id=...` when needed and permitted

Implementation details:

- Use `https://youtube.googleapis.com/youtube/v3/...` or another official documented base URL.
- Send `Authorization: Bearer <access-token>` for authorized requests.
- Use the API key as required by the documented request configuration; do not put the access token in query strings.
- Only use `GET` for this feature. Add an allowlist/typed method surface so future code cannot accidentally call mutating endpoints through this repository.
- Handle pagination, `maxResults` limits and rate/quota errors.
- Avoid unbounded concurrent requests; use a small concurrency limit.
- Deduplicate identical in-flight requests.
- Abort stale requests when the user changes account or leaves the relevant screen.
- Do not call `search.list` repeatedly to approximate the personalized home feed.

---

## 7. UI / Navigation Scope

### 7.1 Settings → Google Account

Create a settings card/section that displays:

- Google avatar (if returned).
- Display name.
- Email address (if returned).
- Google identity connection state.
- YouTube read permission state.
- Last successful refresh time.
- **Sign in with Google** / **Connect YouTube read-only** / **Reconnect** / **Disconnect** actions as appropriate.
- **Clear cached Google data** action.
- Privacy notice stating that account data is stored only on this device.

Do not show a false `Connected` indicator just because a cached email exists. Show distinct labels for identity and YouTube permission.

### 7.2 YouTube Library

If Google YouTube permission is granted, optionally expose a separate section/tab for mapped account data:

- My Channel.
- Subscriptions.
- My Playlists.
- Playlist Details.

Do not overwrite the app's existing local library or local playlists. Clearly distinguish **Google Library** from **TM-Youtube Local Library**.

### 7.3 Unsupported data states

For Watch History and Watch Later:

- Do not display fake results.
- Do not show empty as though the user has no history.
- Show a clear message: “YouTube does not expose this private data through the standard YouTube Data API.”
- Optionally show a future import explanation only if the app later implements local archive import.

For personalized recommendations:

- Do not title a generic public search result as “Your YouTube Recommendations”.
- A separate **Discover** page may show public/trending/search-based discovery where supported, but label its source accurately.
- Any local recommendation based on TM-Youtube playback behavior must say it is generated from activity inside TM-Youtube, not fetched from Google's YouTube recommendation system.

---

## 8. Local Playback History vs Google Account Data

TM-Youtube may already maintain local playback/download state. Keep it conceptually separate from Google-derived account data.

| Dataset | Source | Storage | Can be synced to Google? |
|---|---|---|---|
| TM-Youtube playback history | Events generated inside this app | Existing local IndexedDB | No, out of scope |
| Resume position | Current app player | Existing local store | No, out of scope |
| Google subscriptions | YouTube Data API | Google integration IndexedDB stores | Read-only local cache |
| Google playlists | YouTube Data API | Google integration IndexedDB stores | Read-only local cache |
| Private YouTube watch history | Not available through normal Data API | Do not fabricate | Not applicable |

If local playback history already exists, retain it. Do not automatically merge it into a Google account or represent it as Google watch history.

---

## 9. Privacy, Security and Compliance

1. Request minimum scopes. Initial YouTube access must be limited to `youtube.readonly`.
2. Show a concise explanation before asking for YouTube permission.
3. Let the user disconnect and delete local cached data at any time.
4. Do not send data to TM-Youtube servers because no such backend is part of this feature.
5. Do not include Google-derived personal data in third-party analytics, telemetry, crash reports or logging.
6. Do not log access tokens, ID tokens, authorization codes, email addresses or raw private account data.
7. Do not persist OAuth tokens in any browser storage.
8. Do not scrape YouTube pages, reuse browser cookies or bypass Google consent.
9. Do not request write scopes or implement write actions.
10. Follow Google's current API Services User Data Policy, OAuth policies, YouTube API policies, attribution and branding requirements.
11. Review Google's current developer verification and consent-screen requirements before release. Do not claim approval/verification is complete unless it has actually been completed in Google Cloud Console.
12. Explain that browser local data can be removed by the user or browser storage eviction and is not a cloud backup.

### 9.1 Data export

A small **Export local Google data** action may be provided later or as part of this feature if it is straightforward:

- Export only the selected account's normalized local records as JSON.
- Generate the file locally in the browser.
- Do not upload it anywhere.
- Include a schema version and export timestamp.
- Clearly label the export as a local cache snapshot, not a complete Google account export.

### 9.2 Data deletion boundaries

The clear-cache action must delete only Google integration records. Add tests proving that it does not delete:

- downloaded media in OPFS;
- local music/playlists;
- local playback history;
- WASM runtime assets in CacheStorage;
- unrelated app settings.

---

## 10. Configuration and Google Cloud Setup

Document the required setup in the repository README or an appropriate developer setup guide.

1. Create/select a Google Cloud project.
2. Enable **YouTube Data API v3**.
3. Configure the OAuth consent screen and application identity.
4. Create an OAuth client of type **Web application**.
5. Add local development and production URLs to **Authorized JavaScript origins**.
6. Configure the API key and restrict it to YouTube Data API v3 and the intended web origins/referrers where applicable.
7. Add the OAuth client ID and API key to local environment variables.
8. Verify the app's consent text, privacy policy URL and required Google branding/verification steps before production use.

Suggested environment variable names (adapt to the repository's existing naming conventions):

```env
NEXT_PUBLIC_GOOGLE_CLIENT_ID=
NEXT_PUBLIC_YOUTUBE_API_KEY=
```

Rules:

- These are public browser configuration values only.
- Never add `GOOGLE_CLIENT_SECRET` to the frontend project.
- Add empty placeholders and explanations to `.env.example`.
- Make missing config produce a clear disabled/configuration-needed UI, not a crash.
- Do not hardcode production client IDs or API keys into source code.
- Confirm authorized origin handling for localhost, preview deployments and production domains.

---

## 11. Error Handling and Offline Behavior

Provide friendly, actionable states for at least:

| Error / condition | Expected UI behavior |
|---|---|
| Missing Google Client ID | Disable Google connection and show setup guidance in developer mode |
| Missing YouTube API key | Explain that YouTube Data API configuration is incomplete |
| User closes sign-in popup | Return to disconnected state without an alarming error |
| User denies YouTube scope | Preserve basic local app use; show permission-denied state |
| Token expired | Clear in-memory token; request user-authorized reconnection |
| 401 unauthorized | Invalidate token and prompt reconnect |
| 403 insufficient permission | Explain the missing read permission; never silently request broader scopes |
| 403 quota exceeded | Keep local cache; display quota message and avoid retry storm |
| 404 playlist/video not available | Mark the individual item unavailable; do not erase unrelated cache |
| 429 / transient server error | Backoff with bounded retry; keep cache visible |
| Offline | Display local cached data and last refresh time |
| Empty list | Distinguish a genuine successful empty response from unavailable/private/not-authorized data |
| Account switched | Abort old-account requests and isolate data by `sub` |

Use exponential backoff with jitter only for retryable errors. Do not automatically retry permission, invalid request, quota or consent errors.

---

## 12. Performance and Quota Strategy

- Fetch the authenticated channel once after permission is granted.
- Fetch subscription/playlist lists lazily, not on every route render.
- Fetch playlist items only when the selected playlist is opened.
- Use pagination and preserve page tokens in cache metadata.
- Batch video detail lookups by IDs when the endpoint permits it.
- Deduplicate request IDs and in-flight requests.
- Set a conservative concurrency limit.
- Reuse local cache according to TTL.
- Provide user-initiated refresh rather than background polling.
- Avoid frequent timer-driven refreshes and never refresh continuously while audio/video is playing.
- Surface quota exhaustion without deleting good cached data.

The current YouTube Data API quota model can change. Check the live Google Cloud Console quota and official API quota documentation rather than hardcoding a permanent daily limit.

---

## 13. Integration with Existing TM-Youtube Architecture

Before coding, inspect the current branch and repository. Do not assume paths or dependency versions from this specification are still accurate.

### 13.1 Required audit

Inspect at least:

- Next.js App Router structure and route conventions.
- Existing auth/account/settings components, if any.
- Current state management pattern (React context, Zustand, hooks, etc.).
- Existing Dexie/IndexedDB schema and migrations.
- Existing local music/playlists/history storage.
- Current `PlayerCoordinator`, audio/video player and playback event pipeline.
- Existing API/client utilities, environment variable conventions and error boundaries.
- Current PWA/service worker behavior.
- Existing UI primitives and design system.

### 13.2 Preserve existing behavior

- Do not regress video playback, audio-only playback, autoplay handling, unified player controls or downloads.
- Do not route YouTube API data through the media playback engine unless the current architecture explicitly needs a video metadata adapter.
- Do not change the existing Listen mode behavior just to add Google account data.
- Do not move local app data to a remote server.
- Do not replace the existing IndexedDB/Dexie layer with localStorage.
- Do not change the WASM runtime cache design or media OPFS semantics.
- Do not modify the service worker caching policy unless required for a clearly justified integration; Google account API responses should not be added to the offline asset cache.

### 13.3 Avoid unnecessary dependencies

- Prefer the official Google Identity Services browser library loaded using the supported approach.
- Check whether the repo already has a suitable loader, schema validator, query cache, or state manager.
- Do not install a large auth framework or add a server session stack for this browser-only feature.
- Do not add a MongoDB/Mongoose package, backend auth endpoint, API route, or server database model.
- Add a package only when the current implementation cannot reasonably meet a requirement, and document why.

---

## 14. Implementation Phases

### Phase 0 — Repository and API capability audit

- Inspect current repository structure and branch.
- Confirm current Dexie database version and migration patterns.
- Identify any existing Google integrations or OAuth code.
- Verify official Google API methods/scopes used by the design.
- Record the exact set of supported data fields and unsupported data categories.
- Produce a concise implementation plan before editing.

**Exit criteria:** No implementation begins until the agent has identified where the feature fits and confirmed no duplicate storage/auth subsystem is needed.

### Phase 1 — Google identity connection

- Add GIS script loading with one controlled loader.
- Implement Google Sign-In.
- Model identity state separately from YouTube authorization.
- Add Settings account card and configuration validation.
- Keep identity snapshot local; do not persist tokens.

**Exit criteria:** User can optionally sign in, see basic profile info, disconnect, and continue using the app without Google.

### Phase 2 — YouTube read-only consent and API client

- Add explicit Connect YouTube action.
- Request only `youtube.readonly`.
- Implement in-memory token lifecycle.
- Implement read-only GET methods for own channel, subscriptions, playlists and playlist items.
- Implement typed API errors, pagination and cancellation.

**Exit criteria:** The app can fetch only approved read-only datasets and no write endpoint is exposed by the feature repository.

### Phase 3 — IndexedDB mapping and cache

- Extend the existing Dexie schema with account-scoped stores/indexes where needed.
- Add normalizers and schema validation.
- Add transactional upsert and pagination handling.
- Add TTL and cache metadata.
- Add account isolation and account-switch cancellation.

**Exit criteria:** Data remains available after reload/offline without persisting access tokens; one account's records never appear under another account.

### Phase 4 — UI and deletion controls

- Add My Channel, Subscriptions, My Playlists and Playlist Detail views where appropriate.
- Distinguish Google Library from TM-Youtube Local Library.
- Add last-refreshed/offline labels.
- Add disconnect, revoke and clear-cache actions.
- Add unsupported Watch History / Watch Later / Home Recommendations explanations.

**Exit criteria:** User can identify the source, freshness and local storage status of displayed data and can remove it.

### Phase 5 — Test, harden and document

- Add unit/integration tests for auth states, API mapping, pagination, storage, account isolation and deletion.
- Verify no tokens are written to persistent storage or logs.
- Verify no write methods/scopes are used.
- Test offline, expired token, denied permission, quota error and account switching.
- Document Google Cloud setup and `.env.example`.
- Run lint, typecheck, tests and production build.

**Exit criteria:** All acceptance criteria in Section 15 pass.

---

## 15. Acceptance Criteria

### Functional

- [ ] App remains fully usable without Google sign-in.
- [ ] Google sign-in is explicit and optional.
- [ ] YouTube read permission is requested separately from identity sign-in.
- [ ] Only `youtube.readonly` is requested for YouTube account reads.
- [ ] User can view the supported authenticated channel, subscriptions and playlists.
- [ ] Playlist items load lazily and support pagination.
- [ ] Data is mapped into internal types and cached locally.
- [ ] Cached data can render offline with a freshness label.
- [ ] User can refresh selected/all supported Google data.
- [ ] User can disconnect and clear cached Google data.
- [ ] Account-scoped data is isolated by Google `sub`.
- [ ] Unsupported history/recommendation features are accurately explained.

### Architecture

- [ ] No MongoDB or other remote database is introduced.
- [ ] No server-side user/account model is introduced.
- [ ] No Google OAuth client secret is shipped to the browser.
- [ ] No access, refresh or ID token is stored in persistent browser storage.
- [ ] No Google API data is sent to a TM-Youtube server.
- [ ] No YouTube write API method or write scope is added.
- [ ] Existing Dexie/IndexedDB architecture is reused.
- [ ] `localStorage` is limited to small preferences.
- [ ] Existing OPFS media/download data and WASM CacheStorage are untouched by Google cache deletion.

### Quality

- [ ] Types pass without unsafe `any` leaking across module boundaries.
- [ ] API responses are validated/normalized at the boundary.
- [ ] Errors have recoverable user-facing messages.
- [ ] Pagination, cancellation and request deduplication work.
- [ ] No continuous background polling is introduced.
- [ ] Existing playback, downloads, PWA and unified player tests remain green.
- [ ] Lint, typecheck, test suite and production build pass.

---

## 16. Mandatory Test Scenarios

1. Launch app without Google configuration: app remains usable; Google controls show a clear unavailable/configuration state.
2. Launch with Google configuration but without sign-in: no popup appears automatically.
3. Complete Google sign-in but deny YouTube scope: identity is shown, YouTube data remains unavailable, local app still works.
4. Grant YouTube read scope: app fetches only the authenticated channel and supported lists.
5. Verify browser storage: access token and ID token are absent from localStorage, IndexedDB, CacheStorage and OPFS.
6. Reload app: cached datasets render; no assumption is made that an old access token is still valid.
7. Expire/revoke token: API calls stop, token is cleared from memory, user is asked to reconnect.
8. Fetch subscriptions over multiple pages: no duplicate records; page state is correct.
9. Open playlist: items load lazily and are stored under the correct account and playlist.
10. Switch Google account: requests for the old account are aborted; data from the prior account is not shown as the new account's data.
11. Go offline: cached data remains visible with an offline/stale label.
12. Hit quota error: cache remains intact; no aggressive retry loop begins.
13. Clear Google cache: only Google integration stores for the selected account are removed.
14. Clear Google cache: OPFS media, local app playlists/history, WASM CacheStorage and unrelated settings remain intact.
15. Disconnect/revoke: local tokens are cleared and the UI accurately reflects remaining cached data.
16. Confirm no `POST`, `PUT`, `PATCH`, or `DELETE` request is sent to YouTube Data API by the new feature.
17. Confirm no call to `activities.list(home=true)` or Watch History / Watch Later pseudo-playlist is implemented.
18. Run existing player and download regression tests.

---

## 17. Explicit Non-Goals

Do not implement these in this task:

- TM-Youtube account registration/password system.
- MongoDB, Mongoose or any server database.
- Backend OAuth callback, token vault or custom server session.
- Cloud data sync or automatic cross-device synchronization.
- Google Drive backup.
- YouTube watch history API access (not available via standard YouTube Data API).
- Watch Later API access (not available via standard YouTube Data API).
- Exact personalized YouTube Home recommendations.
- YouTube page scraping or cookie/session extraction.
- Like, dislike, subscribe/unsubscribe, follow, comment, upload, create/edit/delete playlist or any other account mutation.
- Automatic Google Takeout/Data Portability export requests in the first release.
- AI recommendation model requiring a backend or external user-data service.

---

## 18. Final Instructions to the AI Coding Agent

Implement the feature as a **Google read-only data connector with local device caching**, not as a SaaS account platform.

Before making changes:

1. Inspect the current TM-Youtube repository and identify existing storage, settings, state and Google-related code.
2. Verify all currently supported Google API capabilities and scopes against official documentation.
3. Write down the exact list of fields/data that can be fetched and what is unsupported.
4. Reuse current Dexie/IndexedDB infrastructure and existing UI patterns.
5. Keep the change scoped; do not refactor unrelated player, downloader, WASM cache or PWA systems.

During implementation:

- Make every YouTube API call read-only.
- Keep tokens in memory only.
- Store normalized response data on the current device only.
- Clearly distinguish live API data, local cached snapshots and TM-Youtube-generated playback history.
- Give the user complete control to disconnect and clear cached records.
- Do not add any remote database or server persistence.

At completion, report:

- Files created/modified.
- Google scopes and API methods used.
- IndexedDB schema changes and migrations.
- Exact environment variables and Google Cloud setup needed.
- Supported vs unsupported datasets.
- Tests, lint, typecheck and build results.
- Any configuration or Google verification still required before production.

If a desired Google dataset is unavailable through the official API, do not simulate it. Explain the limitation and leave the feature explicitly unsupported rather than introducing scraping or unsafe workarounds.

---

## 19. Official Documentation References

The implementation agent must re-check these references at implementation time because Google APIs, verification requirements and quota rules can change.

- [Google Identity Services — Authorizing for Web](https://developers.google.com/identity/oauth2/web/guides/overview)
- [Google Identity Services — Sign in with Google for Web](https://developers.google.com/identity/gsi/web/guides/overview)
- [YouTube Data API — Overview and getting started](https://developers.google.com/youtube/data/getting-started)
- [YouTube Data API — `subscriptions.list`](https://developers.google.com/youtube/data/reference/rest/v3/subscriptions/list)
- [YouTube Data API — `playlists.list`](https://developers.google.com/youtube/data/reference/rest/v3/playlists/list)
- [YouTube Data API — `playlistItems.list`](https://developers.google.com/youtube/data/reference/rest/v3/playlistItems/list)
- [YouTube Data API — `channels.list`](https://developers.google.com/youtube/data/reference/rest/v3/channels/list)
- [YouTube Data API — `activities.list`](https://developers.google.com/youtube/data/reference/rest/v3/activities/list)
- [YouTube Data API — Revision history](https://developers.google.com/youtube/data/revision_history)
- [Google OAuth scopes](https://developers.google.com/identity/protocols/oauth2/scopes)
- [Data Portability API](https://developers.google.com/data-portability)
- [Data Portability API scopes](https://developers.google.com/data-portability/user-guide/scopes)
- [Data Portability API user data and developer policy](https://developers.google.com/data-portability/policy)


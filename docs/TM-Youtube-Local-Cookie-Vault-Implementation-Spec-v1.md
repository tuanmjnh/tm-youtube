# TM-Youtube — Local Cookie Vault Implementation Specification

**Version:** 1.0  
**Date:** 2026-12-11  
**Target repository:** `https://github.com/tuanmjnh/tm-youtube`  
**Implementation baseline:** branch `fix/youtube-listen-single-flight-cookie-safety`, commit `194f4397d614efee9083d337b906d60d504bbac3`  
**Base commit:** `main` at `5ef7afac00ba2c2f73fe020400633ec71ef6cc83`  
**Status:** Implementation specification for an AI coding agent

---

## 1. Purpose

Implement a **Local Cookie Vault** that lets a user import their own YouTube `cookies.txt` file once on a device, optionally retain it locally, and reuse it when the browser-side `@project516/yt-dlp-wasm` engine is initialized.

The feature is intended to remove the repeated file-selection step. It is not a Google sign-in integration, does not read Chrome/YouTube-app cookies, and does not make a YouTube session permanent. YouTube can revoke a session or challenge an IP at any time.

The design must retain TM-Youtube's local-first direction:

- No MongoDB, server database, account backend, cloud sync, or cookie upload API.
- Cookie data is stored only in the current browser origin's local storage layer (IndexedDB/Dexie), when the user explicitly enables persistence.
- No cookie content in `localStorage`, URL parameters, logs, analytics, telemetry, crash reports, or exported app backups.
- No cookie synchronization through Google account features.
- The YouTube Download policy remains unchanged. A Local Cookie Vault must not remove `YOUTUBE_OFFICIAL_PLAYER_ONLY` or enable YouTube downloads where current policy blocks them.
- If extraction is unsupported, challenged, or fails, show the existing official-player fallback. Do not claim that cookies guarantee extraction success.

## 2. Important security and network disclosure

### 2.1 “Local Vault” does not mean cookies never leave the device

`@project516/yt-dlp-wasm` runs yt-dlp in a browser worker. In browser mode, upstream HTTP requests pass through the configured CORS proxy because the browser cannot directly set all required headers or bypass CORS. The upstream project explicitly documents that cookies pass through this proxy and that the proxy operator can see them.

Therefore:

- The Vault stores the cookie jar locally at rest.
- When a user runs an extraction that uses cookies, the cookie material is used by the WASM engine and may transit the configured CORS proxy.
- The proxy operator must be trusted. A public/shared proxy must not be described as private.
- Prefer a CORS proxy operated by the user on a trusted home network or another server they control.
- Do not claim end-to-end secrecy from the proxy operator.
- Do not send cookies to the TM-Youtube Next.js application API unless the user explicitly configures and trusts that endpoint as the CORS proxy. The default server-side extractor must not read a local vault.

This is the critical product disclosure that must be visible before persistence is enabled and in the proxy settings.

### 2.2 Google OAuth is not a cookie source

Google OAuth / Firebase Google sign-in returns identity and API authorization tokens according to granted scopes. It does not expose the browser's YouTube session cookies and cannot read cookies stored by Chrome Android or the official YouTube app.

Do not attempt to:

- Extract cookies from Chrome, YouTube, Google apps, or another browser profile.
- Inject JavaScript into Google/YouTube pages to read their cookies.
- Use an embedded WebView login flow to capture Google session cookies.
- Request Google OAuth scopes under the false promise that they provide session cookies.
- Read Android app-private storage belonging to Chrome or YouTube.

A future native Android wrapper may offer a secure local file-import flow and use Android Keystore for its own local encryption, but it still must not read another app's private cookie store.

## 3. Repository context and required baseline

The AI agent must first inspect the exact current repository state. This specification was prepared against the following public PR branch:

- Branch: `fix/youtube-listen-single-flight-cookie-safety`
- Commit: `194f4397d614efee9083d337b906d60d504bbac3`
- PR: `https://github.com/tuanmjnh/tm-youtube/pull/1`
- Base: `main` commit `5ef7afac00ba2c2f73fe020400633ec71ef6cc83`

The branch already removes the shared-cookie exposure path:

- Deletes `app/api/ytdlp-cookies/route.ts`.
- Deletes `lib/ytdlpCookies.ts`.
- Removes server environment cookie loading from `modules/downloader/extractors/ytDlpExtractor.ts`.
- Removes browser fetching of `/api/ytdlp-cookies` from `modules/downloader/extractors/ytDlpClient.ts`.
- Removes `YOUTUBE_COOKIES` and `YOUTUBE_COOKIES_B64` guidance from `.env.example` and README.
- Adds generation guards to the YouTube Listen flow and tests for stale requests.

Do not restore these shared-cookie endpoints or environment variables while implementing the Vault.

### 3.1 Existing architecture to reuse

Inspect and reuse these areas rather than creating a parallel storage or extraction system:

- `modules/downloader/extractors/ytDlpClient.ts`
  - `getHandle()` currently creates and memoizes one browser WASM engine.
  - `resetClientEngine()` already closes the current engine and resets the memoized handle.
  - Add the Local Cookie Vault read/unlock integration here.
- `modules/youtube/services/youtubeLibraryService.ts`
  - `listenToYouTubeVideo()` calls `extractMediaInBrowser()`.
  - Keep the Listen flow and request-generation protections from the PR branch.
- `storage/db/mediaDb.ts`
  - Existing Dexie database name: `tm_youtube_media_db`.
  - Existing `appSettings` table and schema migrations are present.
  - Add a dedicated Vault table through a new Dexie schema version, or use a tightly namespaced record in a suitable dedicated store. Prefer a dedicated table so sensitive records are easy to inspect and delete.
- `app/settings/providers/page.tsx` or the most appropriate Settings area
  - Add a clearly separated “YouTube Authentication / Local Cookie Vault” section.
- Existing client engine status subscriptions
  - Reuse the status/event pattern; do not add unrelated polling.

The AI agent must confirm exact current file contents before editing; paths can change after this specification's baseline.

## 4. Feature scope

### In scope

1. Import a user-selected Netscape `cookies.txt` file.
2. Validate the format locally before saving.
3. Show a safe summary without revealing cookie values.
4. Offer “Use for this session only” and “Remember on this device”.
5. Persist an encrypted representation in IndexedDB when the user opts in.
6. Unlock/decrypt only when the extractor needs the cookie jar.
7. Pass the resulting string to `createYtDlp({ cookies })` in the browser WASM engine.
8. Recreate the WASM engine when a cookie jar is added, replaced, removed, or its lock state changes.
9. Provide replace, lock, clear, and delete actions.
10. Keep all cookie functionality separate from Google OAuth account sign-in.
11. Provide clear errors and a fallback when authentication fails or YouTube challenges the request.

### Out of scope

- Automatically scraping browser or YouTube-app cookies.
- Google OAuth as a means to obtain session cookies.
- Automatic cookie refresh/renewal or GitHub Actions cron jobs.
- Uploading cookies to Vercel environment variables.
- Server-side cookie storage or cookie retrieval APIs.
- Syncing the Vault across devices.
- Guaranteeing that a cookie remains valid or defeats bot checks.
- Changing the YouTube official-player-only download policy.
- Storing downloaded media or WASM runtime binaries in the Vault.

## 5. UX and user flows

### 5.1 Settings location

Add a section under Settings → Providers (or a dedicated Settings → Privacy & Security page if that better fits the current navigation):

**YouTube Authentication**

- Status: `Not configured`, `Session only`, `Saved on this device`, `Locked`, `Needs attention`, or `Engine unsupported`.
- Button: `Import cookies.txt`.
- Button: `Unlock` when a passphrase mode is enabled.
- Button: `Lock now`.
- Button: `Replace cookies`.
- Button: `Delete saved cookies`.
- Label: last imported date/time, cookie count, eligible-domain summary, and local storage mode.
- Never show raw cookie values, names paired with values, or a copy button.

Display a warning before the user enables persistence:

> This file contains private Google/YouTube session credentials. It is stored on this device only, but when you use the browser extractor the credentials are sent through the configured CORS proxy. Only use a proxy you operate or fully trust. Anyone with access to this browser profile or a successful same-origin script injection may be able to use the session. You can delete the saved credentials at any time.

### 5.2 Import flow

1. User opens Settings → YouTube Authentication.
2. User taps `Import cookies.txt`.
3. Use a native file input (`accept=".txt,text/plain"`) so Android's system file picker can select a downloaded file.
4. Read the file with `File.text()` in the client only.
5. Normalize line endings to `\n` in memory.
6. Parse and validate Netscape cookie format.
7. Show a non-secret summary: valid row count, YouTube/Google relevant domain count, expired metadata count, and warnings.
8. Ask the user to select a persistence mode:
   - `Use for this session only` — RAM only; cleared when the page/app session ends or user locks it.
   - `Remember on this device` — encrypt and store in IndexedDB. This is the convenience mode that prevents repeated file selection.
9. For encrypted persistence, explain the chosen local protection mode (Section 6) and ask for any required passphrase.
10. On successful save, close/reset the old engine and show `Saved on this device`.
11. Never auto-run extraction or transmit the cookie merely because import succeeded.

### 5.3 Use flow

1. User taps Listen on a video.
2. `ytDlpClient.getHandle()` checks current Vault state.
3. If a session cookie jar is available and unlocked, decrypt it into a short-lived in-memory string.
4. Initialize `createYtDlp({ cookies, corsProxy, corsProxyKey, ... })`.
5. If no Vault is configured, initialize without `cookies` as today.
6. Keep the cookie string only as long as required for the WASM initialization/runtime; do not copy it into Zustand, React state, logs, worker messages outside the package API, or storage beyond the encrypted Vault.
7. Use the engine for normal supported extraction flows.
8. If YouTube returns a bot challenge or authentication error, show a non-secret actionable error. Do not claim that the imported cookie is invalid solely because a proxy IP was challenged.

### 5.4 Replace and delete flow

- Replacing cookies must require confirmation and must not leave both old and new jars active.
- Deleting the saved Vault must clear the encrypted record and any session-only copy.
- Call `resetClientEngine()` after the user confirms replacement/deletion.
- Ensure an in-flight operation cannot reinitialize an engine with the old jar after deletion. Use a monotonic Vault revision/generation and check it before/after engine initialization and before accepting extraction results.
- Do not delete unrelated media, playlists, watch history, OPFS downloads, or WASM runtime caches.

## 6. Local encryption and storage design

### 6.1 Storage requirements

- Use IndexedDB via the existing Dexie database. Do not use localStorage for cookie contents.
- Do not store plaintext cookie text in IndexedDB.
- Store only a minimal encrypted record plus non-sensitive metadata.
- Never synchronize or back up the Vault through Google sign-in or browser cloud sync APIs controlled by the app.

Suggested record (adapt naming to existing schema conventions):

```ts
interface LocalCookieVaultRecord {
  id: 'youtube-session-v1';
  format: 'netscape';
  encryption: 'AES-GCM';
  ciphertext: ArrayBuffer;
  iv: Uint8Array;
  salt?: Uint8Array;
  kdf?: 'PBKDF2-SHA-256';
  iterations?: number;
  protectionMode: 'device-key' | 'passphrase';
  createdAt: number;
  updatedAt: number;
  importedRowCount: number;
  relevantDomainCount: number;
  vaultRevision: number;
}
```

Do not add cookie values, cookie names, raw lines, or full cookie domain/path inventory to the metadata record. If detailed parsing data is required for UI diagnostics, keep only aggregate counts.

### 6.2 Protection modes

Implement one reliable mode first and keep the interface extensible. Preferred options:

**Mode A — Device key (convenience)**

- Generate a random AES-GCM 256-bit key with Web Crypto.
- Mark it non-extractable.
- Persist the `CryptoKey` in IndexedDB using structured clone support, and verify this works on supported target browsers.
- Encrypt cookie text with a fresh random 96-bit IV for every write.
- Store only ciphertext + IV + non-extractable key object.
- This prevents casual inspection of raw cookie contents in IndexedDB, but it is not a strong defense against XSS or malicious same-origin JavaScript. Any script with access to the origin may be able to ask Web Crypto to decrypt the data while the app is running.
- User must explicitly opt into this convenience mode after the disclosure.

**Mode B — Passphrase unlock (stronger at-rest protection)**

- Derive an AES-GCM key using PBKDF2 with SHA-256 and a random salt. Choose a suitably high iteration count based on mobile performance tests; make it versioned and configurable for future migration.
- Never persist the passphrase or derived key.
- Ask for the passphrase when the user opens the Vault after a cold start or after locking.
- Keep the derived key and decrypted cookie string only in memory while unlocked.
- Apply exponential backoff or a local cooldown for repeated failed unlock attempts.
- Explain that a weak passphrase is vulnerable to offline guessing if an attacker copies the encrypted database.

Do not invent “biometric unlock” in a pure PWA. WebAuthn/passkeys are not a generic decryption API for arbitrary secrets. A future native Android implementation may wrap the key with Android Keystore/biometric-gated key material.

### 6.3 Memory lifecycle

- Keep the decrypted cookie string in a module-private variable owned by the Vault service, not React or Zustand state.
- Expose only safe status and metadata to UI.
- Clear references on lock, delete, replacement, user sign-out if product policy requires it, tab lifecycle end, and app teardown where feasible.
- JavaScript strings cannot be reliably zeroized. Do not promise secure memory erasure. Prefer short-lived references and close/recreate the WASM engine when locking or deleting.
- Ensure `resetClientEngine()` closes the worker and Pyodide instance, then drops references to the old handle.
- Do not persist the decrypted text in service-worker messages, CacheStorage, OPFS, localStorage, sessionStorage, URL, console, error telemetry, or crash context.

## 7. Netscape cookie file validation

Implement a standalone parser/validator with unit tests. Do not rely on substring checks such as `includes('.youtube.com')` alone.

### 7.1 Accepted format

- Accept first meaningful header line `# Netscape HTTP Cookie File` or `# HTTP Cookie File`.
- Support LF and CRLF line endings.
- Support standard seven-column tab-separated rows:
  `domain  includeSubdomains  path  secure  expiry  name  value`.
- Support `#HttpOnly_` domain prefixes as specified by Netscape cookie export conventions; do not treat these rows as comments.
- Ignore blank lines and ordinary comments.
- Reject binary/invalid UTF-8-like input, malformed rows, and files over a conservative configured size limit (for example 1 MiB; confirm against real exports).
- Require at least one syntactically valid cookie for an explicitly supported YouTube/Google authentication domain.
- Do not display cookie values or include them in thrown error messages.

### 7.2 Domain handling

Use a reviewed allowlist for YouTube-related domains required by the supported yt-dlp flow. Start with the minimum set and validate against real, user-provided cookie exports in a local test environment. Candidate suffixes include:

- `.youtube.com` / `youtube.com`
- `.google.com` / `google.com`
- `accounts.google.com` only if the extractor flow proves it is needed

Do not automatically retain unrelated domains from an exported browser cookie file. Prefer filtering to the reviewed allowlist before encryption. The parser must reject lookalike domains such as `youtube.com.attacker.example` and `notgoogle.com`.

Do not assume that every cookie must be unexpired based only on the file's expiry metadata. An expiry field is metadata; it is not authoritative proof that Google's server will accept the session. Show aggregate expired-row warnings, but do not rewrite expiry values or claim that changing them revives a session.

### 7.3 Sensitive cookie values

- Never include a cookie name/value pair in validation errors.
- Never include raw cookie rows in debug output.
- Never include the file text in telemetry.
- Never auto-copy content to clipboard.

## 8. Integration with `ytDlpClient`

### 8.1 Engine initialization

Update `modules/downloader/extractors/ytDlpClient.ts` on the PR branch:

- Import the Vault service through a small interface, e.g. `getCookieJarForEngine(): Promise<string | undefined>`.
- Keep existing lazy initialization and runtime asset URLs.
- Resolve Vault state before calling `createYtDlp`.
- Pass `cookies` only when the Vault returns an unlocked, validated cookie string.
- If the Vault is locked, choose a deliberate UX behavior:
  - either ask the user to unlock before initializing the extractor, or
  - initialize without cookies only when the user explicitly chooses “Continue without sign-in”.
- Do not silently fall back to no-cookie mode and then report that the imported cookie failed.
- Keep the cookie option optional so no-cookie operation remains unchanged.

Conceptual integration:

```ts
const cookies = await localCookieVault.getCookieJarForEngine();
const instance = await createYtDlp({
  corsProxy: proxyUrl(),
  corsProxyKey: CORS_PROXY_KEY,
  ...(cookies ? { cookies } : {}),
  pyodideIndexURL: PYODIDE_URL,
  ffmpegCoreURL: FFMPEG_CORE_URL,
  wheelURL: WHEEL_URL,
});
```

The actual method names/types must follow the installed `@project516/yt-dlp-wasm` package declaration and the current lockfile. Do not guess the API or add an unverified dependency.

### 8.2 Engine lifecycle and concurrency

- Add a Vault revision counter.
- Capture the revision before decrypting/initializing.
- Before publishing the engine as `ready`, compare the revision. If changed, close the just-created engine and reject/retry safely.
- Replacement, lock, delete, or import must call `resetClientEngine()` in a controlled serialized path.
- If an extraction is in flight, do not allow it to race with an engine reset and silently continue with stale credentials. Either wait for active requests to finish, abort them using the package's supported mechanism, or close/terminate in a documented way.
- Preserve the PR branch's Listen request sequence and Player Coordinator generation guards. Do not weaken or remove them.
- `resetClientEngine()` must handle both resolved and still-initializing `handlePromise`; avoid orphan workers and unhandled promise rejections.
- Add tests for concurrent `getHandle()` calls and Vault replacement during initialization.

### 8.3 Proxy trust boundary

- Do not use a shared proxy with an unknown operator.
- Display which proxy origin will receive cookie-authenticated requests (host only; never show credential headers).
- If the configured proxy is same-origin, explicitly disclose that the deployed origin/proxy operator can observe request headers/credentials. A Next.js API route is not magically private just because the Vault itself is local.
- Recommend a user-operated home proxy for YouTube extraction where the user trusts the network path. The `yt-dlp-wasm` upstream notes that datacenter proxy IPs may be challenged and that a home-hosted proxy may help; it does not guarantee success.
- A `NEXT_PUBLIC_*` proxy key is public and must never be treated as an authentication secret.
- Do not attach cookies to `googlevideo.com`, unrelated domains, image requests, YouTube IFrame player requests, YouTube Data API requests, or arbitrary URLs unless the underlying `yt-dlp-wasm` library itself requires and scopes those requests. Prefer delegating cookie handling to the audited library implementation rather than manually injecting Cookie headers.

## 9. Settings UI requirements

The page must be mobile-first and accessible.

### States

- `not-configured`
- `importing`
- `session-only`
- `saved-locked`
- `saved-unlocked`
- `engine-loading`
- `engine-ready`
- `needs-attention`
- `unsupported`

### Display

- Safe status and import timestamp.
- Persistence mode.
- Number of accepted cookie rows and eligible domains (aggregate only).
- Proxy host and trust notice.
- Last extractor result category (success / auth challenge / bot challenge / network error / unsupported), without logging secrets.

### Actions

- Import file.
- Unlock / Lock.
- Replace.
- Delete saved Vault.
- Clear session-only cookie.
- Optional “Test extractor” button that runs a user-initiated, minimal test against a URL the user supplies or a known public test item. Do not silently contact Google on Settings page mount.

### User messages

Differentiate:
- `COOKIE_FILE_INVALID`
- `COOKIE_FILE_NO_SUPPORTED_DOMAINS`
- `COOKIE_VAULT_LOCKED`
- `COOKIE_VAULT_DECRYPT_FAILED`
- `COOKIE_VAULT_STORAGE_UNAVAILABLE`
- `COOKIE_VAULT_QUOTA_EXCEEDED`
- `YOUTUBE_AUTH_REQUIRED`
- `YOUTUBE_BOT_CHALLENGE`
- `YOUTUBE_PROXY_UNTRUSTED_OR_UNAVAILABLE`
- `CLIENT_ENGINE_UNSUPPORTED`

Do not collapse all failures into “cookie expired”. Bot challenge may be caused by IP reputation even with a valid cookie.

## 10. Google account integration separation

The existing Google account / YouTube Data API integration is independent from the cookie Vault:

- OAuth identity and YouTube Data API scopes must remain separate from local extractor cookies.
- No OAuth token is converted into a cookie.
- Signing out of Google OAuth must not automatically delete the local Vault unless the user explicitly chooses a combined “clear all Google/YouTube credentials” action.
- The Vault must not be used to read private account history or private data through unofficial routes.
- Continue to use official YouTube Data API scopes for API data and the official YouTube IFrame Player for Watch.

## 11. Privacy, retention, and user controls

- Default mode should be session-only until the user explicitly selects persistent storage.
- Persistent mode must show an explicit warning and require affirmative consent.
- Provide a single-action delete and explain that deletion removes the local encrypted record and closes the in-memory engine.
- No automatic cookie refresh, token rotation, or periodic reauthentication.
- Do not ask the user for their Google password, 2FA code, recovery code, or security challenge answers.
- No cookie data in support bundles or diagnostics exports.
- Clear the Vault independently from media history, bookmarks, downloads, WASM runtime cache, and Google account cache.
- Add a note that browser profile access, device malware, successful XSS, or proxy operator access can expose/use the session.

## 12. Tests

### Parser tests

- Valid Netscape header and rows.
- LF and CRLF line endings.
- `#HttpOnly_` rows.
- Empty/comment-only file.
- Malformed row with missing tab columns.
- Invalid expiry field.
- Expired metadata warnings without rewriting.
- Valid YouTube/Google domain rows.
- Lookalike / unrelated domains filtered or rejected.
- Oversized and invalid input.
- Ensure test failure messages never contain cookie values.

### Vault storage tests

- Encrypt/decrypt round trip.
- AES-GCM uses a fresh IV on every save.
- Tampered ciphertext fails closed.
- Wrong passphrase fails without disclosing plaintext.
- Lock clears in-memory references and changes safe status.
- Delete removes encrypted row and key material.
- Device-key mode persistence works in supported browsers; unsupported structured cloning degrades to session-only with a clear message.
- No plaintext appears in IndexedDB record inspection.

### Extractor integration tests

- No Vault: `createYtDlp` receives no `cookies` option.
- Session-only Vault: receives the session cookie string.
- Persisted unlocked Vault: decrypts and passes the correct cookie string.
- Locked Vault: does not initialize silently without cookies.
- Replacing/deleting cookies closes old engine and the next engine uses the new state.
- Concurrent engine initialization does not produce duplicate workers.
- Stale extraction results cannot replace a newer Listen source.
- Bot challenge is reported distinctly from invalid file / decrypt failure.
- No cookie content is sent to app analytics or logs.

### Browser/device QA

- Android Chrome current stable.
- Android installed PWA (standalone).
- Desktop Chrome/Edge/Firefox supported by current JSPI gate.
- iOS Safari only where JSPI and package support are actually available; do not promise unsupported extraction.
- Test after app reload, PWA close/reopen, device restart, storage eviction, and browser profile reset.

## 13. Implementation phases

### Phase 0 — Branch and security baseline

- Checkout the PR branch specified in Section 3.
- Confirm the shared-cookie route and env loading are absent.
- Run existing tests and typecheck before making new changes.
- Preserve Listen single-flight/generation fixes.

### Phase 1 — Parser and type model

- Add Netscape parser/validator module.
- Add safe result types and error codes.
- Add unit tests.

### Phase 2 — IndexedDB Vault

- Add Dexie schema migration and a dedicated local Vault table.
- Implement AES-GCM encrypt/decrypt service.
- Implement the chosen protection modes and migration/versioning.
- Keep plaintext exclusively in memory.

### Phase 3 — Settings UX

- Build import, status, lock, replace, delete flows.
- Add proxy trust disclosure.
- Add mobile file-picker QA.

### Phase 4 — WASM engine integration

- Add cookies option to `createYtDlp` initialization.
- Add Vault revision and reset/concurrency handling.
- Preserve lazy loading; do not pre-initialize WASM merely because the user imports cookies.

### Phase 5 — Security and regression testing

- Run parser, encryption, lifecycle, and extractor tests.
- Inspect IndexedDB and localStorage to confirm no plaintext.
- Inspect network requests and logs to confirm no cookie is sent to unrelated endpoints.
- Verify no new cookie route or server env variable was added.

### Phase 6 — Documentation and acceptance

- Update Settings help text and README.
- Document the trusted-proxy requirement and platform limitations.
- Provide a manual test checklist for Android PWA.

## 14. Acceptance criteria

The implementation is accepted only when all are true:

1. A user can import a valid `cookies.txt` once and choose to remember it on the current device.
2. Reloading/reopening the PWA does not require re-importing the file when persistent mode is enabled; unlock may still be required according to the selected protection mode.
3. The Vault stores encrypted cookie data only; no plaintext cookie jar appears in localStorage, Dexie records, logs, or diagnostics.
4. The WASM engine receives the cookie option only when the Vault is available and unlocked.
5. Replacing, locking, or deleting the Vault cannot leave an old engine silently using stale credentials.
6. The user is told that a CORS proxy operator can see cookies used by the browser engine.
7. The UI never implies that Google Sign-In reads cookies from Chrome or YouTube app.
8. No server-side shared cookie env vars or `/api/ytdlp-cookies` endpoint are reintroduced.
9. No automatic cookie renewal or bot-check bypass guarantee is introduced.
10. YouTube Watch continues to use the official IFrame Player and current YouTube download policy remains unchanged.
11. Existing Listen single-flight tests and all new parser/Vault tests pass.
12. `pnpm typecheck`, `pnpm lint`, `pnpm test`, and production build pass.

## 15. Suggested coding-agent instruction

> Work in `tuanmjnh/tm-youtube` on branch `fix/youtube-listen-single-flight-cookie-safety` at commit `194f4397d614efee9083d337b906d60d504bbac3` (or fetch its latest head before editing). First inspect the PR diff and preserve its Listen single-flight and shared-cookie exposure-removal changes. Then implement this specification end-to-end. Do not restore `YOUTUBE_COOKIES`, `YOUTUBE_COOKIES_B64`, `/api/ytdlp-cookies`, or any shared-cookie server endpoint. Reuse the existing Dexie database and browser `yt-dlp-wasm` engine. Implement an encrypted, opt-in, device-local Cookie Vault with safe Settings UI and explicit CORS-proxy disclosure. Keep Google OAuth separate. Do not change YouTube download policy. Run the full test/typecheck/lint/build suite and report changed files, security review, and device QA limitations.

## 16. References

- Project516 yt-dlp-wasm README and API options: https://github.com/Project516/yt-dlp-wasm
  - `createYtDlp({ cookies })` accepts Netscape `cookies.txt` text.
  - In browser mode cookies pass through the configured CORS proxy; the proxy operator can see them.
  - The README notes YouTube may refuse datacenter proxy IPs and describes a home-hosted proxy option without guaranteeing success.
- yt-dlp FAQ — Passing cookies: https://github.com/yt-dlp/yt-dlp/wiki/FAQ#how-do-i-pass-cookies-to-yt-dlp
- MDN IndexedDB: https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API
- MDN Web Crypto API: https://developer.mozilla.org/en-US/docs/Web/API/Web_Crypto_API
- MDN SubtleCrypto AES-GCM: https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/encrypt
- Google OAuth 2.0 for web apps: https://developers.google.com/identity/protocols/oauth2

---

**Final product rule:** The Local Cookie Vault remembers a user-supplied session on this device. It does not sign the user into YouTube, extract cookies from other apps, renew sessions, or guarantee that YouTube will allow extraction from the configured network.

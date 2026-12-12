# Android Native Integration — Implementation Plan

Date: 2026-12-12
Branch: `fix/android-native-integration-gaps`
Base: `main` @ `9192b504291fc151f9b8bb33241d817ac69fd5ea`
Design: `docs/superpowers/specs/2026-12-12-android-native-integration-design.md`

Status legend: **done** = code + local check, **CI-only** = needs GitHub Actions evidence,
**device** = needs a physical Android phone.

## 0. Decisions carried into the code

| # | Decision | Where it lives |
|---|----------|----------------|
| D1 | Native Keystore vault is the only credential source inside the APK. | `LocalCookieVault`, `ytDlpClient.resolveEngineCookies` |
| D2 | Web/PWA vault stays browser-only and is hidden in the APK. | `cookie-vault-card.tsx` |
| D3 | Credentials are released only after an explicit unlock in Settings. | `RELEASE_LOCAL_CREDENTIAL_FOR_ENGINE` |
| D4 | Media3 owns native playback, queue, repeat and shuffle. | `PlaybackController`, `PlaybackPort` |
| D5 | Notification uses stock Media3 controls only. | `PlaybackService` (unchanged) |

## 1. Phase P1 — Reproducible APK build

### Changes
- `android/gradlew`, `android/gradlew.bat`, `android/gradle/wrapper/gradle-wrapper.jar`,
  `android/gradle/wrapper/gradle-wrapper.properties` (Gradle 8.11.1, SHA-256 pinned).
  AGP 8.9.1 requires Gradle >= 8.11.1.
- `.github/workflows/android-apk.yml`:
  - `packages: 'platform-tools platforms;android-36 build-tools;36.0.0'` — one line, because
    `android-actions/setup-android@v4` splits the input on literal spaces.
  - `gradle/actions/wrapper-validation@v4` step.
  - All build steps use `./gradlew` instead of a separately installed `gradle`.
  - `lintDebug testDebugUnitTest` then `assembleDebug`, then the APK artifact upload with
    `if-no-files-found: error`.

### Acceptance criteria
- The workflow reaches the artifact upload step and the artifact contains a non-empty
  `app-debug.apk`.
- No `sdkmanager` "package not found" error from a malformed package list.

### Status
- **done**: wrapper files committed, workflow fixed.
- **CI-only**: APK artifact. Not claimed as passing until an Actions run produces it.

## 2. Phase P2 — One credential source per runtime

### 2.1 Capabilities
`PlatformCapabilities.nativeCredentialUse: 'one-shot-js-memory' | 'none'`.
The APK reports `one-shot-js-memory`. It states the mechanism, not that a jar is loaded.

### 2.2 Bridge request
`RELEASE_LOCAL_CREDENTIAL_FOR_ENGINE` → `{ jar, revision }`.

Errors: `NOT_CONFIGURED`, `CREDENTIAL_LOCKED`, `NEEDS_REIMPORT`, `INVALID_PAYLOAD`,
`PERMISSION_DENIED`.

- Trusted main-frame origin only (`OriginPolicy`, unchanged).
- Never unlocks, never prompts biometrics.
- The jar is returned only to `ytDlpClient`, kept in the engine options object, and never
  written to Web storage, Zustand, React state, URLs, logs or analytics.

### 2.3 Size limit
- Requests: 256 KB (`MAX_BRIDGE_REQUEST_CHARS` / `WebMessageProtocol.MAX_MESSAGE_CHARS`).
- Inbound messages: 4 MiB (`MAX_BRIDGE_INBOUND_CHARS` / `MAX_INBOUND_CHARS`).
- Native parser input: 2 MB; released jar cap: 4 MiB minus envelope headroom.
- An oversized jar is rejected with `INVALID_PAYLOAD`. It is never truncated and reported
  as success. Chunking is not implemented because the 4 MiB cap already covers the 2 MB
  parser input.

### 2.4 Lifecycle
- `revision` is part of every vault status payload and increments on import, replace,
  unlock, lock, auto-lock and delete.
- `lock()` with remember-off now reports `needs-reimport` (was `locked`).
- `initialize()` reports `needs-reimport` when a session-only jar is gone.
- A revision change closes the WASM engine (`ytDlpClient`), so a new extraction never
  starts with an old credential revision.
- Locked vault → `COOKIE_VAULT_LOCKED`; extraction does not silently run without cookies.
- Auto-lock does not stop an active playback stream.

### 2.5 Biometrics
- New imports with biometric enabled encrypt under an authentication-bound Keystore key
  (`setUserAuthenticationRequired(true)`, 60 s validity, invalidated on enrollment change).
- Unlock decrypts inside `BiometricPrompt.CryptoObject`; the cipher is created before the
  prompt and used only after success.
- Devices that cannot create the key fall back to the device key plus prompt-then-decrypt.
  `biometricKeyBound` in the status payload reports which mode is active.
- Invalidated keys and failed decryption map to `needs-reimport`, never to an empty vault.

### 2.6 Status
- **done**: bridge, vault, resolver, UI gating, tests.
- **device**: biometric prompt behaviour, Keystore invalidation, SAF import.

## 3. Phase P3 — Media3 playback and queue

### 3.1 Ownership
While the native backend is active, Media3 owns status, active item, position, duration,
volume, queue, queue index, repeat and shuffle. Snapshots read the live `MediaController`
timeline, so an activity recreation reports the real queue and position.

### 3.2 Commands
- `SET_NATIVE_PLAYBACK_OPTIONS { repeatMode, shuffle }`.
- `SKIP_NATIVE_PLAYBACK { direction, generation }`.
- `SET_NATIVE_QUEUE` accepts `startItemId`; a rejected start item fails with
  `PERMISSION_DENIED`; the snapshot echoes the accepted queue.
- `PlaybackPort` gains `skipNext`, `skipPrevious`, `cycleRepeat`, `toggleShuffle`.
  `playerCoordinator` exposes the same four and the dock calls the coordinator only.
- Previous rule: position > 3 s restarts the track, otherwise it moves back.

### 3.3 Shuffle model
Media3 controls traversal. The store keeps timeline order and no longer permutes
`queueIds`. The queue panel shows the shuffle state and explains that Next follows the
shuffled order.

### 3.4 Native source policy
`NativePlaybackPolicy` is authoritative:
- Categories: `podcast`, `licensed-stream`, `publisher-provided`.
- HTTPS only, non-blank host, valid port.
- Rejects YouTube hosts, loopback, private, link-local and ULA addresses, single-label and
  `.local`/`.internal` names, and unsupported schemes.
- Artwork URLs use the same check; a rejected artwork becomes `null`.
- YouTube Watch stays in the official IFrame player (`YOUTUBE_OFFICIAL_PLAYER_ONLY`).

### 3.5 Status
- **done**: controller, bridge, ports, coordinator, UI, policy, tests.
- **device**: notification, lock screen, Bluetooth, headset, audio focus.

## 4. Security considerations

- Credentials released to the WebView are readable by any script on the trusted origin.
  CSP, third-party scripts and XSS exposure are the real boundary; JavaScript memory is
  not hardware-isolated and cannot be zeroized.
- The CORS proxy operator can see the cookies. YouTube bot checks remain outside our
  control and this design grants no permission to bypass them.
- The PWA vault and the native vault stay separate. The APK never reads the Web vault.
- `/api/ytdlp-cookies`, shared server cookie environment variables and cloud cookie
  storage are not restored.
- The WebView loads only explicitly trusted HTTPS origins (`OriginPolicy`).
- Errors carry codes and fixed copy only, never cookie data.

## 5. Validation

Web (local, this machine):

| Command | Result |
|---------|--------|
| `pnpm typecheck` | pass |
| `pnpm lint` | pass |
| `pnpm test` | pass, 208 tests |
| `pnpm build` | compile, page data and static generation pass; the standalone copy step fails with Windows `EPERM` on `node_modules` symlinks (environment limit, not a code error) |

Android (CI only, no JDK/Gradle/adb on this machine):

```
cd android && ./gradlew lintDebug testDebugUnitTest assembleDebug
```

New JVM tests: `NativePlaybackPolicyTest`, `MediaItemMapperPolicyTest`.

## 6. Device QA still required

1. Install the CI artifact; app loads with no bridge errors.
2. Import → extract; lock → extract reports `COOKIE_VAULT_LOCKED`; unlock → extract works;
   replace → new revision works; delete → cookie-less extraction; remember-off → re-import.
3. Biometric unlock with `CryptoObject`; cancel leaves the vault locked.
4. Background playback with screen off.
5. Notification and lock-screen Previous / Play-Pause / Next stay in sync.
6. Headset play/pause, unplug pause, Bluetooth route change, audio focus loss.
7. Repeat one/all and shuffle match the UI, the notification and a reload.
8. Seek, volume and mute round-trip.
9. WebView reload adopts a still-playing session with no double audio.
10. Process kill/restart behaviour.
11. Queue end with repeat off → ended; repeat all → wraps.

None of these are marked as passed. They need a physical Android phone.

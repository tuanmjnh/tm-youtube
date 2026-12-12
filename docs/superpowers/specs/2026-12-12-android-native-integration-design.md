# Android Native Companion Integration — Design

Date: 2026-12-12
Branch: `fix/android-native-integration-gaps`
Status: proposed (awaiting approval)

## 1. Context

The Android companion (WebView + Keystore vault + Media3 service) works in pieces but has three integration defects:

1. **The APK cannot be built by CI.** `android-actions/setup-android@v4` splits its `packages`
   input on single spaces; the workflow passes newline-separated package names, so `sdkmanager`
   receives one malformed argument. There is also no Gradle Wrapper, while CI and the README
   call `./gradlew`.
2. **The two cookie vaults are disconnected.** Only the PWA IndexedDB vault feeds the WASM
   extractor. The native Keystore vault never releases credentials, yet the bridge reports
   `nativeCredentialVault: true` and Settings implies it is active. A lifecycle bug also makes a
   session-only import report `locked` instead of "re-import required" after lock/restart.
3. **Native playback state is not authoritative.** Media3 always runs `REPEAT_MODE_OFF`, shuffle
   and repeat live only in the web store, native snapshots omit them, queue navigation bypasses
   Media3, and native validation trusts JS booleans plus a category string with no host policy.

## 2. Decisions

| # | Decision | Rationale |
|---|----------|-----------|
| D1 | Add a Gradle 8.11.1 Wrapper and fix the CI package list. | AGP 8.9.1 needs Gradle ≥ 8.11.1; `./gradlew` is the documented contract. |
| D2 | **Option B:** native Keystore vault is the credential source for extraction inside the APK. PWA vault stays the source on the web. One source per runtime. | User selected B. Avoids two parallel vaults in one runtime and keeps the Keystore hardening meaningful. |
| D3 | Native Media3 is authoritative for playback while the native backend is active; the web store mirrors it. | Prevents two players fighting over status, queue, position, repeat and shuffle. |
| D4 | Bridge protocol stays version `1`; new request types and response fields are additive. | Web assets and native code ship in the same APK, but a stale service-worker bundle must not brick the bridge. |
| D5 | No new abstraction layer. Extend existing seams: `getCookieJarForEngine` consumers, `PlaybackController`, `MediaItemMapper`, `audioPlaybackService`, `playerCoordinator`. | Ponytail: smallest complete change. |

## 3. P1 — Reproducible APK build

### Changes

- Commit `android/gradlew`, `android/gradlew.bat`, `android/gradle/wrapper/gradle-wrapper.jar`
  and `android/gradle/wrapper/gradle-wrapper.properties` pinned to Gradle 8.11.1
  (`distributionUrl=https\://services.gradle.org/distributions/gradle-8.11.1-bin.zip`).
- `.github/workflows/android-apk.yml`:
  - `packages: 'platform-tools platforms;android-36 build-tools;36.0.0'` (space-separated).
  - Run with `working-directory: android` and `./gradlew --no-daemon lintDebug testDebugUnitTest assembleDebug`.
  - Upload `android/app/build/outputs/apk/debug/app-debug.apk` with `if-no-files-found: error`.
  - Keep the existing JDK 17 setup and Gradle cache.
- `android/README.md`: replace install instructions with the wrapper commands.

### Evidence rules

No "Android build passes" claim until the Actions run produces a non-empty APK artifact.
Local machine has no JDK/Gradle/adb, so Android verification is CI-only. Web validation
(`pnpm typecheck|lint|test|build`) runs locally.

## 4. P2 — One credential source per runtime

### 4.1 Source matrix

| Runtime | Engine credential source | Native vault role | Web vault role |
|---------|--------------------------|-------------------|----------------|
| Browser / PWA | PWA IndexedDB vault (`getCookieJarForEngine`) | absent | active |
| Android APK | Native Keystore vault (`RELEASE_LOCAL_CREDENTIAL_FOR_ENGINE`) | active | hidden, not read |

Inside the APK the Web vault card renders a one-line notice pointing at the native card instead of
import controls. Existing Web-vault ciphertext is left untouched (not deleted, not read).

### 4.2 Capabilities

Add one field to `PlatformCapabilities` and the native caps payload:

```ts
nativeCredentialUse: 'one-shot-js-memory' | 'none';
```

Native APK reports `one-shot-js-memory`; browser reports `none`. This states the mechanism, not
that credentials are currently loaded. `nativeCredentialVault` continues to mean "a native vault
exists". Settings uses `nativeCredentialUse` to state that extraction uses the native vault, and
to hide the Web vault's import UI in the APK.

### 4.3 Bridge request

New request type (additive, protocol v1):

```
RELEASE_LOCAL_CREDENTIAL_FOR_ENGINE
payload:  {}
response: { jar: string, revision: number }
errors:   NOT_CONFIGURED      (no import yet)
          CREDENTIAL_LOCKED   (persisted jar exists, RAM zeroized)
          NEEDS_REIMPORT      (no recoverable copy)
          PERMISSION_DENIED
          INVALID_PAYLOAD     (serialized jar above the response limit)
```

Contract:

- Handled only for trusted main-frame origins (existing `OriginPolicy`).
- Returns the already-unlocked, filtered Netscape jar; it never unlocks on its own and never
  prompts biometrics. Unlock is an explicit user action in Settings (or the card), because a
  `BiometricPrompt` needs a foreground activity and exceeds the bridge's 6 s request timeout.
  A failed/cancelled unlock is shown as a credential error, never classified as a network error.
- `NOT_CONFIGURED` is not fatal for extraction: the APK runs the extractor cookie-less, exactly
  like the web path does today. `CREDENTIAL_LOCKED` and `NEEDS_REIMPORT` are surfaced with
  "unlock in Settings" / "import again" copy.
- The jar is not cached, logged, emitted in events/status, or written anywhere new.
- `revision` is part of the status payload and increments on every lifecycle transition that can
  change credential validity: import, replace, unlock, lock, auto-lock and delete.
- Size: one consistent safe maximum. Requests stay at 256 KB; inbound messages and the release
  response are capped at 4 MiB; the native parser's filtered jar is already capped at 2 MiB. A jar
  that would exceed the cap is rejected with `INVALID_PAYLOAD` — never truncated and reported as
  success. Chunking is not implemented because the 4 MiB cap already covers the native 2 MiB
  input.

### 4.4 JS engine credential resolution

`ytDlpClient.ts` is the only consumer of engine cookies. Replace the direct
`getCookieJarForEngine()` call with a resolver:

```
resolveEngineCookies():
  if caps.platform === 'android-native' && caps.nativeCredentialUse === 'one-shot-js-memory':
      try releaseLocalCredentialForEngine()
      catch NOT_CONFIGURED -> return undefined       // cookie-less, same as web
      catch CREDENTIAL_LOCKED | NEEDS_REIMPORT -> throw a credential error for the UI
      return jar (in-memory only)
  return getCookieJarForEngine()   // web path unchanged
```

`bindVaultToEngine()` also subscribes to `NATIVE_VAULT_STATUS_CHANGED` when native. It remembers
the `revision` used to build the current engine handle and resets the engine when the revision
differs. That covers import, replace, unlock, lock, auto-lock and delete; the last three invalidate
an in-flight extraction. The next extraction after auto-lock therefore fails with
`CREDENTIAL_LOCKED` until the user unlocks in Settings. Playback is unaffected by vault locking.

Memory limit: the jar string lives in the engine options object for the extractor's lifetime.
JavaScript strings cannot be zeroized; the handle is closed and references dropped on revision
change. The credential is confined to the extractor module and never reaches React, Zustand,
Web storage, URLs or logs. A trusted-origin script can read any plaintext released to JS, and the
CORS proxy operator may see credentials; this is stated in Settings and the README.

### 4.5 Vault lifecycle (fix)

States reported by `GET_LOCAL_CREDENTIAL_STATUS`:

| State | Meaning |
|-------|---------|
| `not-configured` | no import yet |
| `ready` | jar is unlocked in RAM |
| `locked` | persisted jar exists, RAM zeroized |
| `needs-reimport` | configured but no recoverable copy: remember-off after lock/restart, key invalidated, or file missing |

Fixes:

- `lock()` with `rememberOnDevice == false` marks `needsReimport` (was `locked`), bumps `revision`.
- `initialize()` marks `needsReimport` when `configured && !rememberOnDevice && unlockedBytes == null`.
- `import`/`replace` overwrites the file, bumps `revision`, and stays `ready`.
- `unlock()` bumps `revision` on success (new validity window); `lock()` and auto-lock bump it too.
- `DELETE` clears RAM, file, key and metadata → `not-configured`, bumps `revision`.
- Settings shows "Phiên này" / session-only when remember is off, and the existing re-import badge
  after lock/restart.
- Biometric keys become authentication-bound where the device supports it: the Keystore key is
  created with `setUserAuthenticationRequired(true)`, and unlock decrypts inside a
  `BiometricPrompt.CryptoObject`. On devices without auth-bound key support, the existing
  prompt-then-decrypt path remains and is labeled as weaker. Decryption failures and invalidated
  keys map to `needs-reimport`, never to a silent empty vault.

## 5. P3 — Single-player native state synchronization

### 5.1 Ownership

While the active audio backend is `android-native`:

- Native owns status, active item, position, duration, volume, muted, queue, queue index,
  repeat mode, shuffle, and error.
- JS mirrors snapshots into `usePlayerStore`. JS commands use generation numbers; stale
  generations are rejected by `PlaybackCommandRouter` (unchanged).
- Notification, lock-screen, headset and system events reach JS only as snapshots. JS must not
  echo a command in response to a snapshot.
- Starting Media3 pauses the HTML audio service first; starting HTML audio pauses Media3 first
  (already in `directAudioAdapter`). No other player is added.

### 5.2 Snapshot and commands

Snapshot adds:

```ts
repeatMode: 'off' | 'one' | 'all';
shuffle: boolean;
```

Snapshot source is the live `MediaController` timeline, not controller-local lists: `queueIds`
comes from `getMediaItemAt(i).mediaId`, `queueIndex` from the controller, volume from
`mc.volume`, and `muted` from `volume == 0f`. This survives activity recreation while the service
keeps playing. JS keeps the last non-zero volume so unmute can restore it.

New request `SET_NATIVE_PLAYBACK_OPTIONS` `{ repeatMode, shuffle }` maps to
`MediaController.repeatMode` / `shuffleModeEnabled`. `SET_NATIVE_QUEUE` and `PLAY_AUTHORIZED_MEDIA`
apply the store's saved repeat/shuffle before preparing, so saved preferences are not reset on
every start.

New request `SKIP_NATIVE_PLAYBACK` `{ direction: 'next' | 'previous', generation }` maps to
`seekToNextMediaItem` / `seekToPreviousMediaItem` when the timeline allows it.

Shuffle model: Media3 owns traversal; the store keeps **timeline order**. `syncNativeAudioStore`
stops permuting `queueIds` when the native backend is active. "Up next" therefore shows timeline
order while skips follow the shuffled order — a documented UI limitation, not a second shuffle.

Queue filtering: `SET_NATIVE_QUEUE` validates items natively and drops rejected ones. The payload
adds `startItemId`; native finds that id in the accepted list (falling back to index 0) and the
snapshot echoes the accepted `queueIds`/`queueIndex`, which JS adopts. If the start item itself is
rejected, the command fails with `PERMISSION_DENIED`.

Command routing: `PlaybackPort` gains `cycleRepeat()`, `toggleShuffle()`, `skipNext()` and
`skipPrevious()`. The native port forwards them to the bridge; the web port calls the existing
`audioPlaybackService` methods. `playerCoordinator` exposes the same four methods and the dock and
notification-facing UI call the coordinator — never `audioPlaybackService` directly. Previous
behavior is fixed: if the current position is more than 3 seconds, previous restarts the current
track; otherwise it moves to the previous item. Next always moves to the next item according to
Media3 traversal. Tests pin both branches.

`applyNativePlaybackSnapshot` patches `repeatMode/shuffle` from the snapshot only when adopting
native state; it does not echo a command back. The queue panel shows the shuffle state badge plus
the timeline-order list, with copy explaining that Next follows the shuffled order.

### 5.3 Connection and recovery

- `PlaybackController` adds a `MediaController.Listener`: on disconnect, drop the controller and
  future so the next command reconnects; emit the last known snapshot or `idle`.
- `ensureConnected()` clears a failed future on exception instead of caching it forever.
- Because snapshots read the controller timeline and volume directly, a recreated activity reports
  the real queue/position/volume while the service keeps playing. Mute is represented as
  `volume == 0f`; the last non-zero volume lives in the JS store.
- PlayerHost effect order: subscribe to `NATIVE_PLAYBACK_STATE` → initialize capabilities →
  fetch `GET_NATIVE_PLAYBACK_STATE` → apply. This adopts a still-playing session after WebView
  reload and ignores idle snapshots when no source is selected. If the adopted snapshot is
  playing, native repeat/shuffle overwrite the store; if it is idle, the store's saved values are
  pushed on the next play.
- `onTaskRemoved` keeps the existing behavior: stop the service only when not playing.
- `setHandleAudioBecomingNoisy(true)` and ExoPlayer's audio-focus handling already cover headset
  unplug and focus loss; state arrives through snapshots.
- Notification and headset controls are the stock MediaSession controls (prev/play/pause/next).
  "Identical" in QA means the same playback behavior and state sync, not repeat/shuffle controls
  inside the notification; adding those would require a custom notification provider and is out of
  scope.

### 5.4 Native source validation

New `NativePlaybackPolicy` in the playback package, used by `MediaItemMapper`:

- Category allowlist unchanged: `podcast`, `licensed-stream`, `publisher-provided`.
- Still requires `allowedNativePlayback && allowedBackgroundPlayback`.
- Requires HTTPS with a non-blank host and a supported port.
- Rejects YouTube hosts (`youtube.com`, `youtu.be`, `googlevideo.com`, `ytimg.com`) even if the
  category is mislabeled, so YouTube Watch stays in the official IFrame and
  `YOUTUBE_OFFICIAL_PLAYER_ONLY` is preserved.
- Rejects loopback, private/link-local/ULA addresses, single-label/intranet hosts, `.local` hosts
  and unsupported schemes.
- Artwork URLs go through the same host check; a disallowed artwork URL becomes `null`.
- JS booleans remain a UX gate only; the native checks are authoritative.

Redirects: Media3 does not follow cross-protocol redirects; a same-protocol redirect to a
different host is possible and is documented as an accepted limitation (no custom HTTP data
source is added). This design grants no permission to bypass YouTube bot checks or access
controls.

## 6. Tests

Web (Vitest):

- `tests/android-native-bridge.test.ts`: capabilities include `nativeCredentialUse:
  'one-shot-js-memory'`; new request envelopes; release response is not present in
  capabilities/snapshots/events; oversized response rejected; `NOT_CONFIGURED` /
  `CREDENTIAL_LOCKED` / `NEEDS_REIMPORT` map to distinct UI errors.
- `tests/cookie-vault-engine.test.ts`: native branch releases from native and never reads the PWA
  vault; web branch unchanged; not-configured extracts cookie-less; locked does not auto-unlock;
  a revision change from lock/auto-lock/import/replace/delete resets the engine; an unchanged
  revision does not.
- `tests/player-coordinator.test.ts` / `tests/player-domain.test.ts`: skip and repeat/shuffle route
  through the active PlaybackPort; Previous restarts when position > 3 s and moves back otherwise;
  snapshot mapping of repeat/shuffle; idle adoption pushes saved options and playing adoption does
  not; queue filtering remaps `startItemId` and adopts the native queue.

Android (JVM/Robolectric, `./gradlew testDebugUnitTest`):

- `MediaItemMapperPolicyTest`: category, HTTPS, YouTube-host, private-host, artwork rejection,
  rejected start item fails the queue.
- `LocalCookieVaultLifecycleTest`: ready → lock → needs-reimport (remember off); revision bumps on
  import/replace/unlock/lock/auto-lock/delete; delete clears; release returns the jar only when
  unlocked; no release when locked.
- `PlaybackCommandRouterTest`: existing generation rules still hold.
- `PlaybackSnapshotTest`: queue/volume come from the controller timeline, not stale local lists.

## 7. Real-device QA (manual, on the artifact APK)

Record pass/fail per item; never mark unrun items as passed:

1. Build artifact installs; app loads without bridge errors.
2. Import cookies → extract works; lock → extract asks to unlock; unlock (biometric if enabled) →
   extract works; replace → new revision works; delete → extract without cookies; remember-off →
   lock/restart reports re-import.
3. Background playback continues with screen off and app backgrounded.
4. Lock-screen and notification play/pause/next/previous update the web UI.
5. Headset play/pause and unplug pause.
6. Bluetooth route change and audio-focus loss (call/navigation) pause or duck correctly.
7. Repeat one/all and shuffle behave identically in the UI, notification and after reload.
8. Seek, volume and mute round-trip.
9. WebView reload adopts the still-playing native session; no double audio.
10. Process kill/restart: if the service survived, state is adopted; if both died, playback is
    idle (documented limitation).
11. Queue ends with repeat off → ended; with repeat all → wraps.

## 8. Risks and limitations

- **No local Android toolchain.** Build and unit-test evidence must come from GitHub Actions.
- **Device QA needs a real phone.** Emulator audio-route behavior is not sufficient for Bluetooth
  and headset checks.
- **JS string lifetime.** The released jar cannot be zeroized in JS; it lives as long as the WASM
  engine handle. Engine reset closes the handle.
- **Auto-lock aborts extraction.** After 15 idle minutes the vault locks, the revision changes and
  the engine closes; an extraction running at that moment fails and must be retried after unlock.
  Playback is not stopped.
- **Unlock is user-initiated.** Extraction never opens a biometric prompt in the background; a
  locked vault produces "unlock in Settings".
- **Biometric binding depends on the device.** Auth-bound Keystore keys are used where supported;
  older devices fall back to prompt-then-decrypt, which is weaker and labeled as such.
- **WebView trust boundary.** Credentials released to JS are readable by any script on the trusted
  origin. CSP, third-party scripts and XSS exposure are reviewed as part of this change; JS memory
  is not a hardware-isolated boundary.
- **Proxy visibility.** The CORS proxy operator may see credentials; YouTube bot checks remain
  outside our control.
- **Shuffle UI order.** The queue panel shows timeline order while Media3 traverses shuffled.
- **Notification controls.** Stock prev/play/pause/next only; no repeat/shuffle buttons.
- **Mute is volume 0 natively.** The last non-zero volume is remembered in the JS store.
- **Redirect host change.** Same-protocol redirects are not re-validated.
- **Native playback does not survive simultaneous app+service death.** Only the store's last track
  is restored.
- **Web vault hidden inside the APK.** Existing ciphertext stays on disk but is not read. It can be
  deleted from the browser UI later if desired.
- **Protocol v1 kept.** A stale web bundle may not use the new release path; it also will not show
  the new state fields. No mixed-version security regression, only reduced functionality.

## 9. File map

Native:

- `android/gradle/wrapper/*`, `android/gradlew`, `android/gradlew.bat` (new)
- `.github/workflows/android-apk.yml`
- `android/app/src/main/java/com/tmyoutube/companion/security/LocalCookieVault.kt`
- `android/app/src/main/java/com/tmyoutube/companion/web/WebNativeMessageBridge.kt`
- `android/app/src/main/java/com/tmyoutube/companion/playback/MediaItemMapper.kt`
- `android/app/src/main/java/com/tmyoutube/companion/playback/NativePlaybackPolicy.kt` (new)
- `android/app/src/main/java/com/tmyoutube/companion/playback/PlaybackController.kt`
- `android/app/src/main/java/com/tmyoutube/companion/playback/PlaybackService.kt` (only if needed)
- Android tests under `android/app/src/test/java/com/tmyoutube/companion/`

Web:

- `modules/platform/platformTypes.ts`
- `modules/platform/androidNativeBridge.ts`
- `modules/downloader/extractors/ytDlpClient.ts`
- `modules/player/ports/playbackPort.ts`
- `modules/player/controller/playerCoordinator.ts`
- `modules/music/playback/audioPlaybackService.ts`
- `modules/player/adapters/directAudioAdapter.ts`
- `components/player/player-host.tsx`
- `components/settings/native-companion-card.tsx`
- `components/shared/cookie-vault-card.tsx`
- `app/settings/providers/page.tsx` (only if the Web card needs page-level gating)
- `android/README.md`
- Web tests under `tests/`

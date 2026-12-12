# TM Youtube Android Native Companion (`com.tmyoutube.companion`)

Bundled Android app. The TM-Youtube frontend is built as a static export, packaged in the APK and served from `https://appassets.androidplatform.net` through AndroidX `WebViewAssetLoader`, so the app shell and local screens start without the web server. Authorized remote HTTPS/HLS audio goes to **AndroidX Media3** background playback, and user-imported cookie jars are protected by **AndroidKeyStore AES-256-GCM** with optional biometric/device unlock.

## Architecture & Strict Boundaries
- **Package ID**: `com.tmyoutube.companion` (`minSdk = 26`, `compileSdk = 36`, `targetSdk = 36`)
- **Web mode**: `TM_ANDROID_WEB_MODE` in `gradle.properties`. `bundled` (default) loads the frontend from APK assets and trusts only `https://appassets.androidplatform.net`. `remote` is for debug builds and loads `TM_YOUTUBE_ORIGIN` over HTTPS.
- **Bundled frontend**: `pnpm build:android:web` writes `android/app/src/main/assets/www` (git-ignored). Gradle fails with a clear message when that bundle is missing.
- **Online YouTube metadata (optional)**: the bundled shell has no Next.js server, so `/api/*` does not exist there. Set the non-secret `TM_API_BASE_URL` (for example `https://api.example.com`) when you run `pnpm build:android:web`; the bundle then sends YouTube/feed requests to that HTTPS origin. Leave it empty and those screens show curated or empty data with a notice. Never put a credential in it.
- **Single-Player Invariant**: Web bridge (`AndroidNativeBridgeClient` / `WebNativeMessageBridge`) pauses the Web `HTMLAudioElement` before routing authorized HTTPS/HLS audio to `Media3` (`PlaybackService`), and pauses `Media3` whenever switching to OPFS local audio or visual video/YouTube players.
- **OPFS & YouTube Scope**:
  - `podcast`, `licensed-stream`, and `publisher-provided` HTTPS/HLS audio tracks route through AndroidX Media3 for lock-screen, Bluetooth, and background audio playback.
  - Local `opfs-file` / `local-file` tracks stay on the Web Audio engine (`WebPlaybackPort`).
  - YouTube Watch playback stays strictly inside the official visible YouTube IFrame Player; YouTube streams and `rights === 'unknown'` tracks never route to Media3 background playback.
- **Zero Cloud Sync**: No external database, no cookie upload server, and no cloud backup of encrypted vault files (`noBackupFilesDir/tm_credential_vault.bin` is excluded in `backup_rules.xml` and `data_extraction_rules.xml`).

## GitHub Actions Automated APK / AAB Build

This repository includes `.github/workflows/android-apk.yml`, which automatically builds the Android project on pushes/PRs touching `android/**` and supports manual **Run workflow** triggers in the GitHub **Actions** tab:

1. Open **Actions → Build Android Companion APK → Run workflow** (optionally enter your Vercel HTTPS URL in `web_app_origin`, or save `TM_YOUTUBE_ORIGIN` under **Settings → Secrets and variables → Actions → Variables**).
2. Download the **`tm-youtube-companion-debug-apk`** artifact (`app-debug.apk`) directly from the workflow run summary.
3. Optional Google Play signed Release AAB/APK: add GitHub Secrets `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD` to automatically produce **`tm-youtube-companion-release`** (`app-release.aab` + `app-release.apk`).

## One Credential Source per Runtime
- **Inside the APK** the AndroidKeyStore vault is the only credential source. The Web/PWA cookie vault card is replaced by a notice, and its IndexedDB ciphertext is never read.
- **In a browser** the Web/PWA vault stays the only source. The two vaults never share data.
- A jar is released to the WebView extractor only after the user unlocks the vault in Settings (`RELEASE_LOCAL_CREDENTIAL_FOR_ENGINE`). Extraction never opens a biometric prompt.
- The released jar lives in extractor memory only. It is not written to Web storage, React/Zustand state, URLs, logs or analytics. JavaScript memory is not a hardware-isolated boundary, and a trusted-origin script can read anything released to it.
- Lock, replace, delete and auto-lock bump the vault revision and close the current WASM engine, so the next extraction cannot use an old credential. A locked vault reports `COOKIE_VAULT_LOCKED` instead of running without cookies.
- The CORS proxy operator can see the cookies. YouTube bot checks stay outside our control; this design does not bypass them.

## Local Machine Prerequisites (Windows)

A plain Windows machine has no JDK and no Android SDK. Install these three items before the first build.

1. **JDK 17** (the same major version CI uses):

```powershell
winget install EclipseAdoptium.Temurin.17.JDK
```

   Default install path: `C:\Program Files\Eclipse Adoptium\jdk-17.*-hotspot`.

   **Do not use Android Studio's own Java.** Android Studio 2026.2 bundles JBR 25 at `C:\Program Files\Android\Android Studio\jbr`. Android Gradle Plugin 8.9.1 rejects it and the build stops with `What went wrong: 25.0.4.1`.

   Point `JAVA_HOME` at JDK 17 (user variable is enough):

```powershell
setx JAVA_HOME "C:\Program Files\Eclipse Adoptium\jdk-17.0.21.10002-hotspot"
setx ANDROID_HOME "%LOCALAPPDATA%\Android\Sdk"
```

   Close and reopen the terminal, then check that `java -version` prints 17.

2. **Android SDK**, with Android Studio's SDK Manager, or with `sdkmanager`:

```powershell
winget install Google.AndroidStudio
```

   Android Studio alone does not put `sdkmanager` on `PATH`. If the shell answers `sdkmanager : The term 'sdkmanager' is not recognized`, install the SDK command line tools once:

```powershell
$sdk = "$env:LOCALAPPDATA\Android\Sdk"
New-Item -ItemType Directory -Force "$sdk\cmdline-tools" | Out-Null
Invoke-WebRequest "https://dl.google.com/android/repository/commandlinetools-win-13114758_latest.zip" -OutFile "$env:TEMP\clt.zip"
Expand-Archive "$env:TEMP\clt.zip" -DestinationPath "$env:TEMP" -Force
Move-Item "$env:TEMP\cmdline-tools" "$sdk\cmdline-tools\latest" -Force
$env:JAVA_HOME = "C:\Program Files\Eclipse Adoptium\jdk-17.0.21.10002-hotspot"
& "$sdk\cmdline-tools\latest\bin\sdkmanager.bat" --sdk_root=$sdk "platform-tools" "platforms;android-36" "build-tools;36.0.0"
```

   Add `%LOCALAPPDATA%\Android\Sdk\cmdline-tools\latest\bin` and `%LOCALAPPDATA%\Android\Sdk\platform-tools` to the user `PATH` so `sdkmanager` and `adb` work from any folder.

3. **Tell Gradle where the SDK is.** Create `android/local.properties` (git-ignored):

```properties
sdk.dir=C\:\\Users\\<your-user>\\AppData\\Local\\Android\\Sdk
```

   Escape the colon and each backslash exactly as shown, or Gradle reads the path wrong.

Versions the CI workflow pins, so a local build matches it: JDK 17, Gradle 8.11.1 (wrapper), Android Gradle Plugin 8.9.1, `compileSdk`/`targetSdk` 36, `build-tools` 36.0.0. Check the setup with `cd android && ./gradlew --version`: it must print `Launcher JVM: 17...`.

A full local build writes `android/app/build/outputs/apk/debug/app-debug.apk`, about 21 MB. Install it on a USB device with `adb install -r app/build/outputs/apk/debug/app-debug.apk`.

Do not run two Gradle builds at the same time on Windows. The second one fails with `The process cannot access the file because it is being used by another process` in `mergeDebugJavaResource`. Wait for the first build to finish, then run again.

## Build & Verification Commands (Android Studio / Local SDK Machine)

The repository commits the complete Gradle Wrapper (Gradle 8.11.1, SHA-256 pinned). Use `./gradlew`; a separately installed Gradle is not required.

In Git Bash on Windows, make sure the wrapper keeps its executable bit (`git ls-files -s android/gradlew` must show `100755`). If it shows `100644`, the script fails with `Permission denied` (exit code 126). Fix it with `git update-index --chmod=+x android/gradlew`.

Build the frontend bundle first, then the APK. One command does both:

```bash
pnpm build:android:apk
```

Or run the two steps yourself:

```bash
pnpm build:android:web      # static export -> android/app/src/main/assets/www
cd android
./gradlew lintDebug testDebugUnitTest assembleDebug
```

Debug builds that must talk to the live site instead of the bundle:

```bash
cd android
./gradlew -PTM_ANDROID_WEB_MODE=remote -PTM_YOUTUBE_ORIGIN="https://your-app.vercel.app" assembleDebug
```

Install debug APK on a physical USB/Wi-Fi ADB device:
```bash
adb install -r app/build/outputs/apk/debug/app-debug.apk
```

Build release AAB for Google Play Console Internal Testing (requires local release keystore signing config):
```bash
./gradlew bundleRelease
```

## Real-Device QA Checklist
- [ ] **Trusted Origin & Navigation**: Verify Web app loads over HTTPS, third-party links open in Chrome Custom Tabs, and `javascript:`/`http:`/`file:` URLs are blocked.
- [ ] **App Switch & Screen Lock**: Start a permitted podcast/HLS stream, switch to another app and lock screen -> verify audio continues smoothly with `MediaStyle` notification and lock-screen controls.
- [ ] **Bluetooth & Headset Controls**: Test play/pause/seek/next via Bluetooth headset and unplugging wired/Bluetooth headphones (audio pauses via `setHandleAudioBecomingNoisy(true)`).
- [ ] **Phone Call / Audio Focus**: Simulate incoming call or another media app -> playback pauses/ducks properly without overlapping audio.
- [ ] **Single-Player Handoff**: While Media3 audio plays, start an OPFS local track or YouTube video -> Media3 pauses immediately with no double playback.
- [ ] **WebView Reload Sync**: Reload or rotate screen while Media3 is playing -> Web player dock reflects current track, position, and play/pause state without restarting from 0s.
- [ ] **Notification Controls**: While a podcast/HLS stream plays, the notification and lock screen show only Previous, Play/Pause and Next; shuffle/repeat changes in the Web player appear in the native session and back.
- [ ] **Notification Denial**: Deny `POST_NOTIFICATIONS` on Android 13+ -> app stays functional and Media3 playback never crashes.
- [ ] **AndroidKeyStore Vault**: Import Netscape `cookies.txt` via SAF picker, test Lock -> Biometric/Screen Lock Unlock -> Rotate -> Process Restart -> Delete Vault; verify `adb backup` / Data Extraction excludes vault ciphertext.
- [ ] **Vault Lifecycle**: After a lock, delete or 15 minutes of idle, the next extraction answers `COOKIE_VAULT_LOCKED` or `NEEDS_REIMPORT` and never opens a biometric prompt; the WebView storage and logcat show no cookie text.

## Google Play Release Checklist
- Targets Android 16 (`targetSdk = 36`) with `FOREGROUND_SERVICE_MEDIA_PLAYBACK` declared only for active user-initiated `MediaSessionService` playback.
- New personal developer accounts must complete Google Play closed testing (minimum 12 testers opted-in continuously for 14 days) before production review.
- Complete Google Play Data Safety declarations accurately (local-only user audio/credential data, no third-party analytics/telemetry SDKs).

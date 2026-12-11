# TM-Youtube — Android APK Native Companion

**Implementation Prompt & Architecture Specification — v1.0**  
**Ngày:** 11/12/2026  
**Repository hiện tại:** `https://github.com/tuanmjnh/tm-youtube`  
**Web app:** Next.js / React / TypeScript / PWA  
**Android target:** Kotlin + Jetpack Compose + Android WebView + AndroidX Media3

---

## 0. Mục tiêu và quyết định kiến trúc

Tài liệu này là prompt triển khai tổng thể để Google AI Studio Build Mode (Android) hoặc AI coding agent tạo ứng dụng Android APK cho TM-Youtube, tái sử dụng giao diện và nghiệp vụ web hiện tại, đồng thời bổ sung các capability native mà PWA không kiểm soát đầy đủ.

### 0.1. Mục tiêu

1. Giữ nguyên ứng dụng Next.js hiện tại làm web application và nguồn giao diện chính.
2. Tạo Android application bằng Kotlin + Jetpack Compose.
3. Nhúng web app hiện tại bằng một WebView được cấu hình an toàn, không viết lại toàn bộ UI bằng Compose.
4. Thêm native Android playback service dùng AndroidX Media3 để hỗ trợ phát audio nền, notification, lock screen và điều khiển Bluetooth.
5. Thêm Local Credential/Cookie Vault riêng cho APK: nhập file do người dùng chủ động cung cấp một lần, mã hóa bằng Android Keystore, lưu trong vùng dữ liệu riêng của app và cho phép xóa.
6. Không tạo MongoDB, Firestore, backend tài khoản TM-Youtube hoặc cloud sync mới. Dữ liệu ứng dụng vẫn local-first.
7. Giữ nguyên PWA cho desktop và trình duyệt; bổ sung Android native path mà không làm hỏng PWA.
8. Kiểm soát chặt ranh giới giữa WebView và native code; không để nội dung web không tin cậy gọi native bridge.
9. Có quy trình build APK cài thử, kiểm thử thiết bị thật và chuẩn bị phát hành Google Play theo tài khoản Developer của chủ dự án.

### 0.2. Kiến trúc được chọn

**Chọn Native Android Companion / WebView Shell**, không chuyển toàn bộ Next.js thành Kotlin và không viết lại toàn bộ TM-Youtube.

```text
TM-Youtube Android APK
┌───────────────────────────────────────────────────────────┐
│ MainActivity — Kotlin + Jetpack Compose                    │
│  └── AndroidView(WebView)                                  │
│       ├── HTTPS TM-Youtube Next.js Web App                 │
│       │    ├── Existing pages / React UI                   │
│       │    ├── Existing PlayerCoordinator                  │
│       │    ├── Existing Dexie / IndexedDB data              │
│       │    └── PlatformPlaybackPort                         │
│       │             │                                       │
│       │             └── Secure WebMessage bridge            │
│       └──────────────────────┬─────────────────────────────│
│                              │                              │
│  Native Android Layer        │                              │
│  ├── NativePlaybackController│                              │
│  ├── Media3 PlaybackService  │                              │
│  │    ├── ExoPlayer          │                              │
│  │    ├── MediaSession       │                              │
│  │    ├── Media notification │                              │
│  │    └── Audio focus        │                              │
│  ├── Local Cookie Vault      │                              │
│  │    ├── SAF file importer  │                              │
│  │    ├── Netscape parser    │                              │
│  │    ├── AES-GCM ciphertext│                              │
│  │    └── Android Keystore   │                              │
│  └── Native Settings / lifecycle                           │
└───────────────────────────────────────────────────────────┘
```

**Không dùng hai audio engine đồng thời.** Trên PWA, tiếp tục dùng web `AudioPlaybackService`. Trên APK, audio được điều phối qua Native Media3. Chỉ một nguồn audio được quyền phát ở mọi thời điểm.

### 0.3. Những điều KHÔNG được làm

- Không xóa hoặc thay thế project Next.js hiện tại.
- Không chuyển toàn bộ mã React/Next thành Compose trong một lần.
- Không thêm MongoDB, Firestore, server API mới, tài khoản TM-Youtube mới hoặc cloud sync mới.
- Không lưu cookie/session/access token trong `localStorage`, plaintext file, log, analytics hoặc crash report.
- Không đọc cookie của Chrome, YouTube app hay ứng dụng khác; Android sandbox không cấp quyền này.
- Không lấy Google OAuth token rồi giả định đó là YouTube browser cookie.
- Không dùng WebView login để scrape/đọc cookie Google, không dùng hidden WebView, không tự tạo cookie giả, sửa expiry hoặc tự gia hạn session.
- Không đưa shared cookie jar vào env server rồi trả cookie cho mọi client.
- Không dùng public CORS proxy cho thông tin đăng nhập.
- Không khôi phục endpoint `/api/ytdlp-cookies`, biến `YOUTUBE_COOKIES`, `YOUTUBE_COOKIES_B64` hoặc shared client secret.
- Không thay đổi YouTube policy gate để lách hạn chế Download/Watch.
- Không tuyên bố background YouTube audio, tách audio/video hoặc download YouTube là được phép chỉ vì APK có thể làm về mặt kỹ thuật.
- Không khởi chạy background playback từ boot, timer nền hoặc thao tác không do người dùng chủ động yêu cầu.

---

## 1. Sự thật về Google AI Studio Android Builder

Trước khi bắt đầu, agent phải đọc tài liệu chính thức mới nhất:

- https://aistudio.google.com/docs/aistudio-android
- https://aistudio.google.com/docs/aistudio-build-mode
- https://developer.android.com/media/media3/session/background-playback
- https://developer.android.com/reference/androidx/media3/session/MediaSessionService
- https://developer.android.com/privacy-and-security/keystore
- https://support.google.com/googleplay/android-developer/answer/11926878

Các giới hạn/capability hiện được tài liệu AI Studio mô tả:

- AI Studio Build Mode có thể tạo Android native project bằng Kotlin và Jetpack Compose.
- Có browser-based Android emulator và cài lên điện thoại Android thật qua USB/ADB.
- Có thể kết nối Google Play Developer account để tạo app record và upload bản build lên **Internal testing**.
- AI Studio Android project hiện là client-side only; không có server runtime riêng.
- Kiến trúc hiện hỗ trợ single Activity / single module, Compose; không hỗ trợ NDK/C++.
- Android project export hiện là ZIP; tài liệu Android-specific hiện ghi GitHub export chưa được hỗ trợ. Sau khi tải ZIP, cần đưa project vào thư mục Android riêng trong repo bằng Git/Android Studio.
- AI Studio chỉ publish trực tiếp vào Internal testing; production release phải được quản lý trong Play Console.

**Hệ quả:** Không yêu cầu AI Studio “convert nguyên Next.js repo thành APK”. Hãy tạo Android host app riêng, dùng WebView để chạy web app đang được deploy. Giữ phần web và phần Android có ranh giới rõ ràng.

---

## 2. Quy trình Git và tích hợp repo

### 2.1. Base code bắt buộc

Trước khi sửa, fetch và kiểm tra repository:

```bash
git fetch origin
git status --short
git branch -a
```

Ưu tiên dùng branch sửa lỗi đã review:

```text
fix/youtube-listen-single-flight-cookie-safety
commit: 194f4397d614efee9083d337b906d60d504bbac3
PR: https://github.com/tuanmjnh/tm-youtube/pull/1
```

PR này là Draft, chưa merge trong lần kiểm tra ngày 11/12/2026. Agent phải kiểm tra remote branch HEAD và trạng thái CI hiện tại, không được mặc định SHA vẫn là HEAD.

Nếu branch còn tồn tại và đã chứa các sửa lỗi cần thiết:

```bash
git switch --track origin/fix/youtube-listen-single-flight-cookie-safety
```

Tạo branch triển khai Android:

```bash
git switch -c feat/android-native-companion
```

Nếu PR #1 đã được merge vào `main` trước thời điểm triển khai, dùng `main` mới nhất làm base và ghi rõ commit SHA.

### 2.2. Thư mục đích

Giữ Android project riêng trong repo:

```text
/android
  /app
  /gradle
  build.gradle.kts
  settings.gradle.kts
  gradle.properties
  README.md
```

Tên thư mục thực tế có thể theo cấu trúc ZIP do AI Studio sinh ra, nhưng không được đặt Gradle project đè lên root Next.js.

### 2.3. Quy tắc Git

- Không commit keystore phát hành, file `.jks`, mật khẩu, `local.properties`, `google-services.json` chứa thông tin nhạy cảm, cookie hoặc file export chứa credential.
- Không ghi token/cookie vào test fixture thật.
- Thêm `.gitignore` cho Gradle, Android Studio, signing files và local secrets.
- Giữ package manager / pnpm và cấu hình web hiện tại không đổi.
- Commit theo nhóm: Android shell; Native Media3; secure bridge; Cookie Vault; tests/docs.

---

## 3. Reuse Next.js UI qua Android WebView

### 3.1. WebView host

Tạo `MainActivity` dùng Jetpack Compose. Bên trong dùng `AndroidView` để host một `WebView` duy nhất, có lifecycle rõ ràng.

Yêu cầu:

- Load URL production của TM-Youtube qua HTTPS; domain lấy từ build config hoặc cấu hình app, không hardcode tuỳ tiện.
- Cho phép navigation nội bộ chỉ trong allowlist origin của TM-Youtube.
- Link ngoài mở bằng Custom Tabs / browser hệ thống; không nạp domain ngoài vào WebView có native bridge.
- Chặn cleartext HTTP, mixed content, file URL access và universal file access.
- Không bật WebView debugging trong release build.
- Bật JavaScript chỉ vì Next.js cần; giới hạn bridge theo exact trusted origin.
- Dùng `WebViewCompat.addWebMessageListener` với `allowedOriginRules` hoặc cơ chế AndroidX WebKit tương đương có kiểm tra origin. Tránh `addJavascriptInterface` rộng vì object có thể bị gọi từ frame không tin cậy.
- Không cho phép trang third-party hoặc iframe không tin cậy gọi native methods.
- Xử lý back navigation hợp lý; không recreate WebView khi Compose recomposition.
- Giữ WebView instance qua configuration change bằng một owner/lifecycle strategy rõ ràng.
- Theo dõi renderer crash, WebView process gone, offline/loading/error state và nút retry.
- Không yêu cầu user đăng nhập để sử dụng UI local-first, trừ những chức năng Google API đã tồn tại và user chủ động kết nối.

### 3.2. Offline và dữ liệu local

- Dexie/IndexedDB tiếp tục lưu metadata, bookmarks, playlists, playback history và preferences phía web.
- Không chuyển metadata sang Firestore/Room trong scope này.
- Android native dùng DataStore hoặc app-private files cho metadata nhỏ; không cần Room/SQLite nếu không có yêu cầu truy vấn phức tạp.
- Không tuyên bố toàn bộ Next.js app hoạt động offline nếu các API route/search cần server.
- Khi WebView mất mạng, hiện offline state và giữ các phần dữ liệu local có thể dùng.
- Local media đã tải bằng OPFS/IndexedDB không được tự động xóa do nâng cấp APK.
- Nếu cần native Media3 đọc media local trong tương lai, thiết kế một ContentProvider/file bridge riêng; không đưa Blob URL/Object URL của WebView trực tiếp vào Media3.

### 3.3. Web-to-native protocol

Tạo protocol có version, request ID, payload validation và response envelope.

Ví dụ envelope:

```json
{
  "protocolVersion": 1,
  "requestId": "uuid",
  "type": "PLAY_MEDIA",
  "payload": {}
}
```

Response:

```json
{
  "protocolVersion": 1,
  "requestId": "same-uuid",
  "ok": true,
  "payload": {}
}
```

Yêu cầu:

- Validate origin trước mọi message.
- Validate schema, enum, URL scheme, field length, duration, metadata size.
- Không nhận arbitrary JavaScript, reflection class, file path hoặc arbitrary Intent từ WebView.
- Không thực hiện native action theo message không có requestId hoặc không hợp lệ.
- Có timeout, lỗi `UNSUPPORTED`, `NOT_READY`, `INVALID_ORIGIN`, `INVALID_PAYLOAD`, `PERMISSION_DENIED`.
- Có event channel native-to-web cho playback state và capability change.

Các message đề xuất:

| Message | Mục đích |
|---|---|
| `GET_PLATFORM_CAPABILITIES` | Web biết đang ở PWA hay APK, khả năng native playback |
| `PLAY_AUTHORIZED_MEDIA` | Gửi một media item đã được phép phát sang Media3 |
| `SET_NATIVE_QUEUE` | Đồng bộ queue audio được phép phát |
| `PAUSE_NATIVE_PLAYBACK` | Pause |
| `RESUME_NATIVE_PLAYBACK` | Resume theo user/session request hợp lệ |
| `STOP_NATIVE_PLAYBACK` | Stop và giải phóng session |
| `SEEK_NATIVE_PLAYBACK` | Seek theo giây |
| `SET_NATIVE_VOLUME` | Thay đổi volume nếu hỗ trợ |
| `GET_NATIVE_PLAYBACK_STATE` | Snapshot state |
| `IMPORT_LOCAL_CREDENTIAL` | Yêu cầu mở native file picker; không truyền file bytes qua JS |
| `GET_LOCAL_CREDENTIAL_STATUS` | Chỉ trả metadata trạng thái vault, không trả secret |
| `DELETE_LOCAL_CREDENTIAL` | Xóa credential sau confirm |

Không expose một API `getAllCookies()` vô điều kiện cho mọi trang. Mọi lần sử dụng credential phải gắn với user action, provider scope và policy gate.

---

## 4. Native background audio bằng AndroidX Media3

### 4.1. Mục tiêu kỹ thuật

Native Android phải tiếp tục phát audio khi:

- Người dùng chuyển sang app khác.
- Người dùng khóa màn hình.
- Activity được đưa xuống background.
- Màn hình UI WebView bị recreate, miễn PlaybackService vẫn sống và được hệ điều hành cho phép.

Media3 `MediaSessionService` được dùng làm owner của `ExoPlayer` và `MediaSession`. Không dựa vào WebView HTMLAudioElement để giữ background playback trong APK.

### 4.2. Files / classes đề xuất

```text
android/app/src/main/java/<package>/
  MainActivity.kt
  web/
    TmYoutubeWebView.kt
    TmYoutubeWebViewClient.kt
    WebNativeMessageBridge.kt
    WebMessageProtocol.kt
  playback/
    PlaybackService.kt              // MediaSessionService
    PlaybackController.kt            // app-side MediaController
    PlaybackCommandRouter.kt
    PlaybackStateMapper.kt
    MediaItemMapper.kt
    PlaybackNotificationConfig.kt
  security/
    LocalCookieVault.kt
    AndroidKeystoreCrypto.kt
    NetscapeCookieParser.kt
    CookieImportManager.kt
  settings/
    NativeSettingsStore.kt
    SettingsScreen.kt
  data/
    CredentialMetadataStore.kt
```

Agent có thể điều chỉnh package/folder nhưng phải giữ separation of concerns.

### 4.3. Media3 configuration

- Sử dụng phiên bản ổn định hiện tại của `androidx.media3` artifacts; kiểm tra version compatibility, không tự chọn version snapshot.
- `PlaybackService : MediaSessionService` sở hữu duy nhất một `ExoPlayer` và một `MediaSession`.
- ExoPlayer xử lý HTTP progressive audio và HLS audio với Media3 HLS module.
- Dùng `MediaController` cho Activity / Web bridge kết nối với service.
- Thiết lập audio attributes và audio focus đúng chuẩn.
- Xử lý audio becoming noisy (rút tai nghe / Bluetooth disconnect) bằng cách pause phù hợp.
- Metadata gồm title, artist, album, artwork; artwork URL phải được validate và có fallback.
- Notification/lock-screen controls: Play/Pause, Previous, Next, Seek nếu nguồn hỗ trợ.
- Bluetooth/headset media buttons và Android media output switcher.
- Playback state cập nhật hai chiều về Web UI.
- Dùng Media3 lifecycle/notification behavior; không tự tạo nhiều foreground service hoặc notification chồng chéo.
- Khai báo foreground service type `mediaPlayback` và các permission hiện hành theo target SDK.
- Xin notification permission khi cần theo Android version; từ chối permission không được làm app crash.
- Không tự start service từ boot hoặc từ một timer chạy nền.
- Khi user bấm Play trong app đang visible, bắt đầu native playback/service theo đúng lifecycle; không chờ đến khi app đã ra background mới thử start service.
- Xử lý audio focus transient loss, ducking, call interruption, route change, network drop, retry/backoff và stream expiry.
- Khi track kết thúc, tự chuyển queue chỉ nếu đó là queue do user thiết lập và playback policy cho phép.
- Không restart ngoài ý muốn sau process death; restore queue/position ở trạng thái paused và chỉ tiếp tục sau thao tác user khi Android yêu cầu.

### 4.4. Single-player invariant

Đây là yêu cầu quan trọng nhất:

**Không bao giờ có đồng thời native ExoPlayer và web HTMLAudioElement phát cùng một nội dung/phiên.**

Trên Android APK:

1. `PlatformPlaybackPort` xác định capability native.
2. Khi native playback capability sẵn sàng, audio source phù hợp phải được route sang `PlaybackService`.
3. Trước khi gửi lệnh Play native, gửi handoff/pause đến web `AudioPlaybackService`, đợi confirmation hoặc timeout an toàn.
4. Native service nhận một session ID / generation để loại bỏ command cũ.
5. Khi chuyển sang YouTube official video player, native audio phải pause/stop trước khi iframe được play.
6. Khi chuyển về audio, chỉ native ExoPlayer được play trên APK.
7. Khi WebView reload, native service không bị dừng; WebView lấy playback snapshot khi bridge reconnect.
8. Khi service stop, gửi event để web update PlayerStore.
9. Không cho queue event cũ ghi đè nguồn mới.
10. `PLAY`, `PAUSE`, `STOP` là command idempotent; không dùng toggle mơ hồ trong notification/bridge.

Trên PWA desktop/mobile browser, giữ `AudioPlaybackService` singleton hiện tại và Media Session web path.

### 4.5. Ranh giới nguồn phát và YouTube

**Native Media3 background audio chỉ bật cho nội dung mà app có quyền phát theo điều khoản của nguồn, ví dụ:**

- File audio do người dùng sở hữu/import.
- Podcast/RSS enclosure có quyền phát.
- Direct audio stream của publisher/nhà cung cấp cho phép phát nền.
- Nội dung licensed hoặc publisher-provided có điều khoản cho phép.

Đối với YouTube:

- Giữ Watch bằng official YouTube IFrame Player trong foreground.
- Không dùng Media3 để phát audio được tách ra từ YouTube video như một cách thay thế player.
- Không cung cấp download/offline-copy YouTube content.
- Không phát YouTube video/player ở background hoặc ẩn player.
- Không sửa quảng cáo, player controls, attribution hoặc nội dung mà official embed hiển thị.
- Không dùng APK để vượt bot-check, region restriction, age gate hoặc quyền truy cập.
- Giữ policy gate rõ ràng; không báo “đã hỗ trợ” nếu nguồn thực tế bị policy block.

**Lý do:** YouTube Developer Policies có các giới hạn rõ ràng đối với tải nội dung, tách audio/video và background playback đối với API Client. Việc đóng gói thành APK không tạo thêm quyền sử dụng nội dung. Trước khi phát hành công khai, phải review YouTube Terms, YouTube API Services policies và Google Play policies. Nếu sản phẩm vẫn cần YouTube background audio/extraction, không được mặc định rằng Google Play sẽ chấp nhận; yêu cầu review pháp lý/chính sách độc lập trước khi bật tính năng.

---

## 5. Local Cookie / Credential Vault cho Android

### 5.1. Mục đích và giới hạn

Local Vault giúp người dùng nhập một file credential/cookie do chính họ cung cấp **một lần**, lưu đã mã hóa trong vùng private của APK và không phải chọn file mỗi lần mở ứng dụng.

Vault không:

- Đọc cookie của Chrome hoặc YouTube app.
- Đọc cookie của app khác.
- Lấy cookie bằng Google OAuth.
- Tự động gia hạn session hoặc giả lập cookie mới.
- Bảo đảm cookie không bị thu hồi, hết hạn hoặc upstream từ chối.
- Làm cho một luồng truy cập trái với điều khoản của dịch vụ trở thành hợp lệ.

Với credential của bất kỳ provider nào, chỉ tích hợp sử dụng khi provider cho phép cách xác thực và cách truy cập đó. Với YouTube, mặc định giữ official-player-only policy; không nối vault thành cơ chế bypass bot-check hoặc mở khóa extraction/download/background audio.

### 5.2. Import flow

- Dùng Android Storage Access Framework (`ACTION_OPEN_DOCUMENT`) để user tự chọn file.
- Không yêu cầu quyền đọc toàn bộ bộ nhớ.
- Đọc `ContentResolver.openInputStream(uri)`; không giữ raw URI nếu không cần.
- Hỗ trợ `.txt` / MIME `text/plain` và fallback MIME phù hợp.
- Giới hạn kích thước file, ví dụ 2 MB (có thể cấu hình) để tránh memory abuse.
- Hiển thị tên file, số dòng hợp lệ và domain summary; tuyệt đối không hiển thị giá trị cookie.
- Parser Netscape phải xử lý comment, blank line, tab-delimited fields, `#HttpOnly_` marker và expiry metadata đúng format.
- Parser chỉ kiểm tra format và domain scope; không tự thay đổi expiry hoặc giá trị cookie.
- Chỉ lưu các cookie domain nằm trong provider allowlist do người dùng chủ động chọn; không mở rộng sang domain ngoài scope.
- Reject file malformed, quá lớn hoặc có domain không nằm trong scope.
- Cho phép Replace, Delete, Lock và Re-import.

### 5.3. Encryption at rest

Dùng Android Keystore:

- Tạo AES-256 key trong `AndroidKeyStore` bằng `KeyGenParameterSpec`.
- Cipher: `AES/GCM/NoPadding`.
- IV được tạo mới ngẫu nhiên cho mỗi lần encrypt; lưu IV cùng ciphertext.
- Không tự tạo IV cố định, không reuse IV với cùng key.
- Key material không export khỏi Keystore.
- Ciphertext lưu trong `noBackupFilesDir` hoặc app-private internal storage; metadata nhỏ lưu DataStore.
- AAD gắn với app ID, vault schema version và provider scope.
- Không backup credential/ciphertext ra Google backup, Drive hoặc cloud.
- Xử lý key invalidation, reinstall, device lock state và migration lỗi bằng trạng thái cần import lại; không âm thầm reset.
- Crypto chạy off main thread.
- Có optional BiometricPrompt/device credential protection. Không bắt buộc biometric ở mọi playback event nếu gây gián đoạn bất hợp lý; chính sách unlock phải được user hiểu và cấu hình.

Lưu ý: Keystore bảo vệ key material và ciphertext at rest, nhưng khi app giải mã để sử dụng, secret vẫn tồn tại trong memory của process. Không được tuyên bố bảo vệ tuyệt đối trước root, malware, memory inspection hoặc process compromise.

### 5.4. Cookie/credential lifetime trong memory

- Decrypt chỉ khi có user-triggered flow cần credential.
- Ưu tiên native code giữ plaintext và chỉ cung cấp cho integration adapter được xác thực/được phép.
- Nếu WASM trong WebView bắt buộc phải nhận cookie text, phải ghi rõ security trade-off: cookie plaintext sẽ hiện diện trong renderer/worker memory và có thể bị đọc nếu web origin bị XSS/compromise.
- Chỉ truyền tạm thời, chỉ đến exact trusted origin, không log, không lưu trong IndexedDB/localStorage/CacheStorage, không gửi analytics.
- Không expose credential qua generic `window` global, Redux/Zustand store, URL, query string, toast, error text hoặc React DevTools state.
- Không serialize credential trong telemetry/crash reports.
- Best-effort clear mutable byte arrays sau khi dùng; không tuyên bố có thể zeroize Java/Kotlin String.
- Có timeout khóa vault khi app idle; không khóa khi service cần phát nội dung đã được phép nếu việc khóa sẽ làm hỏng playback.

### 5.5. Native/Web bridge cho Vault

- Web UI chỉ nhận metadata: `configured`, `locked`, `lastImportedAt`, `providerScope`, `validationStatus`.
- Import file phải được native file picker xử lý; không truyền file path vào WebView.
- Xóa credential phải có confirm và native code xóa ciphertext + metadata + key khi cần.
- Không có endpoint server trả cookie.
- Không tự gửi cookie lên Google OAuth, Firebase, Vercel hoặc proxy công cộng.
- Không bật tích hợp credential cho YouTube extraction mặc định. Mọi provider adapter phải khai báo policy/capability trước khi xin vault access.

### 5.6. UI đề xuất

Settings → Privacy & Security → Local Credential Vault:

- Vault status: Not configured / Locked / Ready / Needs re-import.
- Import credential file.
- Remember on this device: ON/OFF.
- Optional biometric/device authentication.
- Provider scope summary.
- Last imported date (không hiển thị cookie values).
- Replace credential.
- Lock now.
- Delete credential.
- Explanation that session may be revoked at any time and may require re-import.
- No Google login button described as “get cookies”.

---

## 6. Google Account và Google Play account — hai việc khác nhau

- Google Sign-In / Credential Manager dùng để xác thực danh tính ứng dụng khi thực sự cần chức năng Google API.
- OAuth access token không phải cookie của Chrome/YouTube và không được dùng để lấy cookie.
- Không bắt buộc user đăng nhập Google để sử dụng các tính năng local-first.
- Google Play Developer account là tài khoản chủ dự án dùng để quản lý listing, test và phát hành app; đây không phải đăng nhập Google trong TM-Youtube.
- Chủ dự án tự đăng nhập và cấp quyền trong Google AI Studio/Play Console. Không đưa mật khẩu, OTP, recovery code hoặc signing key vào prompt/chat.

---

## 7. Android app security và privacy

### 7.1. WebView security

- Chỉ HTTPS origin allowlist.
- Không cho phép arbitrary navigation trong bridge-enabled WebView.
- Dùng `WebViewCompat.addWebMessageListener` với origin rules nếu khả dụng.
- Không mở `file://` hoặc `content://` truy cập tuỳ tiện từ renderer.
- Không bật universal access from file URLs.
- Không bật mixed content.
- Không bật debugging trong release.
- CSP ở Next.js phải giảm XSS; audit third-party scripts, inline script và HTML injection.
- Không lưu cookie vault trong WebView CookieManager.
- Không expose Android APIs cho iframe không tin cậy.

### 7.2. App storage / backup

- Cookie vault trong `noBackupFilesDir` hoặc private files với backup exclusion.
- Không thêm credential vào Android Auto Backup.
- Người dùng có thể clear app data; giải thích việc đó xóa vault.
- Dữ liệu web Dexie vẫn ở origin WebView và tuân theo WebView storage lifecycle; cần có UI export/clear phù hợp.
- Không tạo cloud sync mặc định.

### 7.3. Logging

- Redact URL query tokens, cookies, Authorization headers và signed media URLs.
- Không log request/response body chứa authentication.
- Không lưu raw yt-dlp debug dump nếu có credential.
- Error message chỉ hiển thị mã lỗi an toàn và cách xử lý chung.

---

## 8. Google Play release readiness

Trước khi build release, agent phải kiểm tra live policy documentation và không hardcode thông tin cũ.

Các điểm cần dự trù theo tài liệu hiện tại:

- Từ 31/08/2026, new apps và app updates cần target Android 16 / API 36 trở lên để submit Google Play (ngoại lệ platform-specific không áp dụng cho phone app thông thường).
- Google AI Studio Android builder có thể publish trực tiếp lên Internal testing; production release phải thực hiện qua Play Console.
- AI Studio docs ghi one-time Play Developer registration fee là 25 USD; người sở hữu tài khoản tự thực hiện đăng ký/xác minh.
- Với personal developer account được tạo sau 13/11/2023, Google Play yêu cầu closed test tối thiểu 12 testers opt-in liên tục ít nhất 14 ngày trước khi xin production access.
- AI Studio internal testing hỗ trợ tối đa 100 testers theo tài liệu hiện tại; kiểm tra lại giới hạn trước khi phát hành.
- Tạo Privacy Policy, Data Safety declaration, content rating, app access instructions và store listing trung thực.
- Công khai rõ WebView domain, dữ liệu local, credential import/encryption, telemetry (nếu có), YouTube API usage và cách xóa dữ liệu.
- Không khai báo YouTube features như official YouTube offline/background playback nếu chúng không được cấp quyền.
- Không dùng icon, logo hoặc branding gây nhầm lẫn app là ứng dụng YouTube chính thức.

**Không publish production tự động.** AI phải dừng ở internal testing/pre-release và tạo report để chủ dự án tự review.

---

## 9. Web app integration requirements

### 9.1. Platform detection

Tạo abstraction chung trong web app, ví dụ:

```ts
export type RuntimePlatform = 'web' | 'android-native';

export interface PlatformCapabilities {
  platform: RuntimePlatform;
  nativePlayback: boolean;
  nativeCredentialVault: boolean;
  mediaSession: boolean;
  backgroundAudio: boolean;
  protocolVersion: number;
}
```

Không dựa vào User-Agent regex duy nhất; dùng feature detection và handshake protocol.

### 9.2. Playback port

Tạo `PlaybackPort` interface để UI không gọi trực tiếp `audioPlaybackService` hoặc native bridge:

```ts
export interface PlaybackPort {
  play(item: PlayableItem): Promise<void>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  stop(): Promise<void>;
  seek(seconds: number): Promise<void>;
  setQueue(items: PlayableItem[], startIndex: number): Promise<void>;
  getSnapshot(): Promise<PlaybackSnapshot>;
  subscribe(listener: (snapshot: PlaybackSnapshot) => void): () => void;
}
```

Implementations:

- `WebPlaybackPort`: dùng PlayerCoordinator + AudioPlaybackService hiện tại.
- `AndroidNativePlaybackPort`: gửi commands qua secure native bridge và nhận state event.

Chỉ khởi tạo một port theo runtime capabilities.

### 9.3. Preserve web player features

Không làm mất:

- Queue, shuffle, repeat.
- Seek bar và progress.
- Playback history/progress hiện có.
- Library và local playlists.
- Listen/Watch UI state (nhưng policy hiện hành phải được giữ).
- Error/retry state.
- Direct audio và HLS adapter ở web platform.

Trên APK, queue state phải đồng bộ một chiều có version/generation, không để React state và Media3 state tranh quyền sở hữu.

### 9.4. Source capability model

Mỗi source phải khai báo capability:

```ts
interface PlayableItem {
  id: string;
  title: string;
  artist?: string;
  artworkUrl?: string;
  uri: string;
  mimeType?: string;
  sourceCategory: 'local' | 'podcast' | 'licensed-stream' | 'publisher-provided' | 'youtube-official';
  allowedBackgroundPlayback: boolean;
  allowedNativePlayback: boolean;
}
```

- Default deny: source không khai báo quyền background/native playback thì không route vào Media3 background.
- Không suy luận permission chỉ từ việc source trả về URL có thể phát.
- `youtube-official` giữ official visible player, không gửi URL video/audio tách riêng sang Media3.

---

## 10. Build, test và QA

### 10.1. Build targets

- Debug APK để cài trực tiếp trên máy kiểm thử.
- Release configuration cho Google Play; signing credentials không nằm trong Git.
- AAB/Play bundle theo luồng Play Console nếu cần phát hành; xác nhận đúng output mà AI Studio cung cấp.
- Không coi emulator preview là kiểm thử đủ cho background playback.

### 10.2. Functional tests

**WebView:**

- Cold launch, warm launch, login/Google API flows đang có, internal navigation, external links.
- Rotate/device configuration change.
- Offline/error/retry.
- Web renderer crash/recovery.
- Deep link và share intent nếu đang được hỗ trợ.

**Media3 background:**

- User bấm Play khi app visible → chuyển app khác → audio tiếp tục (với source được phép).
- Tắt màn hình → audio tiếp tục.
- Lock-screen Play/Pause/Next/Previous/Seek.
- Bluetooth headset media buttons.
- Rút tai nghe → pause/noisy handling.
- Incoming call / audio focus transient loss.
- Mạng yếu, mất mạng tạm thời, stream hết hạn.
- Notification dismiss / stop.
- Process recreation và Activity recreation.
- Chuyển audio sang Watch: không có hai nguồn phát song song.
- Chuyển Watch sang audio: không tự phát trước khi thao tác/user flow hợp lệ.
- Repeat/shuffle/queue boundary.

**Cookie Vault:**

- File đúng Netscape format.
- File malformed, file rỗng, quá lớn, domain ngoài allowlist.
- Import lần đầu, replace, lock, unlock, delete.
- App restart vẫn còn ciphertext và đọc được nếu key còn hiệu lực.
- Xóa app data / reinstall làm vault mất theo đúng thiết kế.
- Không tìm thấy plaintext trong logs, preferences, backup hoặc exported diagnostics.
- Key invalidation / decrypt failure → yêu cầu import lại, không crash.
- Test biometric optional và device credential fallback nếu triển khai.

**Security:**

- Untrusted website không gọi được bridge.
- External iframe không gọi được bridge.
- Invalid JSON / oversized message / replay request ID bị từ chối.
- URL `javascript:`, `file:`, `content:`, cleartext HTTP bị chặn theo policy.
- Release build debugging disabled.

### 10.3. Device matrix

Kiểm thử tối thiểu:

- Android 10/11 nếu `minSdk` cho phép.
- Android 13/14.
- Android 15/16.
- Android 17 preview/stable nếu thiết bị và SDK đã sẵn sàng; tập trung background audio hardening và foreground service rules.
- Ít nhất một thiết bị Samsung và một thiết bị Pixel/Android gần stock nếu có.
- Battery Saver / app standby / background restriction scenarios.

### 10.4. Required commands

Web root:

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

Android project:

```bash
./gradlew lint
./gradlew test
./gradlew assembleDebug
```

Nếu build cần Android SDK/license setup, ghi rõ blocker thay vì bỏ qua kiểm tra.

Có thể bổ sung instrumented tests và emulator tests nếu AI Studio/Android Studio hỗ trợ. Không báo “tested on device” nếu mới chỉ chạy emulator.

---

## 11. Phases triển khai

### Phase 0 — Repository audit & policy checkpoint

- Xác định commit base, branch, PR #1 status.
- Đọc toàn bộ `docs/`, player architecture, database schema và service worker.
- Kiểm tra Android host feasibility, exact production origin, package ID, minSdk và targetSdk.
- Rà soát YouTube Terms/API/Play policies trước khi bật YouTube-specific background/audio extraction.
- Deliver: audit report + architecture decision record.

### Phase 1 — Android shell

- Tạo Kotlin/Compose single Activity app.
- Tạo secure WebView host và origin allowlist.
- Load existing production Next.js app.
- Implement loading/offline/error/retry states.
- Setup navigation/back handling.
- Deliver: debug APK mở được TM-Youtube hiện tại.

### Phase 2 — Secure bridge

- Implement WebMessage protocol v1.
- Origin validation + payload validation.
- Platform capability handshake.
- Web side `AndroidNativeBridge` abstraction.
- Security tests.

### Phase 3 — Native Media3 service

- Implement `PlaybackService`, ExoPlayer, MediaSession.
- Notification/lock-screen/Bluetooth controls.
- MediaController integration.
- Audio focus/noisy/network handling.
- Ensure foreground service started by visible user-initiated action.

### Phase 4 — Unified playback routing

- Add `PlaybackPort` abstraction.
- Android routes permitted audio to Media3; PWA retains web engine.
- Enforce single-player invariant and generation IDs.
- Keep YouTube official player visible; do not route YouTube media to background Media3.
- Validate queue/progress/metadata consistency.

### Phase 5 — Local Cookie / Credential Vault

- Native file picker + parser.
- AES-GCM + Android Keystore.
- Encrypted app-private no-backup storage.
- Settings UI and lifecycle.
- Do not wire the vault to any prohibited YouTube extraction/background/download path.
- For any other provider, require an explicit provider policy review before using credentials.

### Phase 6 — Integration & QA

- Device testing matrix.
- WebView and Media3 lifecycle tests.
- Security tests and static analysis.
- Privacy/data handling review.
- Web regression commands.

### Phase 7 — Play internal testing package

- App ID/name/icon/versioning reviewed by owner.
- Build signed internal testing release through owner’s Google Play account.
- Complete internal test and closed test preparation.
- Provide release checklist; do not publish production without explicit owner action.

---

## 12. Acceptance criteria

The implementation is not complete until all applicable items pass:

- [ ] Android project exists under `/android` and does not overwrite Next.js root.
- [ ] WebView loads the deployed TM-Youtube app over HTTPS.
- [ ] Web UI remains reusable and PWA still works independently.
- [ ] Native bridge is origin-scoped and validated.
- [ ] Media3 PlaybackService is the single owner of Android background audio.
- [ ] Audio continues after switching apps and screen lock for permitted media sources on tested devices.
- [ ] Lock-screen / notification / Bluetooth controls work on tested Android versions.
- [ ] Switching sources cannot create two simultaneous audio players.
- [ ] Player UI state survives WebView reload by requesting native playback snapshot.
- [ ] Credential file can be imported once and stored encrypted at rest.
- [ ] Cookie values are never logged or synced to cloud.
- [ ] User can lock, replace and delete the local vault.
- [ ] No route returns shared cookies from the server.
- [ ] No cookies are extracted from Chrome/YouTube app or obtained through Google OAuth.
- [ ] No YouTube background audio, separate-audio extraction or download is enabled by default in public Play build.
- [ ] No YouTube policy gate has been removed to make a feature appear to work.
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build` pass.
- [ ] Android lint/tests/debug build pass.
- [ ] Device test report distinguishes real-device testing from emulator-only testing.
- [ ] Signing material and credentials are excluded from Git.
- [ ] Play release checklist and data disclosure are prepared.

---

## 13. Prompt tổng thể để dán vào Google AI Studio (Android Build Mode)

> **Cách dùng:** Mở Google AI Studio → Build → chọn platform **Android** → dán toàn bộ prompt bên dưới. Sau khi AI Studio sinh project đầu tiên, tải ZIP project về và đặt trong `/android` của repository `tm-youtube`. Nếu cần sửa sâu hơn, mở project ZIP bằng Android Studio hoặc coding agent trong repo.

```text
You are the senior Android engineer responsible for creating the native Android companion application for the existing TM-Youtube project.

IMPORTANT CONTEXT
The existing product is a Next.js/React/TypeScript PWA hosted at a trusted HTTPS origin. Do NOT rewrite the whole application in Jetpack Compose. Create a native Android host application using Kotlin, Jetpack Compose, Android WebView, and AndroidX Media3. The WebView must load the existing TM-Youtube web application and reuse its current UI and business logic.

ARCHITECTURE
1. Single-activity Kotlin + Jetpack Compose app.
2. One long-lived Android WebView hosted inside Compose AndroidView.
3. Load only the configured TM-Youtube HTTPS origin. Keep external links outside the bridge-enabled WebView.
4. Implement a secure, versioned WebMessage bridge restricted to the exact trusted origin. Prefer AndroidX WebKit WebViewCompat.addWebMessageListener with allowedOriginRules. Do not expose a broad addJavascriptInterface object to arbitrary frames.
5. Implement AndroidX Media3 ExoPlayer inside a MediaSessionService. The service owns the one native Android audio session, MediaSession, notification, lock-screen controls, Bluetooth controls, audio focus, and background lifecycle.
6. The web UI communicates with Media3 through a typed PlaybackPort and the secure bridge. It must not create a second HTMLAudioElement playback path while native playback is active.
7. Keep the existing PWA path working: browser users continue to use the web PlayerCoordinator and AudioPlaybackService.
8. Add a native Local Credential Vault for user-selected credential files. Import only through Android Storage Access Framework; parse Netscape cookie text when applicable; encrypt with AES/GCM/NoPadding using a non-exportable AES key generated in Android Keystore; save ciphertext in noBackupFilesDir/app-private storage; keep only non-secret metadata in DataStore. Provide status, replace, lock, unlock, and delete UI. Never log or cloud-sync secret values.

SECURITY
- Do not read cookies from Chrome, YouTube app, or other apps.
- Do not claim Google OAuth returns browser cookies.
- Do not use an embedded Google login flow to scrape session cookies.
- Do not create shared server cookie endpoints, shared cookie environment variables, fake expiry values, automated cookie renewal, or synthetic auth headers.
- Never store plaintext credentials in localStorage, IndexedDB, WebView cookies, analytics, crash reports, URLs, or logs.
- If any provider integration requires sending a credential into WebView/WASM memory, document the exposure and only enable it after a provider-policy review. The native vault at-rest encryption does not protect plaintext while the app is using it.
- Do not route untrusted origins, iframes, or arbitrary JavaScript into native methods.
- Disable WebView debugging in release; block cleartext and mixed content; disable file/universal file access.

YOUTUBE POLICY BOUNDARY
Keep YouTube Watch on the official visible YouTube IFrame Player. Do not use Media3 to play extracted/separated YouTube audio, do not provide YouTube downloads/offline copies, and do not background-play the YouTube player. Do not remove policy gates or bypass bot-check, age, region, or access restrictions. The native background audio feature is for user-owned, licensed, publisher-authorized, podcast, and other sources whose terms allow background playback. An APK does not grant extra rights to YouTube content.

MEDIA3 REQUIREMENTS
- Use a current stable compatible AndroidX Media3 version.
- Implement PlaybackService : MediaSessionService with one ExoPlayer and one MediaSession.
- Support progressive HTTP audio and HLS for permitted sources.
- Provide metadata, artwork, playback state, queue, next/previous, seek, play/pause, notification and lock-screen integration.
- Handle audio focus, audio becoming noisy, transient interruptions, network errors, expiring streams, service reconnect, Activity recreation and WebView renderer loss.
- Start the mediaPlayback foreground-service lifecycle from a visible user-initiated playback action, following current Android target SDK and Android 17 background audio rules. Do not start playback from boot or hidden background automation.
- Keep one-player invariant: switching sources must stop/pause the prior owner before activating the next one. Use generation/session IDs to ignore stale commands.

WEB INTEGRATION
- Add platform capability handshake and typed protocol with protocolVersion, requestId, validated payloads and structured error codes.
- Create/define WebPlaybackPort for PWA and AndroidNativePlaybackPort for APK.
- Route playback according to platform capabilities and source permission metadata.
- On WebView reconnect, request native playback snapshot and reconcile UI state without starting playback twice.
- Preserve existing Next.js UI and local Dexie/IndexedDB data; do not add MongoDB, Firestore, a new server, or cloud sync.

ANDROID SETTINGS
Create native/local settings for:
- Web app connection status and retry.
- Background audio capabilities.
- Local Credential Vault status and import/replace/lock/delete.
- Optional biometric/device credential protection.
- Privacy explanation and clear data controls.
Do not show credential values or raw cookies.

BUILD AND VALIDATION
- Use a current stable Android Gradle Plugin, Kotlin, Compose BOM and Media3 dependencies compatible with targetSdk 36 or newer as required by the current Play policy. Verify the exact requirement from official documentation before release.
- Generate debug APK for physical-device testing.
- Add unit tests for the cookie parser, encryption envelope, bridge origin and payload validation, playback state mapping and single-player handoff.
- Add Android lint/tests and provide exact commands.
- Do not claim background playback works based only on emulator testing; provide a real-device test checklist for app switching, screen lock, notification controls, Bluetooth, calls, network loss and process recreation.
- Do not publish production automatically. Prepare the project for the owner's Play Console account and stop at internal testing unless the owner explicitly takes the production release action.

DELIVERABLES
1. Complete Kotlin/Compose Android project.
2. WebView host and secure native message protocol.
3. Media3 PlaybackService and controller.
4. Local Credential Vault with Android Keystore encryption.
5. Minimal, reliable settings UI.
6. Unit/instrumentation tests.
7. README explaining how to configure the trusted web origin, build debug APK, install on device, and publish to Play internal testing.
8. A concise architecture note listing all limitations, especially that Google OAuth does not provide Chrome cookies and that YouTube policy does not become more permissive because the app is an APK.

Before implementing, inspect the existing repository and its current branch/commit. Do not invent file paths or APIs. Reuse existing contracts where appropriate, list any required web-side changes, and do not overwrite the Next.js project.
```

---

## 14. Prompt follow-up cho coding agent sau khi tải ZIP AI Studio

```text
Integrate the generated Google AI Studio Android project into the existing repository `tuanmjnh/tm-youtube` under `/android`.

First inspect the complete generated Gradle project and the current Next.js repository. Preserve the root web app and its package scripts. Reconcile the Android project with this document:
- Secure WebView origin-scoped bridge.
- Media3 MediaSessionService.
- One native audio owner on APK and existing web audio owner on PWA.
- Android Keystore encrypted Local Credential Vault.
- No cloud database or new backend.
- No cookie sharing endpoint or access to other apps' cookie stores.
- YouTube official-player-only policy boundary.

Implement missing pieces, add tests and documentation, run all web and Android checks, then provide:
1. Changed file list.
2. Commit/branch details.
3. Build outputs and exact paths.
4. Unit/lint/build results.
5. Real device test status (do not confuse emulator and device).
6. Open blockers and policy/security risks.
Do not publish to production or rotate any user credentials.
```

---

## 15. Official references

- Google AI Studio — Build Android apps: https://aistudio.google.com/docs/aistudio-android
- Google AI Studio — Build apps: https://aistudio.google.com/docs/aistudio-build-mode
- AndroidX Media3 background playback: https://developer.android.com/media/media3/session/background-playback
- MediaSessionService API: https://developer.android.com/reference/androidx/media3/session/MediaSessionService
- Android 17 background audio hardening: https://developer.android.com/about/versions/17/changes/bg-audio
- Android Keystore: https://developer.android.com/privacy-and-security/keystore
- KeyGenParameterSpec: https://developer.android.com/reference/android/security/keystore/KeyGenParameterSpec
- Google Play target API policy: https://support.google.com/googleplay/android-developer/answer/11926878
- Google Play new personal developer account testing requirements: https://support.google.com/googleplay/android-developer/answer/14151465
- YouTube API Services Developer Policies: https://developers.google.com/youtube/terms/developer-policies
- YouTube policy compliance guide: https://developers.google.com/youtube/terms/developer-policies-guide

---

## 16. Kết luận kiến trúc

APK native có thể giải quyết tốt hơn các giới hạn kỹ thuật của PWA đối với background audio và bảo vệ credential at rest. Nó không thể đọc cookie của Chrome/YouTube app, không biến OAuth thành browser session cookie và không khiến mọi luồng YouTube extraction/background playback trở nên được phép.

Đường đi được khuyến nghị:

1. Giữ Next.js PWA làm UI và web experience dùng chung.
2. Tạo Android native shell trong `/android` bằng AI Studio Kotlin/Compose.
3. Dùng WebView bridge bảo mật để nối UI với Media3.
4. Để Media3 quản lý background playback cho nguồn được phép.
5. Dùng Android Keystore + encrypted Local Vault cho credential do user chủ động import, không đồng bộ cloud.
6. Giữ YouTube official player và policy boundary; đánh giá riêng mọi tính năng YouTube-specific trước khi phát hành công khai.
7. Dùng AI Studio để build/cài thử và upload Internal testing bằng tài khoản Play Developer của chủ dự án; dùng Play Console để quản lý production.

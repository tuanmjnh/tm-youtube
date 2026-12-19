# TM-Youtube — Direct Download CORS & Provider Routing Stabilization
**Implementation specification for AI coding agents**  
**Version:** 2.0 | **Date:** 2026-12-19  
**Repository:** https://github.com/tuanmjnh/tm-youtube

## 1. Mục tiêu

Ổn định hệ thống download để:
- Phân loại đúng direct media URL, HLS/DASH manifest, content page và URL không xác định.
- Xử lý chính xác lỗi CORS, không đổ lỗi nhầm cho Vercel/Cloudflare.
- Browser Direct chỉ tải khi nguồn cho phép CORS.
- Android APK dùng native HTTP downloader khi phù hợp, không chịu browser CORS.
- Client-only không gửi media bytes qua server TM-Youtube.
- Server-assisted chỉ chạy khi người dùng chủ động bật và hiểu chi phí/bảo mật.
- Provider routing trả trạng thái rõ ràng, không fallback sai.
- Không vượt DRM, paywall, authentication, bot checks, access controls hoặc chính sách nền tảng.

Đây là spec triển khai. AI agent phải audit HEAD mới nhất trước khi sửa, không giả định code mô tả ở đây vẫn khớp hoàn toàn.

## 2. Nguyên tắc kiến trúc

### 2.1 CORS
Browser chỉ cho JavaScript đọc response cross-origin khi máy chủ nguồn trả CORS headers phù hợp.
- `fetch(..., { mode: 'cors' })` không thể đọc response nếu nguồn không cho phép origin ứng dụng.
- HEAD bị từ chối không nhất thiết có nghĩa GET bị từ chối; server có thể không hỗ trợ HEAD.
- GET với `Range: bytes=0-1` có thể thay HEAD khi HEAD không được hỗ trợ, nhưng **không bypass CORS**.
- Đổi Vercel sang Cloudflare/Netlify không thể sửa CORS headers của server nguồn.
- Không dùng `mode: 'no-cors'` để giả vờ hỗ trợ tải; opaque response không cung cấp body/headers cho JavaScript.

### 2.2 Ba transport độc lập

| Transport | Môi trường | Media qua server TM-Youtube? | Điều kiện |
|---|---|---:|---|
| Browser Direct | Web/PWA | Không | CORS-readable và nguồn cho phép request |
| Android Native Direct | APK | Không | Native request được nguồn cho phép |
| Server-assisted | Web/PWA/APK | Có | Người dùng chủ động bật, proxy tin cậy và cấu hình |

Không gọi Server-assisted là Client-only. Không tự động bật server fallback khi Client-only.

### 2.3 Tuân thủ nguồn
YouTube Watch tiếp tục dùng official YouTube IFrame Player. Không triển khai bypass DRM, paywall, authentication, bot protection, signed URL expiry, access control hoặc nền tảng policy. Chỉ tải nội dung người dùng có quyền tải và nguồn cho phép.

## 3. Audit trước khi sửa

1. Pull/fetch `main` mới nhất và ghi baseline commit SHA.
2. Kiểm tra `git status`, không ghi đè thay đổi chưa commit.
3. Đọc đầy đủ các module hiện tại:
   - `modules/downloader/providers/directHttpProvider.ts`
   - `modules/downloader/providers/providerRegistry.ts`
   - `modules/downloader/providers/ytDlpProvider.ts`
   - `modules/downloader/extractors/ytDlpClient.ts`
   - `modules/downloader/transfer/transferManager.ts`
   - `modules/downloader/policies/networkMode.ts`
   - Downloads page/components/hooks
   - API routes downloader/ytdlp proxy
   - Android native downloader và JS bridge
   - OPFS/IndexedDB storage adapter
4. Tìm toàn repo các tham chiếu: `requiresProxy`, `corsBlocked`, `canDownload`, `client-only`, `server-assisted`, `/api/downloader/inspect`, `/api/downloader/fetch`, `/api/ytdlp-proxy`, native download bridge.
5. Vẽ luồng UI → provider registry → inspect → transfer manager → Browser/Native/Server.
6. Phân biệt implementation thật với UI/status placeholder.
7. Chỉ sửa trong phạm vi cần thiết, giữ nguyên playback features không liên quan.

Báo cáo PR phải nêu baseline SHA, files changed, behavior changes và giới hạn còn lại.

## 4. Provider result contract

Không dùng một boolean `canDownload` để biểu diễn mọi trạng thái. Chuẩn hóa contract theo conventions hiện tại, ví dụ:

```ts
export type DownloadSupportStatus =
  | 'supported'
  | 'blocked-by-cors'
  | 'needs-native'
  | 'needs-server-assisted'
  | 'unsupported'
  | 'invalid'
  | 'failed';

export interface DownloadInspectionResult {
  status: DownloadSupportStatus;
  providerId: string;
  sourceUrl: string;
  mediaType?: 'audio' | 'video' | 'hls' | 'dash' | 'unknown';
  mimeType?: string;
  fileName?: string;
  fileSize?: number;
  supportsRange?: boolean;
  message: string;
  diagnostics?: {
    probeMethod?: 'head' | 'range-get' | 'none';
    corsReadable?: boolean;
    httpStatus?: number;
    contentType?: string;
    acceptRanges?: string;
    redirectCount?: number;
    reasonCode?: string;
  };
}
```

- `blocked-by-cors` khác `unsupported`, `404`, `401/403` và network failure.
- Chỉ trả `needs-native` khi URL được nhận diện là direct media và runtime Android native bridge khả dụng.
- `needs-server-assisted` chỉ khi proxy được cấu hình; nếu chưa cấu hình thì báo unavailable.
- Không log query string, signed token, Cookie hoặc Authorization.
- Không bắt buộc `Content-Length`; server có thể không trả.
- Ưu tiên Content-Type hợp lệ hơn extension heuristic.

Nếu refactor interface quá rộng, tạo adapter/normalizer để provider hiện tại cùng trả contract nhất quán.

## 5. URL classification và provider routing

### 5.1 Classifier

Tạo/chuẩn hóa hàm phân loại dùng chung:

```ts
type DownloadUrlKind =
  | 'direct-media'
  | 'hls-manifest'
  | 'dash-manifest'
  | 'content-page'
  | 'unknown';
```

Quy tắc:
- `.m3u8` → HLS.
- `.mpd` → DASH.
- Extension media rõ ràng (`.mp4`, `.m4v`, `.webm`, `.mp3`, `.m4a`, `.aac`, `.ogg`, `.wav`) → direct-media heuristic.
- Không có extension/extension lạ → unknown, không mặc định là direct media.
- YouTube watch/page URL và các content page → content-page.
- Dùng URL pathname, query không làm mất extension (vd `file.mp4?token=...`).
- Không log query secrets.
- Redirect cần được phân loại lại nếu transport có thể xác định final URL an toàn.

### 5.2 DirectHttpProvider
Audit `match()`. Nếu hiện tại logic gần như match mọi URL không phải `.m3u8`, hãy thu hẹp. Chỉ match:
- Direct media extension rõ ràng; hoặc
- URL user xác nhận là direct media; hoặc
- URL đã được safe probe xác nhận Content-Type media.

Không match mọi URL chỉ vì không kết thúc `.m3u8`.

### 5.3 Registry
Phân biệt `not-matched`, `matched-but-unsupported`, `inspection-failed`, `supported`, `blocked-by-cors`.
Không chỉ fallback khi `formats.length === 0` mà bỏ qua terminal status.
- CORS-blocked direct media không nên bị biến thành lỗi generic.
- Content-page vẫn phải có cơ hội đi tới extractor provider.
- Không ép yt-dlp xử lý direct `.mp4` nếu direct HTTP phù hợp.
- Không dùng yt-dlp như CORS bypass.

Routing:

```text
Input
 ├─ Invalid → invalid
 ├─ .m3u8 → HLS provider
 ├─ .mpd → DASH provider (nếu hỗ trợ)
 ├─ Direct media
 │   ├─ Web + CORS readable → Browser Direct
 │   ├─ Web + CORS blocked → blocked-by-cors / optional Server-assisted
 │   └─ APK + native bridge → Native Direct
 └─ Content page / unknown
     ├─ Supported extractor → extractor
     └─ Otherwise → unsupported
```

## 6. Browser inspection: HEAD và Range fallback

1. Thử HEAD `mode: 'cors'`, AbortSignal và timeout ngắn.
2. Chỉ khi HEAD trả 405/501 hoặc method unsupported rõ ràng, thử GET `Range: bytes=0-1`.
3. Range GET chỉ đọc status/headers, không buffer toàn body; hủy response body ngay khi có metadata.
4. Nếu server bỏ qua Range và trả 200 với full body, abort ngay.
5. Nếu HEAD trả 401/403, không fallback GET để né authentication/access denial.
6. Browser CORS/network TypeError thường không phân biệt được chính xác; dùng reason `CORS_OR_NETWORK_RESTRICTION` khi chưa đủ bằng chứng.
7. Range request vẫn cần CORS headers; tuyệt đối không coi đó là bypass.
8. Không retry vô hạn; dọn AbortController/listeners/readers.

Chỉ báo Browser Direct `supported` khi browser có thể đọc response và transfer path thực sự hoạt động. Extension `.mp4` một mình không đủ.

## 7. Browser Direct transfer

Luồng bắt buộc:

```text
Source URL
 → browser fetch(mode: cors)
 → response.body ReadableStream
 → OPFS writer (ưu tiên)
 → finalize file
 → user save/open action
```

- Media bytes không được gửi tới API route TM-Youtube trong Client-only.
- Ưu tiên streaming ReadableStream → OPFS; không gom file lớn vào Blob/Uint8Array.
- Nếu OPFS không có, fallback IndexedDB/Blob phải có giới hạn dung lượng rõ ràng.
- Nếu không có storage path an toàn cho file lớn, báo unsupported thay vì crash tab.
- Có progress, cancel, timeout, cleanup khi lỗi và xử lý job dang dở sau restart.
- Nếu không có Content-Length, hiển thị progress indeterminate + bytes nhận được.
- Resume chỉ khi Range được hỗ trợ, validator (ETag/Last-Modified) phù hợp, URL/source identity không đổi và CORS expose các header cần thiết.
- Nếu validator thay đổi hoặc không xác minh được, restart từ đầu; không append chunk khác phiên bản.
- Ưu tiên filename từ Content-Disposition nếu CORS expose; fallback pathname basename; sanitize filename và không đưa token vào tên file.

## 8. Android Native Direct

Native HTTP không chịu browser CORS, nhưng vẫn chịu network reachability, authentication, signed URL expiry, server policy và access control.

Yêu cầu:
- Audit bridge/downloader hiện có trước khi thêm API mới.
- Chỉ cho phép scheme `https` mặc định.
- Validate URL và mọi redirect hop; giới hạn redirect count.
- Chặn localhost, loopback, private/link-local IP, metadata endpoints và redirect nguy hiểm để tránh SSRF-style abuse.
- Không forward Cookie/Authorization qua redirect sang domain khác.
- Không nhận arbitrary headers từ web page.
- Không log URL query secrets, Cookie, Authorization.
- Stream xuống file local; progress/cancel/timeout/retry hữu hạn/disk-space check/cleanup.
- Validate lại ở native layer; không tin validation JS.
- Không tự động lấy cookie từ browser hoặc cookie vault để gắn vào request.
- Nếu native bridge không sẵn sàng, báo rõ; không âm thầm chuyển qua server.
- Trong APK, direct media nên ưu tiên native khi bridge capability available. Web/PWA tiếp tục dùng Browser Direct.

## 9. Server-assisted (tùy chọn)

Không phải fallback mặc định.

### UX
- Client-only là default.
- Trước lần đầu bật Server-assisted, giải thích media bytes sẽ đi qua proxy, có bandwidth/egress cost, proxy operator có thể quan sát request metadata/response và không nên gửi credential qua proxy không tin cậy.
- Yêu cầu user chủ động xác nhận.
- Không tự đổi mode sau CORS error.
- Không hiện nút server-assisted nếu proxy chưa cấu hình.

### API security
- Validate URL/scheme.
- Chống SSRF: localhost, private/link-local IP, metadata endpoints, DNS rebinding và redirect đến địa chỉ cấm.
- Revalidate mỗi redirect.
- Giới hạn response size, duration, concurrency, rate.
- Không forward arbitrary headers.
- Không log query secrets/cookies.
- Auth/rate-limit nếu public.
- Timeout/cancel/cleanup.
- Không proxy nội dung user không có quyền truy cập.

### Config
- `NEXT_PUBLIC_DOWNLOAD_NETWORK_MODE` chỉ là default; xác định rõ precedence với user preference persisted.
- Validate `NEXT_PUBLIC_YTDLP_PROXY_URL`.
- Không giả định `/api/ytdlp-proxy` tồn tại trên static hosting hoặc APK local asset origin.
- Proxy unconfigured/unreachable → `server-assisted unavailable`, không tự chuyển mode.
- Không hardcode proxy public bên thứ ba.

## 10. yt-dlp WASM

- Giữ cho content-page URLs mà extractor hỗ trợ hợp lệ.
- Không xem yt-dlp WASM là giải pháp chung cho direct-media CORS.
- Audit mọi request trong Client-only: không được gọi server inspect/fetch/proxy.
- Nếu extractor cần proxy, trả `needs-server-assisted` hoặc `unsupported`.
- Không tự fallback sang `/api/downloader/inspect`, `/api/downloader/fetch`, `/api/ytdlp-proxy` khi Client-only.
- Tránh giữ output lớn trong Uint8Array; nếu chưa stream được, memory guardrail phải fail rõ ràng.
- Không dùng extractor để bypass YouTube restrictions; YouTube Watch vẫn official IFrame Player.

## 11. Downloads UI

| Trạng thái | Message gợi ý |
|---|---|
| Browser Direct | “Nguồn cho phép trình duyệt truy cập. Có thể tải trực tiếp.” |
| CORS blocked | “Máy chủ nguồn không cho phép trình duyệt đọc dữ liệu qua CORS. Đổi hosting ứng dụng không khắc phục được.” |
| Native available | “Có thể thử tải bằng bộ tải native Android; nguồn vẫn có thể từ chối request.” |
| Server-assisted available | “Có thể dùng server-assisted. Media sẽ đi qua proxy và phát sinh băng thông.” |
| Server-assisted unavailable | “Chưa cấu hình proxy/server-assisted cho môi trường này.” |
| Access denied | “Nguồn từ chối truy cập. Kiểm tra quyền truy cập hoặc URL.” |
| Network error | “Không thể kết nối tới nguồn. Kiểm tra mạng và thử lại.” |
| Unsupported | “Nguồn hoặc định dạng này chưa được hỗ trợ.” |

- Không gọi mọi `TypeError: Failed to fetch` là CORS chắc chắn.
- Diagnostics panel hiển thị provider, probe method, status, MIME, Range support, reason code.
- Redact query string, token, Cookie, Authorization.
- Không hiển thị Native button trên browser thuần.
- Không hứa “tải mọi link”.

## 12. Enforce Client-only

Centralize guard ở transfer layer, không chỉ UI.
Khi Client-only:
- Cấm `/api/downloader/inspect`, `/api/downloader/fetch`, `/api/ytdlp-proxy` và mọi route proxy media.
- CORS error không tự bật Server-assisted.
- Memory guardrail không tự fallback server.
- Extractor failure/timeout/Range unsupported không tự fallback server.
- Trả failure state + reason code và hướng dẫn.
Khi Server-assisted: chỉ chạy sau khi mode được user bật rõ ràng.

Thêm tests spy/intercept fetch để chứng minh Client-only không gọi server media routes.

## 13. Error taxonomy

Chuẩn hóa reason code, ví dụ:

```ts
type DownloadErrorCode =
  | 'INVALID_URL'
  | 'UNSUPPORTED_SCHEME'
  | 'UNSUPPORTED_SOURCE'
  | 'UNSUPPORTED_MEDIA_TYPE'
  | 'CORS_BLOCKED'
  | 'CORS_OR_NETWORK_RESTRICTION'
  | 'HEAD_NOT_SUPPORTED'
  | 'RANGE_NOT_SUPPORTED'
  | 'ACCESS_DENIED'
  | 'SOURCE_NOT_FOUND'
  | 'SOURCE_UNAVAILABLE'
  | 'NATIVE_BRIDGE_UNAVAILABLE'
  | 'SERVER_ASSISTED_DISABLED'
  | 'SERVER_ASSISTED_UNCONFIGURED'
  | 'CLIENT_MEMORY_LIMIT'
  | 'INSUFFICIENT_STORAGE'
  | 'TRANSFER_CANCELLED'
  | 'TRANSFER_TIMEOUT'
  | 'INTEGRITY_MISMATCH'
  | 'UNKNOWN';
```

Không expose raw stack trace hoặc sensitive URL parameters.

## 14. Automated tests

### URL classifier
- `https://cdn.example/a.mp4`
- `https://cdn.example/a.mp4?token=REDACTED`
- `.mp3`, `.m3u8`, `.mpd`
- YouTube watch URL và content page URL
- URL không extension
- Invalid URL
- Redirect page → direct media

### CORS/probe
- HEAD 200 + CORS.
- HEAD 405/501, Range GET 206 + CORS.
- HEAD 403 không fallback GET.
- HEAD và Range GET không có CORS.
- Range server bỏ qua header và trả 200 → abort ngay.
- Không Content-Length.
- Timeout/offline.
- Redirect chain/limit.

### Provider routing
- Direct `.mp4` không bị yt-dlp nhận nhầm.
- Content page không bị DirectHttpProvider match rộng.
- HLS đi HLS provider.
- CORS-blocked direct media giữ đúng trạng thái.
- Content page vẫn tới extractor.
- Terminal result không bị fallback sai.

### Network mode
- Client-only không gọi inspect/fetch/ytdlp-proxy API.
- CORS/memory/extractor failure không tự fallback server.
- Server-assisted chỉ chạy sau opt-in.
- Proxy unconfigured không hiện khả dụng.

### Transfer
- OPFS streaming success.
- Cancel cleanup.
- Quota exceeded.
- Unknown total size.
- Resume khi ETag giữ nguyên.
- ETag thay đổi thì không append.
- File lớn không buffer toàn bộ.
- Filename sanitized.

### Android
- Bridge available → native direct.
- Bridge unavailable → không server fallback.
- Redirect private/local IP bị block.
- Không forward credential cross-origin.
- Cancel/timeout/disk full/network loss.
- File hoàn tất ghi đúng và mở/chia sẻ được.

## 15. Manual QA matrix

| Environment | Browser Direct | Native Direct | Server-assisted |
|---|---:|---:|---:|
| Desktop Chrome | Có | Không | Nếu cấu hình |
| Android Chrome PWA | Có | Không | Nếu cấu hình |
| Android APK bundled | Dùng native khi bridge sẵn sàng | Có | Chỉ user bật |
| Vercel/Cloudflare static | Tùy CORS nguồn | Không | Chỉ có proxy riêng |
| Local dev | Có | Có trên APK debug | Nếu proxy chạy |

Test ít nhất:
1. Public direct MP4 có CORS.
2. Public direct MP4 không CORS.
3. Public direct MP3 có CORS.
4. URL HEAD không hỗ trợ nhưng Range GET hỗ trợ.
5. URL 401/403.
6. HLS manifest hợp lệ.
7. Content page không phải direct media.

Chỉ dùng test URL công khai, hợp pháp, không chứa token cá nhân.

## 16. Definition of Done

- [ ] Classifier phân biệt direct media/HLS/DASH/content page/unknown.
- [ ] DirectHttpProvider không match gần như mọi URL không phải `.m3u8`.
- [ ] HEAD → Range fallback chỉ khi method unsupported, không né 401/403.
- [ ] CORS có status/message riêng, không gọi Range là bypass.
- [ ] Browser Direct stream vào OPFS, không buffer toàn file trong RAM.
- [ ] Client-only không gọi media server routes.
- [ ] Server-assisted chỉ chạy sau user opt-in.
- [ ] Android native downloader validate URL/redirect và stream local.
- [ ] Không forward credentials qua redirect ngoài policy.
- [ ] yt-dlp không bị coi là CORS bypass.
- [ ] Diagnostics redact secrets.
- [ ] Automated tests pass.
- [ ] Web/PWA production build pass.
- [ ] Android build pass nếu native code đổi.
- [ ] Manual QA trên thiết bị thật được ghi lại.
- [ ] README/help text nêu giới hạn CORS và khác biệt hai network modes.

## 17. Những điều tuyệt đối không làm

1. Không thêm proxy public không rõ chủ sở hữu.
2. Không tự bật Server-assisted.
3. Không tuyên bố đổi hosting sửa CORS từ nguồn.
4. Không coi Range là bypass CORS.
5. Không gửi media qua server trong Client-only.
6. Không gửi cookie/auth/signed URL tới proxy không tin cậy.
7. Không dùng `no-cors` để giả vờ tải được.
8. Không buffer file lớn toàn bộ trong RAM.
9. Không bypass DRM/paywall/auth/bot protection/policy.
10. Không làm hỏng official YouTube IFrame Player hoặc playback hiện tại.

## 18. Trình tự triển khai

### Phase 1 — Classification/routing
Audit, classifier, thu hẹp DirectHttpProvider.match, chuẩn hóa provider outcome, sửa registry, unit tests.

### Phase 2 — Browser Direct
HEAD + Range fallback, CORS diagnostics, OPFS streaming, cancel/cleanup, resume có validator, integration tests.

### Phase 3 — Client-only enforcement
Central mode guard, audit transfer manager/yt-dlp fallback, chặn server routes trong Client-only, tests chứng minh không phát sinh server request.

### Phase 4 — Android Native Direct
Audit bridge, URL/redirect safety, local streaming, runtime routing, Android tests/build.

### Phase 5 — Server-assisted UX (nếu cần)
Giữ optional, proxy config/security, consent và cost/privacy disclosure. Không thêm proxy nếu không có nhu cầu vận hành rõ ràng.

### Phase 6 — QA/release
Full tests, production deployment test, real-device APK test, supported-source matrix, README/release notes.

## 19. Báo cáo cuối cùng AI agent phải trả về

1. Baseline commit SHA.
2. Files changed + mục đích.
3. Root cause của CORS và provider routing issue.
4. Behavior trước/sau.
5. Bằng chứng Client-only không gọi media server routes.
6. Android build/test và thiết bị đã kiểm tra.
7. Test commands + kết quả thực tế.
8. Web/PWA và Android build status.
9. Known limitations.
10. Deployment requirements và env vars.
11. Manual QA còn thiếu.

Không ghi “download fixed”, “works for all URLs” hoặc “fully supported” nếu chỉ pass unit tests mà chưa test nguồn thật và môi trường deploy thật.

## 20. Kết luận

Mục tiêu không phải làm mọi URL tải được bằng mọi giá:
- Web tải trực tiếp khi nguồn cho phép CORS.
- Android APK dùng native HTTP khi phù hợp và nguồn cho phép.
- Client-only thực sự không tốn bandwidth server TM-Youtube.
- Server-assisted chỉ khi user chủ động chấp thuận.
- Nguồn không hỗ trợ phải được báo rõ ràng.

**Không có thay đổi hosting nào có thể buộc server nguồn không bật CORS cho phép JavaScript TM-Youtube đọc response.** Hệ thống phải nhận diện đúng giới hạn này, chọn đúng transport và không tạo fallback âm thầm.

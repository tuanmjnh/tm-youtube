# Kế hoạch xây dựng các giai đoạn tiếp theo — `tm-youtube`

Tài liệu này tổng hợp lộ trình phát triển tiếp theo dựa trực tiếp trên hai tài liệu đặc tả gốc trong `/docs`:

- `docs/TM-Media-PWA-Architecture-v1.md` (Mục 11, 13–20)
- `docs/TM-Media-PWA-UI-Design-System-v1.md` (Mục 13–15)

---

## Trạng thái hiện tại (Baseline đã hoàn thành)

- **PWA & App Shell**: Layout Next.js 15+ App Router, hỗ trợ `npm` (AI Studio) và `pnpm` (local), `app/manifest.ts`, `public/sw.js`, trang `public/offline.html`, `min-h-0` full-height scroll, thanh cuộn mỏng, Flat Glass buttons (`border-radius: 6px`, text trắng khi bật Dark Mode).
- **Cá nhân hóa (i18n & Theme)**: Chuyển đổi ngôn ngữ `en` / `vi`, chế độ `Light / Dark / System`, 6 màu chủ đạo (`cobalt`, `emerald`, `violet`, `rose`, `amber`, `graphite`) và chế độ mật độ gọn trong **Settings Slideover** và trang `/settings` (đã loại bỏ nút đổi theme thừa trên thanh header).
- **Cô lập YouTube**: `YouTubePolicyGuard` chặn tuyệt đối URL YouTube khỏi trình phát nhạc, trình phát video độc lập, trình tải xuống và Worker RPC; chỉ phát qua YouTube IFrame Player chính thức tại `/youtube` và `/youtube/watch/[videoId]`.
- **Music & Podcast Engine**: `AudioPlaybackService` bền vững qua điều hướng route, Media Session API, hàng đợi, sleep timer, nhập file cục bộ, phát RSS Podcast (`/api/feeds/inspect` hỗ trợ cả RSS và Atom).
- **Trình phát Video độc lập & Adaptive HLS**: `StandaloneVideoModal` kiểm tra `MediaCapabilities.decodingInfo()`, lazy-load `hls.js` theo yêu cầu khi mở luồng HLS không DRM (chọn độ phân giải), phát file video OPFS trực tiếp trong `/downloads` và `/library`.
- **OPFS Transfer Manager**: Tải trực tiếp HTTP (có `Range`/`Content-Range`/`If-Range` resume), tải HLS VOD theo từng phân đoạn vào thư mục tạm OPFS theo `jobId` (`tm-media-temp/{jobId}`) không ghi trùng lặp và tự dọn dẹp khi hoàn tất/hủy, cảnh báo file lớn theo RAM thiết bị.
- **Worker RPC, JSPI & Kiểm thử**: Dedicated Web Worker RPC có timeout/hủy/terminate, phát hiện JSPI (`WebAssembly.Suspending`), giới hạn bộ nhớ WASM trên thiết bị di động và bộ unit test Vitest tích hợp CI.

---

## Giai đoạn A — Kiểm thử tự động & Ma trận Responsive (Ưu tiên ngay)

Tham chiếu: *Architecture §18.1–18.2* và *UI Design System §13 (UI Phase E) & §14*.

1. **Unit Tests (Vitest)**:
   - Kiểm thử `YouTubePolicyGuard` & `policyRegistry`: chứng minh URL YouTube luôn bị chặn khỏi downloader và music.
   - Kiểm thử `formatters.ts` (`sanitizeFilename`, `formatBytes`, `formatDuration`), parser URL, phân giải quyết định `Range` / `ETag` / `Last-Modified` khi resume.
   - Kiểm thử schema và migration Dexie (`storage/db/mediaDb.ts`) đảm bảo không mất dữ liệu cũ khi nâng cấp version.
2. **Browser Integration & E2E Tests (Playwright)**:
   - Kiểm tra ma trận 8 độ phân giải từ `320×640` (Small Android) đến `1920×1080` (Wide Desktop), không bị tràn ngang (`overflow-x`).
   - Kiểm tra chuyển đổi `Light / Dark / System`, `en / vi`, và 6 bảng màu chủ đạo đảm bảo độ tương phản WCAG AA trên nền Flat Glass.
   - Kiểm thử thao tác bàn phím (Tab, Escape, Arrow keys) trên Dialog, Sheet/Drawer, Dropdown, Command Palette (`Ctrl/Cmd + K`) và Popover.
   - Kiểm thử OPFS write/read/delete, giả lập `ETag` thay đổi khi resume, và xử lý `QuotaExceededError`.

**Tiêu chí nghiệm thu (Acceptance)**:
- Toàn bộ unit test và Playwright matrix chạy xanh trên CI (`.github/workflows/ci-cd.yml`) trước khi merge PR.

---

## Giai đoạn B — Phát Video không thuộc YouTube & Adaptive Streaming (HLS / DASH)

Tham chiếu: *Architecture §7.3, §8.4, §15.1, Phase 5* và *UI Design System §15*.

1. **Module Video độc lập (`modules/video/`)**:
   - Xây dựng `VideoPlaybackAdapter` tách biệt hoàn toàn khỏi YouTube viewer và audio player.
   - Tích hợp lazy-load `hls.js` (chỉ nạp khi người dùng mở nguồn `.m3u8` không DRM) và tùy chọn `dash.js` sau khi HLS ổn định.
   - Tuyệt đối không đưa `hls.js` / `dash.js` vào initial bundle của App Shell.
2. **Media Capabilities & Chọn chất lượng (`MediaFormatDescriptor`)**:
   - Dùng `navigator.mediaCapabilities.decodingInfo()` (feature detection, không suy đoán qua User-Agent) để lọc codec/độ phân giải phát mượt trên thiết bị di động.
   - Bổ sung UI chọn chất lượng/audio track trong Popover (desktop) hoặc Bottom Drawer (mobile).
3. **Resume phân đoạn HLS VOD vào OPFS**:
   - Lưu tiến độ từng segment vào thư mục tạm theo `jobId` trong OPFS; không ghi trùng lặp segment khi resume; dọn sạch thư mục tạm sau khi hoàn tất hoặc hủy.

**Tiêu chí nghiệm thu (Acceptance)**:
- Nguồn HLS VOD công khai không DRM có thể kiểm tra định dạng, phát mượt và tải từng phân đoạn vào OPFS có resume an toàn.
- Kích thước bundle trang chủ `/` và `/music` không tăng do không nạp trước engine video.

---

## Giai đoạn C — Worker `yt-dlp-wasm` & FFmpeg WASM Lazy-Loading

Tham chiếu: *Architecture §8.1, §8.5, §14, Phase 0 & Phase 6*.

1. **Cổng pháp lý & Kiến trúc Worker RPC**:
   - Rà soát giấy phép AGPL-3.0-or-later / Unlicense của `yt-dlp-wasm` + Pyodide trước khi phân phối production; bổ sung bước kiểm tra license/SBOM trong CI.
   - Chạy `yt-dlp-wasm` trong **Dedicated Web Worker** riêng biệt, giao tiếp qua RPC (hỗ trợ progress, cancel, terminate để giải phóng RAM).
   - Feature-detect **JSPI** (JavaScript Promise Integration); nếu trình duyệt chưa hỗ trợ, hiển thị thông báo rõ ràng kèm phương án thay thế hợp lệ.
2. **Chính sách & Giới hạn bộ nhớ trên Android**:
   - Bắt buộc kiểm tra `policyRegistry` trước mọi lệnh trích xuất; **không** cho phép YouTube đi qua worker này.
   - Áp đặt giới hạn dung lượng khuyến nghị trên thiết bị di động (`maxRecommendedBrowserFileBytes`), cảnh báo trước khi tải/xử lý file lớn.
3. **FFmpeg WASM (Remux / Stream-Copy theo nhu cầu)**:
   - Chỉ lazy-load FFmpeg WASM khi định dạng yêu cầu ghép luồng video + audio tách rời; ưu tiên stream-copy/remux thay vì transcode nặng CPU/PIN.
   - Giới hạn tối đa **1 worker xử lý tại một thời điểm** trên thiết bị di động; nếu ghép thất bại, giữ lại các luồng gốc hợp lệ trong OPFS để người dùng tự xuất.

**Tiêu chí nghiệm thu (Acceptance)**:
- WASM assets của Pyodide / FFmpeg không nằm trong initial cache của Service Worker và không xuất hiện ở chunk khởi động ban đầu.
- Quá trình khởi tạo, trích xuất, hủy và giải phóng worker vượt qua kiểm thử trên cả desktop và thiết bị di động.

---

## Giai đoạn D — Kiểm thử thực địa Android PWA & Hạ tầng Mở rộng (Tùy chọn)

Tham chiếu: *Architecture §10, §13.2–13.3, §18.3, §19, Phase 7*.

1. **Checklist kiểm thử trên thiết bị Android thật (Chrome Standalone PWA)**:
   - Cold launch ở chế độ standalone, chuyển ứng dụng và khóa màn hình khi phát nhạc cục bộ/OPFS.
   - Kiểm tra nút Play/Pause/Next/Previous trên màn hình khóa, tai nghe Bluetooth và xử lý ngắt cuộc gọi.
   - Kiểm tra Wake Lock khi tải file lớn, kill process giữa chừng rồi mở lại ứng dụng để xác nhận job tự khôi phục trạng thái `interrupted / resumable`.
   - Kiểm tra tính năng `share_target` (`/share/ingest`) từ menu Chia sẻ của Android và xử lý đầy bộ nhớ (`QuotaExceededError`).
2. **Nâng cấp Service Worker (Serwist) & Bảo mật Header**:
   - Đánh giá chuyển `public/sw.js` sang cấu hình Serwist đồng bộ theo build hash của Next.js, giữ nguyên quy tắc **không cache** stream YouTube, URL có chữ ký hoặc dữ liệu tải xuống OPFS.
   - Rà soát CSP, strict security headers và allowlist domain ảnh trong `next.config.ts` / `public/_headers`.
3. **Đồng bộ đám mây & Helper từ xa (Chỉ khi có nhu cầu tài khoản đa thiết bị)**:
   - Nếu mở rộng đồng bộ playlist/tiến độ nghe giữa các thiết bị: tích hợp xác thực + MongoDB Atlas chỉ để lưu metadata (`user_playlists`, `user_playback_progress`, `user_preferences`), tuyệt đối **không** upload byte file media hay cookie.
   - Nếu cần Remote Extractor Helper cho nguồn có CORS chặt nhưng được phép tải: triển khai dịch vụ container riêng biệt (không chạy trên Vercel Functions), có auth, rate-limit, quota, allowlist và kiểm tra SSRF nghiêm ngặt.

**Tiêu chí nghiệm thu (Acceptance)**:
- Đạt toàn bộ 12 hạng mục trong *Android manual test matrix (§18.3)*.
- Ứng dụng hoạt động hoàn chỉnh ở chế độ local-first/offline kể cả khi không có backend đồng bộ.

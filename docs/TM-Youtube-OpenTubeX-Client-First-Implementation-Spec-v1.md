# TM-Youtube — OpenTubeX Research & Client-First Playback Implementation Specification

> **Version:** 1.0  
> **Ngày nghiên cứu:** 09/12/2026  
> **Repository đích:** `https://github.com/tuanmjnh/tm-youtube`  
> **Repository tham khảo:** `https://github.com/OpenTubeX/OpenTubeX`  
> **Branch tham khảo đã kiểm tra:** `development`  
> **Mục tiêu:** Giao tài liệu này cho AI coding agent để kiểm tra repository hiện tại, đối chiếu OpenTubeX và thực hiện nâng cấp kiến trúc player/client-side có kiểm soát.

---

## 0. Chỉ dẫn bắt buộc cho AI coding agent

Bạn đang làm việc trực tiếp trên repository `tuanmjnh/tm-youtube`. Hãy đọc toàn bộ repository và tài liệu này trước khi thay đổi code.

**Nhiệm vụ là thực hiện thay đổi trong repository, không chỉ viết kế hoạch hoặc trả lời tư vấn.** Tuy nhiên, phải audit code hiện tại, ghi nhận baseline, sau đó mới thay đổi theo từng phase. Không được xóa dữ liệu người dùng, không thay đổi framework chỉ để giống dự án tham khảo và không thay toàn bộ app bằng một dự án khác.

### 0.1 Các nguyên tắc không được vi phạm

1. Giữ nguyên nền tảng **Next.js App Router + React + TypeScript + Tailwind CSS** của TM-Youtube.
2. Giữ mục tiêu **Android-first PWA, local-first**. Không tạo backend media proxy mới và không chuyển payload audio/video qua máy chủ TM-Youtube.
3. Tách riêng YouTube, Audio/Music và Downloader. Không dùng chung một pipeline extraction cho tất cả nguồn.
4. YouTube trong sản phẩm này tiếp tục dùng **YouTube Data API cho metadata/discovery khi được cấu hình** và **YouTube IFrame Player chính thức cho playback**.
5. Không dùng `youtubei.js`, `yt-dlp`, `bgutils-js`, `googlevideo`, Invidious, Piped, InnerTube hoặc một extractor không chính thức để lấy URL stream YouTube, tách audio/video, tải/caching nội dung YouTube hoặc phát YouTube trong player riêng.
6. Không dùng HLS.js với URL trang HTML `https://www.youtube.com/watch?v=...`. HLS.js chỉ nhận manifest HLS hợp lệ từ nguồn mà ứng dụng được phép phát.
7. Không dùng Chrome CORS extension như một cách chữa mặc định cho production PWA. Extension là một sản phẩm cài riêng, không phải capability có sẵn trong web app.
8. Không tải toàn bộ media vào `Uint8Array`, `ArrayBuffer` hoặc `Blob` chỉ để bắt đầu phát. Streaming playback và file download là hai use case khác nhau.
9. Không tự động xóa dữ liệu OPFS/IndexedDB cũ của người dùng. Phải giữ nguyên và đưa ra trạng thái tương thích/di trú an toàn.
10. Không thêm dependency lớn nếu browser-native APIs và thư viện hiện có đáp ứng. Mọi dependency mới phải có lý do, đánh giá bundle size, license và khả năng chạy trên Android Chrome.

### 0.2 Quy trình làm việc

- Kiểm tra `git status`, branch và commit hiện tại; không ghi đè thay đổi chưa commit của người dùng.
- Chụp baseline bằng `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build` (bỏ qua lệnh nào không tồn tại và ghi rõ).
- Đọc `package.json`, `README.md`, `/docs`, ADR, module YouTube, downloader, music/playback, player UI, OPFS, IndexedDB và các test.
- Đọc repo OpenTubeX ở branch `development` tại thời điểm thực hiện; không giả định cấu trúc source hoặc dependencies đã giữ nguyên như ngày nghiên cứu trong tài liệu này.
- Viết `docs/reviews/opentubex-architecture-audit.md` tóm tắt các phát hiện thực tế, đường dẫn file và khác biệt giữa desktop/Android/web.
- Sau đó mới triển khai các phase bên dưới. Nếu code thực tế khác mô tả, ưu tiên code thực tế, cập nhật tài liệu và không đoán đường dẫn.
- Cuối cùng chạy toàn bộ kiểm tra, sửa regression do thay đổi gây ra và ghi kết quả vào `docs/reviews/opentubex-implementation-report.md`.

---

## 1. Mục tiêu sản phẩm và phạm vi

TM-Youtube là PWA Next.js, không phải Electron desktop app. Mục tiêu của lần nâng cấp này:

- Giảm tối đa băng thông đi qua hạ tầng của chủ app: media được phát trực tiếp từ origin tới trình duyệt/người dùng khi origin cho phép.
- Không cần server riêng để proxy audio/video.
- Bắt đầu phát nhanh: dùng browser media streaming/range requests và chỉ tải buffer cần thiết để phát; không chờ tải toàn bộ file.
- Có trải nghiệm player thống nhất: một bộ UI, queue và state chung nhưng có thể có nhiều media adapter/element phía dưới.
- Chạy tốt trên Android Chrome/PWA, desktop Chrome/Edge/Firefox và Safari trong giới hạn hỗ trợ của từng browser.
- Không làm YouTube player giả lập bằng `<audio>`/`<video>` riêng. YouTube vẫn được phát trong player chính thức.
- Dành khả năng audio-only streaming cho các nguồn audio hợp pháp/được cấp quyền như direct audio URL, podcast/RSS enclosure, HLS audio manifest do publisher cung cấp, file người dùng và nguồn third-party có điều khoản cho phép.

### 1.1 Ngoài phạm vi

- Không viết lại app sang Vue/Electron/Capacitor.
- Không xây backend extractor hay media proxy.
- Không làm browser extension để vượt CORS hoặc lấy stream YouTube.
- Không xây hệ thống tải/caching YouTube video/audio.
- Không cam kết background audio cho YouTube qua PWA.
- Không bảo đảm service worker có thể giữ audio/download process chạy khi Android đóng tab hoặc kill PWA.

---

## 2. Kết quả nghiên cứu OpenTubeX — điều cần học và điều không thể bê nguyên

### 2.1 Repository và công nghệ đã xác minh

Repository tham khảo: <https://github.com/OpenTubeX/OpenTubeX>

Tại thời điểm nghiên cứu, repository có default branch `development`, package version `0.38.5`, license khai báo `AGPL-3.0-or-later`. `package.json` khai báo các nhóm công nghệ chính:

| Nhóm | Công nghệ thấy trong manifest | Ý nghĩa khi tham khảo |
|---|---|---|
| UI | Vue 3, Vuex, Vue Router, Vue I18n | App có state/navigation rõ ràng; không thể bê component trực tiếp sang React |
| Desktop | Electron | Desktop có runtime Node/native khác trình duyệt thuần |
| Mobile | Capacitor 9 và native plugins | Native app có quyền/capability khác PWA browser |
| Bundling | Rspack | Build nhiều target: desktop, web, Capacitor/mobile |
| YouTube client | `youtubei.js`, `bgutils-js`, `googlevideo` | Phục vụ client/extractor nội bộ của OpenTubeX; không phải YouTube Official API |
| Playback | Shaka Player | Media player cho những media source phù hợp; không biến trang YouTube thành HLS manifest |
| Local data | SQLite WASM, NeDB và browser storage | Tư duy local-first và lưu trữ theo platform |
| Other media | yt-dlp (external/runtime theo platform) | Web app không có cùng khả năng yt-dlp như desktop/Android |

Không copy nguyên bộ dependency này vào TM-Youtube. Đặc biệt không thêm `youtubei.js`, `bgutils-js`, `googlevideo` để tái tạo extractor YouTube.

### 2.2 OpenTubeX có nhiều runtime khác nhau

Điểm quan trọng nhất: OpenTubeX desktop/Android và OpenTubeX web không có cùng năng lực.

| Chế độ | Cách OpenTubeX hoạt động theo tài liệu công khai | Bài học cho TM-Youtube |
|---|---|---|
| Desktop app | Built-in extractor request trực tiếp tới YouTube; có thể chọn Local API, Invidious hoặc Yattee Server; yt-dlp là tùy chọn stream extraction trên desktop | Runtime desktop có khả năng khác browser; không so sánh trực tiếp với Next.js PWA |
| Android app | Có built-in extractor; tài liệu nêu stream extraction Built-in/yt-dlp; có capability mobile/native và background playback | PWA không tự động có tất cả capability native của Android app |
| Web demo / self-host web | Browser không được phép đọc trực tiếp response YouTube theo cách mà desktop app làm; web Local API không có sẵn nếu chỉ chạy website | CORS/browser security không biến mất khi dùng JS/WASM |
| Web + OpenTubeX Local API browser extension | Extension được cài trên từng browser để web app gọi Local API trực tiếp từ browser của người dùng | Đây là extension cài riêng, không phải chức năng tự có trong PWA |
| Web + Invidious | Metadata/requests đi qua Invidious; proxy video qua Invidious có thể bật/tắt | Là server-side option; không đáp ứng mục tiêu không dùng server media |
| Web + Yattee Server | Backend riêng xử lý metadata/extraction và có thể relay stream | Không phải đường đi phù hợp nếu không muốn server xử lý media |

Các tài liệu OpenTubeX được kiểm tra:

- README – How does it work: <https://github.com/OpenTubeX/OpenTubeX/blob/development/README.md>
- Self-hosting web app: <https://opentubex.org/docs/self-hosting/>
- Content providers: <https://opentubex.org/docs/providers/>
- Feature list: <https://opentubex.org/extra-features/>
- package.json: <https://github.com/OpenTubeX/OpenTubeX/blob/development/package.json>

### 2.3 Phân biệt Local API browser extension với extension redirect

OpenTubeX nói đến hai loại extension khác nhau:

- **Local API extension:** extension do OpenTubeX cung cấp để web app có thể gửi request và đọc response YouTube trong browser. Mỗi browser truy cập web app cần cài extension. Đây là giải pháp dùng quyền browser extension, không phải giải pháp pure PWA.
- **LibRedirect / RedirectTube:** extension redirect link YouTube sang ứng dụng OpenTubeX; nó không phải extractor engine của TM-Youtube.

Không được mô tả hai loại extension này như thể chúng có cùng chức năng.

### 2.4 Web version có các giới hạn cụ thể

Tài liệu OpenTubeX ghi rõ:

- Web app có thể self-host cùng Invidious hoặc không có Invidious.
- Không có Local API khi chỉ chạy web page mà thiếu Local API extension.
- Local API extension giúp web app request trực tiếp tới YouTube từ browser user's IP.
- Stream extraction method `yt-dlp` không có trong web demo.
- Downloads cần app cài đặt; web app không cung cấp cùng download capability như desktop/Android.

Vì vậy không được lấy kết quả test OpenTubeX trên Android/Desktop rồi kết luận rằng một Next.js PWA thuần browser có thể dùng cùng extractor/client-side network flow.

### 2.5 Các UX/architecture concept đáng tham khảo

Hãy nghiên cứu và tái triển khai bằng React, không bê nguyên source Vue:

- Một player controller và player state nhất quán cho toàn app.
- Media/provider được tách khỏi subscription/library/local data.
- Provider metadata và stream/playback method là hai khái niệm riêng.
- Có thể có playback settings theo nguồn/track, queue, playlist, playback speed, sleep timer, mini-player, Media Session.
- Tách logic xử lý source khỏi UI; fallback có trạng thái rõ ràng thay vì đổi nguồn âm thầm.
- Platform feature flags: Android native, desktop, browser PWA, iOS Safari.
- Audio-only UI mode cho media audio thực sự có audio source riêng được quyền phát. Không được biến nút Hide Video thành lời hứa rằng video network payload đã dừng tải.

OpenTubeX mô tả “Hide Video” là che/ẩn hình ảnh trong khi video vẫn tiếp tục phát; tính năng “Switch to audio formats” là lựa chọn khác trên mobile app. Không nên đánh đồng hai tính năng này.

---

## 3. Audit hiện trạng TM-Youtube đã xác minh

Repository: <https://github.com/tuanmjnh/tm-youtube>

Đây là baseline đã thấy trong `main` ở lần nghiên cứu này. Coding agent phải kiểm tra lại branch/HEAD vì code có thể thay đổi sau ngày 09/12/2026.

### 3.1 Stack hiện tại

`package.json` hiện khai báo:

- Next.js 15, React 19, TypeScript.
- Tailwind CSS v4, Radix UI, Lucide.
- Zustand, TanStack Query, Zod.
- Dexie/IndexedDB và OPFS storage.
- `hls.js`.
- `@project516/yt-dlp-wasm`.

Không chuyển app sang Vue/Capacitor/Electron. Không cài thêm Shaka Player trừ khi audit chứng minh thật sự cần DASH/DRM-capable playback cho một nguồn được phép (không phải để phát YouTube extracted URL).

### 3.2 YouTube watch hiện tại

`app/youtube/watch/[videoId]/page.tsx` hiện:

- Lấy metadata qua `/api/youtube/video/[videoId]`.
- Lấy related video qua `/api/youtube/search`.
- Render visible YouTube iframe qua `youtubeEmbedUrl(...)`.
- Ghi watch history local và hỗ trợ bookmark.

Giữ nguyên mô hình official embedded player này. Không thay iframe bằng Shaka/HLS.js/HTMLAudio/HTMLVideo với URL do extractor YouTube trả về.

### 3.3 Listen/extraction hiện tại

`modules/youtube/services/youtubeLibraryService.ts` hiện có `listenToYouTubeVideo()`:

1. Kiểm tra cache track trong IndexedDB/OPFS.
2. Gọi `extractMediaInBrowser(videoUrl)`.
3. Chọn audio format.
4. Gọi `downloadInBrowser(videoUrl, formatId)`.
5. Nhận toàn bộ `file.data` dưới dạng Uint8Array.
6. Ghi toàn bộ buffer vào OPFS.
7. Đưa track vào global audio player.

Đây là **download-then-play**, không phải streaming-first. Có nguy cơ tiêu tốn RAM và thời gian chờ lớn, đặc biệt với video dài.

`modules/downloader/extractors/ytDlpClient.ts` hiện:

- Lazy-load `yt-dlp-wasm` runtime qua `/vendor/yt-dlp-wasm/src/browser.mjs`.
- Cần browser hỗ trợ JSPI theo feature detection.
- Tạo engine với `corsProxy` mặc định từ `/api/ytdlp-proxy` hoặc URL cấu hình.
- Phương thức `downloadInBrowser()` trả về dữ liệu file đầy đủ.

Lưu ý: dù phần WASM chạy client, CORS proxy hiện có nghĩa là request không hoàn toàn độc lập với server/proxy. Đây không phải client-side direct-only architecture.

### 3.4 Audio player hiện tại

`components/media/global-audio-player.tsx` và `modules/music/playback/audioPlaybackService.ts` cung cấp global UI, queue, transport controls, `HTMLAudioElement`, Media Session API và playback state.

Đây là nền tảng cần giữ lại và nâng cấp thành một unified player controller cho các nguồn được phép.

### 3.5 HLS adapter hiện tại

`modules/video/playback/hlsVideoAdapter.ts`:

- Có kiểm tra `isYouTubeUrl()` và từ chối YouTube URL trong standalone adapter.
- Lazy import `hls.js` khi source HLS được mở.
- Nhận `options.src` và `options.isHls`.

Giữ hàng rào YouTube này. Bổ sung validation để không truyền HTML page URL vào `hls.loadSource()`. HLS.js yêu cầu manifest HLS, không phải URL trang watch YouTube.

### 3.6 Documentation conflict cần xử lý

Trong repository hiện có các mô tả không đồng nhất:

- `docs/TM-Media-PWA-Architecture-v1.md` mô tả YouTube official IFrame playback only, không extraction/audio isolation/download/background playback.
- `docs/decisions/003-youtube-client-side-listening.md` ghi quyết định ngược lại và chấp nhận policy risk cho in-browser YouTube extraction.
- `modules/youtube/services/youtubeLibraryService.ts` hiện triển khai Listen bằng yt-dlp-wasm.
- `docs/decisions/002-youtube-audio-extraction-tradeoff.md` cũng cần được đọc toàn bộ vì có lịch sử quyết định chồng lấn.

Không xóa ADR cũ. Tạo ADR mới, ví dụ `docs/decisions/004-youtube-official-player-and-client-media-boundaries.md`, để xác lập ranh giới thống nhất theo phần 4 của tài liệu này; đánh dấu ADR bị supersede rõ ràng. Cập nhật README và architecture docs cho khớp code sau khi hoàn tất.

---

## 4. Kiến trúc mục tiêu

### 4.1 Một Player UI, nhiều Playback Adapter

Không cố ép mọi nguồn vào cùng một HTML element. Hãy xây một trải nghiệm điều khiển thống nhất, còn mỗi loại nguồn dùng adapter phù hợp.

```text
React App / Routes
       |
       v
Unified Player UI
       |
       v
Playback Controller (Zustand)
       |
       +---- YouTube Embedded Adapter
       |         `-- Official YouTube IFrame Player
       |
       +---- Direct Audio Adapter
       |         `-- HTMLAudioElement
       |
       +---- HLS Audio Adapter
       |         `-- HTMLAudioElement + hls.js (valid permitted HLS audio manifest)
       |
       +---- Direct Video Adapter
       |         `-- HTMLVideoElement
       |
       +---- HLS Video Adapter
                 `-- HTMLVideoElement + hls.js (valid permitted HLS manifest)

Media metadata / queue / preferences -> Dexie (IndexedDB)
Local files / permitted downloads       -> OPFS
Media bytes                             -> origin -> browser directly
```

Player UI có thể chia sẻ play/pause/seek/volume/queue/repeat/shuffle/timeline, nhưng controller phải nhận biết capability của adapter. Ví dụ YouTube IFrame adapter không cung cấp y hệt các capability của local audio adapter.

### 4.2 Provider contract

Tạo type/contract có kiểm soát, ví dụ:

- `MediaProviderId`: `youtube-embed`, `direct-audio`, `hls-audio`, `direct-video`, `hls-video`, `local-file`, `podcast`.
- `MediaSourceKind`: `embed`, `direct`, `hls`, `local`.
- `MediaCapabilities`: `canSeek`, `canChangeRate`, `canSetVolume`, `supportsBackground`, `supportsMediaSession`, `supportsQueue`, `isExternalPlayer`.
- `PlaybackStatus`: `idle`, `loading`, `ready`, `playing`, `paused`, `buffering`, `ended`, `error`.
- `PlaybackError`: error code ổn định, display message, retryability, provider id.

Không đưa raw YouTube stream URL hoặc `rights: unknown` track vào contract này. YouTube video card/watch page chỉ đưa `videoId` và metadata cần thiết cho official iframe.

### 4.3 Source resolution tách khỏi playback

`resolveMediaSource()` chỉ được gọi cho các provider được đăng ký và policy-approved. Output cần có:

- `sourceUrl` nếu provider cho phép direct media URL.
- `mimeType` nếu đã biết.
- `sourceKind`.
- `requiresHls`.
- `duration` nếu publisher cung cấp.
- `providerId`.
- `capabilities`.

Không biến một URL trang web thành media URL bằng cách đoán extension. Kiểm tra `Content-Type`, response headers, manifest signature và provider contract.

### 4.4 Không có media proxy mặc định

- Media bytes không được đi qua Next.js Route Handler, Vercel Function, Cloudflare Worker của TM-Youtube hay Cloudflare proxy do app sở hữu.
- Metadata requests và API key protection có thể tiếp tục dùng Next.js API Routes/Route Handlers. Đây là request metadata, không phải relay media.
- Nếu nguồn chỉ cho phép truy cập qua server proxy, hiển thị “source not directly playable in this browser” thay vì âm thầm proxy.
- Không dùng public CORS proxy tùy tiện; không gửi private cookies, tokens hoặc signed headers tới proxy không kiểm soát.

---

## 5. Chiến lược playback theo nguồn

| Nguồn | Playback engine | Media đi qua server TM-Youtube? | Hướng triển khai |
|---|---|---:|---|
| YouTube video | Official IFrame Player API | Không | Giữ visible iframe, metadata có thể lấy qua API hiện tại |
| Direct MP3/AAC/OGG/MP4 audio | Native `<audio>` | Không | Stream thẳng URL từ origin; không download full file trước |
| Podcast/RSS enclosure | Native `<audio>` | Không | RSS metadata + enclosure direct URL; kiểm tra publisher terms |
| Public/authorized HLS audio | `<audio>` + hls.js nếu cần MSE; native HLS khi browser hỗ trợ | Không | Chỉ nhận `.m3u8` manifest HLS hợp lệ, có audio media rendition |
| Public/authorized HLS video | `<video>` + hls.js hoặc native HLS | Không | Chỉ nhận HLS manifest hợp lệ |
| Local audio/video | Native `<audio>`/`<video>` + OPFS/File | Không | Local file access, không cần network |
| YouTube audio-only qua custom stream | **Không triển khai** | — | Không dùng extractor / không tách audio từ YouTube |

### 5.1 Direct audio — streaming-first

Với URL audio trực tiếp và được phép phát:

- Dùng `HTMLAudioElement` với `src` trực tiếp.
- Dùng `preload="metadata"` mặc định hoặc `none` trước khi user bấm Play, tùy route/performance test.
- Không gọi `fetch(url).arrayBuffer()` để lấy toàn bộ file trước khi phát.
- Không tạo Blob URL cho remote media nếu chỉ cần phát trực tiếp.
- Ưu tiên HTTP Range support tại origin để seek hiệu quả. Nếu server không hỗ trợ range, playback có thể vẫn hoạt động nhưng seek/startup có thể kém.
- Đọc metadata duration qua browser media events, không tự parse toàn bộ file.
- Nếu media không phát được, log thông tin an toàn: origin host, status/error type, MIME type nếu có; không ghi signed URL hoặc token đầy đủ.
- CORS: playback qua native media element khác với JavaScript `fetch()` đọc bytes. Không bật `crossOrigin` trừ khi feature cần đọc dữ liệu media/canvas hoặc cơ chế playback cụ thể yêu cầu; nếu dùng MSE/hls.js, origin phải cho phép cross-origin requests theo chuẩn browser.

### 5.2 HLS audio/video — chỉ manifest thực sự hợp lệ

- HLS.js nhận URL manifest `.m3u8` hoặc media playlist hợp lệ từ publisher/source cho phép.
- Không truyền `https://www.youtube.com/watch?v=...` vào `hls.loadSource()`.
- Khi parse manifest thất bại, ghi nhận `manifestLoadError`, HTTP status, request URL host và CORS diagnostics; không đề nghị người dùng cài extension CORS cho production.
- Audio-only HLS chỉ khả thi khi stream/publisher cung cấp audio-only playlist hoặc master manifest có audio rendition riêng và player có thể chọn rendition đó.
- Nếu manifest chỉ trỏ tới muxed A/V segments, không tuyên bố có thể loại bỏ video bytes chỉ bằng cách ẩn `<video>`.
- Lazy-load `hls.js` khi user mở nguồn HLS. Hủy HLS instance khi đổi source/unmount để giải phóng network/worker.
- Bật auto-quality mặc định; giới hạn back buffer hợp lý; không preload hàng loạt manifest không cần thiết.

### 5.3 YouTube — official embed only

- Giữ `/youtube/watch/[videoId]` với visible YouTube iframe.
- Lazy mount iframe khi watch page cần thiết; không mount IFrame API toàn app.
- Giữ các controls mà YouTube cho phép; không che quảng cáo, thay player surface hay phát riêng audio track.
- Không mount YouTube iframe ẩn để làm background audio.
- Không expose custom audio-only switch cho YouTube video.
- Nút “Listen” nếu hiện đang dùng `listenToYouTubeVideo()` phải được gỡ khỏi UI hoặc chuyển thành link mở YouTube Music chính thức. Không âm thầm biến nó thành custom audio playback.
- YouTube Data API metadata cache phải tuân theo thời hạn lưu trữ/refresh policy hiện hành của YouTube API Services.

---

## 6. Player controller và UI implementation

### 6.1 Mục tiêu UI

Giữ global player hiện có cho các nguồn audio được phép, đồng thời có controller adapter cho video/embed:

- Mini-player dock.
- Full-screen / mobile now-playing sheet.
- Play/pause, previous/next, seek, volume, mute.
- Queue, repeat, shuffle.
- Playback speed khi adapter hỗ trợ.
- Artwork/title/artist/channel và source badge.
- Media Session metadata/actions cho các adapter và browser hỗ trợ.
- Loading/buffering/error states rõ ràng.

### 6.2 Không giả định tất cả adapter hỗ trợ cùng tính năng

Ví dụ:

- `direct-audio`: queue, seek, volume, rate, media session có thể được hỗ trợ.
- `hls-audio`: phần lớn controls audio; quality selection có thể không cần thiết khi chỉ audio.
- `youtube-embed`: control theo khả năng IFrame API; không đưa nó vào queue Audio library nếu việc đó yêu cầu custom playback.
- `local-file`: phụ thuộc định dạng/browser codec.

UI phải render/disable control dựa trên `MediaCapabilities`, không để nút hoạt động giả.

### 6.3 Player state lifecycle

Phải xử lý các trường hợp:

- User đổi track nhanh khi source cũ chưa load xong.
- Adapter cũ bị destroy trước khi adapter mới mount.
- `AbortController` hủy metadata/source lookup không còn cần thiết.
- Race condition từ `loadedmetadata`, `canplay`, `playing`, `pause`, `ended`, `error`.
- Autoplay bị browser chặn: giữ trạng thái paused, thông báo “Tap Play”. Không lặp retry tự động.
- Component unmount khi đổi route nhưng audio được phép tiếp tục trong global app shell.
- Browser tab chuyển background/foreground và Media Session state đồng bộ.

---

## 7. PWA, Android và client-side performance

### 7.1 Media không chạy qua Next.js server

Network request cho media phải xuất phát từ browser trực tiếp tới origin source. Dùng DevTools/Playwright network assertion để kiểm chứng host media không phải domain TM-Youtube.

### 7.2 Giảm tải dữ liệu

- Không preload tất cả audio/video trong feed.
- Thumbnail dùng kích thước responsive và lazy loading.
- Chỉ tải iframe YouTube khi trang xem được mở.
- Với direct audio, khởi tạo metadata khi user mở item; bắt đầu tải media khi user bấm Play hoặc autoplay được browser cho phép trong ngữ cảnh user gesture.
- Hủy request/preload khi user bỏ qua item.
- Không tải full audio về OPFS trước khi bắt đầu phát.
- OPFS chỉ phục vụ file người dùng hoặc download hợp lệ; download manager dùng streaming writer theo chunk khi provider và browser hỗ trợ.
- Chỉ tải thư viện HLS/player theo demand.
- Không khởi tạo Pyodide/FFmpeg/yt-dlp-WASM khi mở trang YouTube hoặc khi chỉ nghe direct audio.

### 7.3 Background audio và Media Session

- Media Session API cung cấp metadata và nút điều khiển hệ điều hành; không bảo đảm JavaScript sống mãi khi app bị hệ điều hành kill.
- Native `<audio>` có thể tiếp tục phát trong background trên một số browser/platform nếu source và chính sách playback cho phép.
- Không tuyên bố background playback đảm bảo trên mọi Android/iOS PWA.
- Không dùng Service Worker làm audio playback engine.
- YouTube playback không được đưa vào global hidden audio player.

### 7.4 CORS và lỗi response code 0

Lỗi như:

```text
Cannot load https://www.youtube.com/watch?v=...
HTTP response code: 0
manifestLoadError
```

thường xuất hiện khi HLS.js đang cố tải URL không phải HLS manifest, hoặc browser không thể expose response do CORS/network/redirect/blocked request. Đối với URL `watch?v=`, nguyên nhân cốt lõi là sai loại nguồn: đó là trang HTML, không phải `.m3u8` manifest.

Hãy cải thiện chẩn đoán lỗi để phân biệt:

- `INVALID_MEDIA_URL` — URL là page URL, không phải media source.
- `INVALID_HLS_MANIFEST` — response không phải HLS manifest.
- `CORS_BLOCKED` — browser không thể đọc resource qua MSE/fetch do CORS.
- `HTTP_ERROR` — status hợp lệ nhưng server trả lỗi.
- `UNSUPPORTED_MEDIA` — codec/container không hỗ trợ.
- `SOURCE_EXPIRED` — URL có thời hạn đã hết hạn, nếu provider cung cấp dấu hiệu rõ ràng.

Không khuyên cài CORS extension để chữa production. Nếu người dùng tự kiểm thử nguồn của chính họ, chỉ mô tả extension như một công cụ debug tạm thời có rủi ro, không phải điều kiện vận hành.

---

## 8. Cấu trúc module mong muốn

Coding agent phải kiểm tra convention hiện có trước khi tạo folder. Có thể hướng tới cấu trúc tương đương sau, nhưng không nhân bản folder nếu repo đã có module tương ứng:

```text
modules/
  playback/
    domain/
      playback-types.ts
      playback-capabilities.ts
      playback-errors.ts
    application/
      playback-controller.ts
      playback-coordinator.ts
    adapters/
      youtube-iframe-adapter.ts
      direct-audio-adapter.ts
      hls-audio-adapter.ts
      direct-video-adapter.ts
      hls-video-adapter.ts
      local-media-adapter.ts
    hooks/
      use-playback-state.ts
      use-media-session.ts
    components/
      unified-player-shell.tsx
      player-mini-dock.tsx
      player-now-playing.tsx
      player-controls.tsx
  youtube/
    ... existing discovery + official embed logic ...
  music/
    ... allowed audio sources, playlists, queue ...
  downloader/
    policies/
    providers/
    transfers/
```

Quy ước:

- Domain contracts không import React/DOM.
- Adapters là client-only, có thể dùng dynamic import.
- Không tạo singleton `Audio()` ở module scope nếu gây lỗi SSR. Khởi tạo trong client lifecycle hoặc client-only service an toàn.
- Một adapter phải có `mount`, `load`, `play`, `pause`, `seek`, `setVolume`, `setPlaybackRate`, `getSnapshot`, `destroy` hoặc subset rõ ràng theo capability.
- Mỗi async load phải có generation token/abort để source cũ không cập nhật state của source mới.
- Không trả credential/header nhạy cảm qua logs.

---

## 9. Kế hoạch triển khai theo phase

### Phase 0 — Baseline audit

1. Kiểm tra current branch, HEAD SHA và working tree.
2. Chạy baseline checks.
3. Đọc các file hiện có:
   - `package.json`, `README.md`.
   - `app/youtube/watch/[videoId]/page.tsx`.
   - `modules/youtube/services/youtubeLibraryService.ts`.
   - `modules/downloader/extractors/ytDlpClient.ts`.
   - `modules/video/playback/hlsVideoAdapter.ts`.
   - `components/media/global-audio-player.tsx`.
   - `modules/music/playback/audioPlaybackService.ts`.
   - `modules/youtube/policies/youtubePolicyGuard.ts`.
   - `storage/db`, `storage/opfs`, `stores/player-store`.
   - ADR 001/002/003 và architecture docs.
4. Đọc OpenTubeX README, package.json, providers docs, self-host docs, feature list. Không copy source.
5. Tạo `docs/reviews/opentubex-architecture-audit.md` với:
   - platform matrix (desktop/android/web),
   - UI/state/player architecture,
   - provider architecture,
   - web CORS constraints,
   - những ý tưởng có thể áp dụng,
   - những phần không thể dùng trong PWA thuần.

**Exit criteria:** Có audit dựa trên file thật và baseline check report. Chưa xóa code.

### Phase 1 — Chuẩn hóa boundary và tài liệu

1. Tạo ADR mới khẳng định YouTube official IFrame playback only.
2. Đánh dấu ADR 003 là superseded; giữ lại như historical decision và thêm link tới ADR mới.
3. Cập nhật architecture doc, README, scope docs để không còn vừa ghi official-only vừa ghi Listen via yt-dlp.
4. Cập nhật policy guard tests để mọi YouTube host family bị loại khỏi generic downloader/audio library.
5. Không tự động xóa track/file OPFS cũ. Track có `sourceProviderId: 'youtube'` hoặc metadata biểu thị YouTube cần được đánh dấu legacy/restricted, không phát qua generic audio engine; tạo hướng dẫn xử lý thủ công hoặc trạng thái legacy trong Library.

**Exit criteria:** Tài liệu và tests mô tả cùng một policy boundary; không có YouTube URL đi vào downloader hoặc audio adapter.

### Phase 2 — Unified playback controller

1. Audit `audioPlaybackService` và `player-store`.
2. Refactor thành controller điều phối adapter, không buộc phải thay toàn bộ UI.
3. Giữ global audio controls hiện tại cho audio hợp lệ.
4. Dùng capability-based control rendering.
5. Có loading/error/cancel/cleanup rõ ràng.
6. Không đổi YouTube watch page khỏi official IFrame.
7. Thêm integration tests cho source switching, race conditions, queue và cleanup.

**Exit criteria:** Direct audio và local audio hoạt động qua controller mới; YouTube iframe vẫn độc lập và không bị đưa vào audio queue.

### Phase 3 — Streaming-first direct audio

1. Xây `DirectAudioAdapter` dựa trên native `HTMLAudioElement`.
2. Input phải là direct media URL từ provider đã approve; không chấp nhận YouTube page URL.
3. Không tải full file bằng `fetch().arrayBuffer()` trước Play.
4. `preload` có cấu hình, mặc định conservative cho feed; item được user mở có thể load metadata.
5. Hỗ trợ metadata, progress, duration, seek, volume, playback rate nếu browser hỗ trợ.
6. Media Session chỉ đăng ký khi có active track; clean up handlers/state đúng lúc.
7. Test URL có/không hỗ trợ HTTP Range; test mobile/desktop Chrome.

**Exit criteria:** Direct audio bắt đầu play trước khi toàn bộ file tải xong; network media được tải từ origin trực tiếp; không có full-file buffer trong code path playback.

### Phase 4 — HLS adapter fix & audio rendition

1. Xác định nguồn HLS hợp lệ trong test fixture (self-owned/test media/publisher authorized).
2. Bổ sung `isValidHlsSource`/provider resolver; reject YouTube watch page URL và URL HTML.
3. `hls.js` chỉ import on-demand.
4. Dùng HLS audio playlist hoặc master manifest có audio rendition riêng cho HLS audio adapter.
5. Video manifest attach vào `<video>`; audio-only manifest attach vào `<audio>`.
6. Implement teardown (`hls.destroy()`), abort và retry an toàn.
7. Bổ sung error mapper cho manifest/CORS/network/unsupported media.
8. Không cài `video.js` hoặc `shaka-player` nếu hls.js + native element đủ dùng.

**Exit criteria:** Test manifest hợp lệ chạy; URL YouTube watch bị reject trước network; lỗi CORS được báo đúng và không đề nghị extension như yêu cầu production.

### Phase 5 — UX & mobile PWA performance

1. Kiểm tra global player mini/full UI và responsive layout.
2. Bổ sung source badge: YouTube Embed / Direct Audio / HLS Audio / Local File / Podcast.
3. Bổ sung buffering spinner, retry, source unavailable, unsupported format.
4. Feed không preload media.
5. Tối ưu thumbnail và iframe lazy mounting.
6. Kiểm thử Android Chrome PWA: background/foreground, lock screen Media Session, audio focus, route navigation, memory usage.
7. Kiểm thử iOS Safari riêng; không tuyên bố mọi feature đồng nhất với Android.

**Exit criteria:** UI không báo audio-only khi đang chỉ hide video; thao tác Play rõ ràng; không tạo request media không cần thiết.

### Phase 6 — Cleanup, tests và release report

1. Loại bỏ hoặc vô hiệu hóa YouTube Listen extraction path khỏi UI và runtime.
2. Không xóa thư viện WASM nếu downloader vẫn sử dụng cho các nguồn non-YouTube được phép. Chỉ gỡ nếu kiểm tra usage toàn repo xác nhận không còn dùng.
3. Kiểm tra `/api/ytdlp-proxy` chỉ còn dùng cho provider được phép và vẫn có SSRF controls; không để YouTube đi qua proxy.
4. Cập nhật `.env.example` và README, bỏ biến không còn dùng nếu an toàn.
5. Chạy tests và add tests cho policy regression.
6. Tạo `docs/reviews/opentubex-implementation-report.md` gồm changed files, decisions, tests, known limitations và manual test steps.

---

## 10. Test plan và acceptance criteria

### 10.1 Policy tests

- YouTube URL formats (`youtube.com/watch`, `youtu.be`, `/shorts/`, `/embed/`, `music.youtube.com`) bị chặn khỏi generic downloader.
- YouTube ID/URL không thể tạo `TrackRecord` trong Audio library.
- YouTube URL bị reject bởi DirectAudioAdapter/HLS adapters.
- Watch page render official IFrame Player.
- Không có YouTube audio extraction path được gọi từ component/card action.

### 10.2 Direct audio streaming tests

- Mock source có `audio/mpeg` hoặc `audio/mp4` phát được.
- Khi click Play, browser media element load direct URL, không đọc full response vào arraybuffer.
- Track có thể pause/resume/seek và next/previous queue.
- `loadedmetadata`, `canplay`, `playing`, `waiting`, `timeupdate`, `ended`, `error` cập nhật state chính xác.
- Khi chuyển track liên tục, source cũ không ghi đè state mới.
- Khi URL hết hạn hoặc server trả 403/404, UI hiện lỗi thân thiện.

### 10.3 HLS tests

- Valid `.m3u8` fixture với audio-only rendition được phát bằng audio adapter.
- Valid HLS A/V manifest được phát bằng video adapter.
- HTML watch page hoặc JSON endpoint không bị gửi vào `hls.loadSource()`.
- Manifest fetch failure/CORS error map thành lỗi chẩn đoán phù hợp.
- `destroy()` cleanup worker, event listeners và media source.

### 10.4 Performance tests

- Opening YouTube feed không tải HLS.js, yt-dlp-wasm, Pyodide hoặc FFmpeg.
- Opening watch page chỉ mount official iframe ở thời điểm cần thiết.
- Opening direct audio page không download full media trước thao tác Play.
- Direct media network destination là host nguồn, không phải host TM-Youtube.
- OPFS chỉ nhận bytes trong luồng download/local cache được phép, không phải prerequisite để phát direct audio.
- Mobile memory không tăng tuyến tính theo tổng kích thước file được phát.

### 10.5 Lệnh kiểm tra

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

Nếu một lệnh thất bại do lỗi baseline trước khi sửa, ghi rõ và phân biệt với regression mới. Không báo “all tests passed” nếu chưa chạy thực tế.

---

## 11. Quyết định dependency

| Dependency | Quyết định |
|---|---|
| `hls.js` | Giữ lại, dùng đúng mục đích HLS manifest được phép |
| Native `HTMLAudioElement` | Engine mặc định cho direct audio |
| Native `HTMLVideoElement` | Engine mặc định cho direct video |
| `@project516/yt-dlp-wasm` | Chỉ giữ cho provider non-YouTube nếu có use case/terms phù hợp; không gọi cho YouTube |
| Pyodide / FFmpeg WASM | Không load trong playback path; chỉ tải on-demand cho tác vụ download/processing được phép |
| `youtubei.js` | Không thêm vào TM-Youtube để thay YouTube Official API hoặc trích xuất stream |
| `bgutils-js` / `googlevideo` | Không thêm để mô phỏng extractor YouTube |
| `shaka-player` | Chưa thêm; chỉ đánh giá cho các nguồn DASH/HLS được phép nếu yêu cầu thực tế cần |
| `video.js` | Không bắt buộc; native elements + existing hls.js đủ cho scope hiện tại |
| Browser extension | Không phải dependency của PWA; không xây extension để bypass YouTube CORS/policy |

Trước khi thêm hoặc nâng version dependency:

- Xem release chính thức và compatibility matrix.
- Kiểm tra bundle size và dynamic import.
- Kiểm tra license.
- Đảm bảo hỗ trợ React 19/Next.js hiện tại và Android Chrome.
- Commit lockfile theo package manager của repository.

---

## 12. License và sử dụng mã nguồn OpenTubeX

OpenTubeX khai báo AGPL-3.0-or-later. Tài liệu này cho phép học kiến trúc, behavior và UX patterns, nhưng không cho phép copy source code rồi phân phối mà không xem xét nghĩa vụ license.

- Không sao chép file source OpenTubeX vào TM-Youtube.
- Không copy/paste extractor/player implementation.
- Nếu cần tái sử dụng bất kỳ đoạn code nào, phải xác định file nguồn, copyright header, license obligations và thông qua review trước.
- Ưu tiên tự triển khai lại contract/architecture bằng React/TypeScript dựa trên yêu cầu chức năng.
- Ghi link repository và ngày tham khảo trong audit report.

---

## 13. Deliverables bắt buộc

Khi hoàn thành, repository phải có:

1. `docs/reviews/opentubex-architecture-audit.md` — audit chi tiết OpenTubeX vs TM-Youtube.
2. `docs/decisions/004-youtube-official-player-and-client-media-boundaries.md` — ADR mới, supersede ADR có xung đột.
3. Cải tiến playback controller/adapters theo cấu trúc repo thực tế.
4. Direct audio streaming-first cho nguồn non-YouTube được phép.
5. HLS validation + audio rendition playback cho test/source được phép.
6. Tests ngăn YouTube URL đi vào extraction/downloader/custom audio player.
7. README và architecture docs đồng bộ.
8. `docs/reviews/opentubex-implementation-report.md` — báo cáo triển khai, test results và manual test matrix.

### 13.1 Không được coi là hoàn thành nếu

- Chỉ thay HLS.js bằng Shaka/Video.js nhưng vẫn đưa YouTube watch URL vào media player.
- Chỉ xóa nút Listen nhưng để callable extraction route/service trong UI path mà không policy-gate.
- Audio adapter vẫn tải toàn bộ file trước khi Play.
- Media bytes vẫn đi qua Next.js server proxy trong path mặc định.
- Không test Android Chrome PWA.
- Documentation vẫn có mâu thuẫn giữa official player boundary và YouTube Listen extraction.

---

## 14. Prompt thực thi dành cho coding agent

> Bạn là senior full-stack engineer được giao nâng cấp repository TM-Youtube. Đọc toàn bộ `TM-Youtube-OpenTubeX-Client-First-Implementation-Spec-v1.md` và audit repository trước khi code. Nghiên cứu OpenTubeX chỉ như tài liệu tham khảo về platform separation, provider architecture, player controller, local-first storage và UX. Phải phân biệt chính xác desktop/Android với web/PWA: web app không tự có Local API để đọc response YouTube nếu thiếu browser extension; yt-dlp extraction/download capability của desktop/Android không có sẵn trong web demo. Không giả định một thư viện JS/WASM có thể loại bỏ CORS.
>
> Thực hiện tất cả deliverables theo Phase 0 → Phase 6. Giữ Next.js/React/TypeScript hiện tại. Giữ YouTube playback bằng official visible IFrame Player; không dùng extractor không chính thức để lấy stream URL hoặc tách audio/video YouTube. Không dùng HLS.js với URL trang watch YouTube. Xây unified player controller với adapter riêng cho direct audio, authorized HLS audio/video và local media; dùng native media elements trước, hls.js khi thực sự cần. Media bytes phải đi trực tiếp từ source origin tới browser và không qua server TM-Youtube. Playback phải streaming-first, không buffer toàn bộ file vào RAM/OPFS trước khi bắt đầu phát.
>
> Không xóa user files, không xóa OPFS/IndexedDB records cũ tự động, không thay framework, không thêm dependency không cần thiết. Chạy typecheck/lint/test/build, xử lý regression, cập nhật ADR/README và tạo đầy đủ audit + implementation report. Làm việc trực tiếp trong repo và đưa ra summary cuối gồm files changed, kiến trúc mới, test results thực tế và giới hạn còn lại. Nếu có yêu cầu không thể triển khai trong browser PWA do CORS/platform constraints, không dựng proxy ngầm để né giới hạn; hãy ghi rõ lý do và đưa ra capability state tương ứng.

---

## 15. Tài liệu nguồn

### OpenTubeX

- Repository: <https://github.com/OpenTubeX/OpenTubeX>
- Development package manifest: <https://github.com/OpenTubeX/OpenTubeX/blob/development/package.json>
- README / How it works: <https://github.com/OpenTubeX/OpenTubeX/blob/development/README.md>
- Self-host web app and Local API extension requirements: <https://opentubex.org/docs/self-hosting/>
- Content provider / Local API / Invidious / extraction methods: <https://opentubex.org/docs/providers/>
- Feature details / audio-only / media modes: <https://opentubex.org/extra-features/>

### TM-Youtube

- Repository: <https://github.com/tuanmjnh/tm-youtube>
- YouTube watch page: <https://github.com/tuanmjnh/tm-youtube/blob/main/app/youtube/watch/%5BvideoId%5D/page.tsx>
- YouTube library service: <https://github.com/tuanmjnh/tm-youtube/blob/main/modules/youtube/services/youtubeLibraryService.ts>
- Browser yt-dlp wrapper: <https://github.com/tuanmjnh/tm-youtube/blob/main/modules/downloader/extractors/ytDlpClient.ts>
- HLS video adapter: <https://github.com/tuanmjnh/tm-youtube/blob/main/modules/video/playback/hlsVideoAdapter.ts>
- Current media architecture: <https://github.com/tuanmjnh/tm-youtube/blob/main/docs/TM-Media-PWA-Architecture-v1.md>
- ADR 003: <https://github.com/tuanmjnh/tm-youtube/blob/main/docs/decisions/003-youtube-client-side-listening.md>

### Platform policy and browser behavior

- YouTube API Services Developer Policies: <https://developers.google.com/youtube/terms/developer-policies>
- YouTube API Services Developer Policies Guide: <https://developers.google.com/youtube/terms/developer-policies-guide>
- YouTube IFrame Player API: <https://developers.google.com/youtube/iframe_api_reference>
- MDN: HTMLMediaElement: <https://developer.mozilla.org/en-US/docs/Web/API/HTMLMediaElement>
- MDN: Media Session API: <https://developer.mozilla.org/en-US/docs/Web/API/MediaSession>
- hls.js project: <https://github.com/video-dev/hls.js>

---

**Nguyên tắc kết luận:** Học OpenTubeX ở cách nó tách provider, playback, nền tảng và local library; không đồng nhất khả năng native app với PWA browser. Đích kỹ thuật của TM-Youtube là một player thống nhất ở lớp trải nghiệm, nhiều adapter ở lớp phát media, streaming trực tiếp cho nguồn được phép, không dùng máy chủ TM-Youtube làm đường truyền media.

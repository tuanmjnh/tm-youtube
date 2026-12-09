# TM-Youtube — Playback, WASM và Downloader Review v2

> Ngày rà soát: 08/12/2026  
> Repository: https://github.com/tuanmjnh/tm-youtube  
> Branch: `main`  
> Phạm vi: kiểm tra source hiện tại, đánh giá WASM client/server, phân biệt YouTube official playback với audio file playback, và định hướng nâng cấp an toàn cho Android-first PWA.

---

## 1. Kết luận điều hành

Repo đã tiến xa hơn đáng kể so với baseline ban đầu. Hiện tại đã có:

- YouTube Home, Search, Suggest/Autocomplete, Categories và Video metadata API.
- `@project516/yt-dlp-wasm` chạy Pyodide trong browser Worker khi trình duyệt hỗ trợ JSPI.
- Server fallback dùng Node entry của `yt-dlp-wasm` qua Next.js route handlers.
- `SaveAudioButton` chọn format audio-only, tạo download job và lưu file vào OPFS.
- Khi audio job hoàn thành, `transferManager` tạo `TrackRecord` để Music/Library phát bằng audio engine.
- `GlobalAudioPlayer` nằm trong AppShell và `AudioPlaybackService` giữ singleton `HTMLAudioElement`, nên track local/OPFS có thể tiếp tục phát khi điều hướng giữa các route của ứng dụng.

Nhưng cần phân biệt ba luồng:

1. **YouTube official viewing:** phát qua YouTube Embedded Player.
2. **Audio-only file đã tải:** phát bằng `HTMLAudioElement` từ OPFS. Đây là luồng local playback, không cần mở YouTube video.
3. **Tách stream audio YouTube để phát trực tiếp bằng player riêng:** khác với hai luồng trên và có xung đột với YouTube Developer Policies/Terms khi app sử dụng YouTube Data API/Embedded Player. Tài liệu này không đề xuất triển khai luồng tách audio hoặc phát YouTube từ background player riêng.

Đối với sản phẩm có sử dụng YouTube Data API, nên giữ YouTube trong trải nghiệm official player và để `GlobalAudioPlayer` chỉ phát những file/stream mà ứng dụng có quyền sử dụng. Nhu cầu nghe nhạc YouTube không tải video nên được chuyển sang YouTube Music chính thức; ứng dụng có thể cung cấp nút mở đúng bài trong YouTube Music.

---

## 2. Snapshot repo mới nhất đã kiểm tra

Các commit đáng chú ý trên `main`:

| Commit | Ngày (UTC) | Nội dung |
|---|---|---|
| `65656db` | 08/12/2026 | YouTube discovery/search, client-side yt-dlp Worker, server fallback, proxy |
| `b83ab5b` | 08/12/2026 | Recent/download playback, Save audio, audio-only job marker và runtime URL env vars |
| `4ad4ce8` | 08/12/2026 | Play OPFS audio files directly, tạo lại track record còn thiếu |
| `b52d9ba` | 08/12/2026 | Cập nhật TypeScript build cache; là HEAD tại thời điểm rà soát |

Các vùng source quan trọng:

- `modules/downloader/extractors/ytDlpClient.ts`
- `modules/downloader/extractors/ytDlpExtractor.ts`
- `modules/downloader/extractors/ytDlpMap.ts`
- `modules/downloader/providers/ytDlpProvider.ts`
- `modules/downloader/transfer/transferManager.ts`
- `app/api/downloader/inspect/route.ts`
- `app/api/downloader/fetch/route.ts`
- `app/api/ytdlp-proxy/route.ts`
- `components/shared/youtube/youtube-music-search.tsx`
- `modules/music/playback/audioPlaybackService.ts`
- `components/media/global-audio-player.tsx`
- `components/app-shell/app-shell.tsx`
- `app/youtube/watch/[videoId]/page.tsx`

---

## 3. WASM hiện tại thực sự hoạt động như thế nào

### 3.1 Client engine

`ytDlpClient.ts`:

- Kiểm tra `Worker`, `WebAssembly.Suspending` và `WebAssembly.promising` để xác định JSPI.
- Dynamic import runtime từ `/vendor/yt-dlp-wasm/src/browser.mjs`.
- Gọi `createYtDlp()` để khởi tạo Pyodide và yt-dlp trong Worker.
- Dùng `/api/ytdlp-proxy` làm proxy mặc định nếu không cấu hình proxy ngoài.
- Cho phép đổi nguồn Pyodide, FFmpeg core và wheel bằng `NEXT_PUBLIC_YTDLP_*_URL`.
- `extractMediaInBrowser()` phân tích thông tin source.
- `downloadInBrowser()` gọi yt-dlp download và nhận kết quả dạng `Uint8Array`.

Runtime browser được sao chép bởi `scripts/sync-ytdlp-vendor.mjs` vào `public/vendor/yt-dlp-wasm`. Folder này bị `.gitignore` bỏ qua nên cần được tạo lại ở bước install/build. `package.json` hiện có `postinstall` chạy script này.

**Kết luận:** WASM không nằm trong bundle khởi động của Next.js; nó được tải lười khi cần. Đây là hướng đúng để tránh làm app shell quá nặng.

### 3.2 Điều kiện trình duyệt

`yt-dlp-wasm` dùng Pyodide và JSPI để đợi các thao tác network/FFmpeg đồng bộ của mã Python. README của dự án nêu các ngưỡng JSPI: Chrome 137+, Firefox 153+, Safari 27+ và Node.js 25+.

Android-first là mục tiêu phù hợp để thử client engine trước trên Chrome Android. Tuy nhiên cần đo trên thiết bị thật, không chỉ suy luận từ User-Agent hoặc phiên bản trình duyệt.

### 3.3 Client download hiện chưa stream từng chunk vào OPFS

Đây là giới hạn kỹ thuật lớn nhất trong phần client hiện tại:

- `downloadInBrowser()` nhận toàn bộ file và trả về mảng `Uint8Array`.
- `runClientYtDlpTransfer()` chỉ sau khi download hoàn tất mới mở OPFS writable rồi ghi `file.data`.
- Như vậy file lớn phải chiếm bộ nhớ trong Worker/Pyodide và được chuyển sang main thread trước khi commit xuống OPFS.
- `pauseDownload()`/`cancelDownload()` abort controller ở transfer manager, nhưng yt-dlp-wasm hiện không có API abort thật cho một download đang chạy. Code hiện tại ghi chú rằng thao tác hủy chỉ có thể bỏ kết quả sau khi tác vụ kết thúc.

Điều này có thể làm thiết bị Android RAM thấp bị reload/kill tab dù cuối cùng dữ liệu sẽ được ghi xuống OPFS.

**Hướng tối ưu an toàn:**

- Giữ client WASM lazy-loaded và giới hạn một engine nặng tại một thời điểm.
- Hiển thị dung lượng ước tính, RAM capability, trạng thái đang tải runtime và engine đang dùng.
- Chỉ dùng WASM cho source/format có quyền tải, dung lượng nằm trong giới hạn thiết bị.
- Ưu tiên `DirectHttpProvider`/HLS provider ghi `ReadableStream` từng chunk vào OPFS cho các nguồn media trực tiếp được phép.
- Nếu cần tải lớn qua extractor tổng quát, dùng backend worker/container riêng để ghi file tạm và trả kết quả theo stream/range; không dựa vào một function serverless cho mọi tác vụ dài.
- Không quảng bá `pause/cancel` như có thể dừng ngay nếu extractor không hỗ trợ AbortSignal. Cần phân biệt `cancel requested` với `worker terminated` và dọn job nhất quán.

---

## 4. Client + server deployment: cấu hình và các điểm cần kiểm tra

### 4.1 Luồng hiện tại

```text
Browser / Android PWA
  ├─ Detect JSPI + Web Worker
  ├─ Dynamic import /vendor/yt-dlp-wasm
  ├─ Pyodide + yt-dlp + FFmpeg WASM in Worker
  ├─ Network requests through same-origin /api/ytdlp-proxy or configured proxy
  └─ Result Uint8Array -> OPFS

If browser engine unsupported or fails:
  └─ Next.js /api/downloader/inspect (Node runtime)
       └─ @project516/yt-dlp-wasm Node entry

Server download fallback:
  └─ /api/downloader/fetch
       └─ temp directory -> streamed HTTP response -> browser OPFS
```

### 4.2 Node.js version mismatch cần giải quyết

- `package.json` của app hiện khai báo `engines.node >=20`.
- `@project516/yt-dlp-wasm` 0.8.x khai báo Node.js `>=25` cho Node entry.
- Nếu local/CI đang chạy Node 20 hoặc 22, server extractor có thể không tương thích dù browser entry vẫn dùng được.
- Vercel hiện cung cấp Node 26, 24 và 22; Node 26 là lựa chọn phù hợp cho Node entry của package này.

**Hành động:**

1. Chuẩn hóa môi trường local/CI/production cho server extractor bằng Node 26.
2. Ghi version trong `.nvmrc` hoặc `.node-version` và pin CI setup-node tương ứng.
3. Nếu cần support local Node 20/22, tách server extractor khỏi package browser/Node này hoặc khóa server fallback trên môi trường không đủ version; không chỉ dựa vào `engines` của root package.
4. Thêm health endpoint/diagnostic cho biết `nodeVersion`, `clientJSPI`, `vendorRuntimeAvailable`, `serverExtractorAvailable`.

### 4.3 Vercel không nên là engine mặc định cho media processing lớn

Hiện hai route server đặt `maxDuration = 300`. Vercel Functions có giới hạn memory, duration, bundle và filesystem tạm. Các giới hạn khác nhau theo plan và cấu hình Fluid Compute; không nên xem `maxDuration=300` là bảo đảm một file bất kỳ sẽ tải xong.

**Khuyến nghị:**

- Vercel: Next.js UI, YouTube Data API BFF, metadata, auth/settings và các API nhẹ.
- Client: phát file, direct HTTP streaming, OPFS, job state cục bộ.
- Optional dedicated worker/service: extractor cho nguồn ngoài YouTube được phép tải, xử lý file lớn, queue, retry và temporary storage.
- Vercel fallback chỉ nên là best-effort cho tác vụ ngắn, có dung lượng/time budget rõ ràng.

### 4.4 Vendor/runtime asset phải được xác minh sau build

Do `public/vendor/` bị gitignore, hãy xác nhận `postinstall` chạy thật trong mỗi môi trường:

- `public/vendor/yt-dlp-wasm/src/browser.mjs`
- `public/vendor/yt-dlp-wasm/src/worker.mjs`
- `public/vendor/yt-dlp-wasm/dist/wheel.json`
- file `.whl` được trỏ bởi wheel manifest

Thêm CI assertion sau `pnpm install`/`npm install` để fail nếu các file không tồn tại. Không để script chỉ cảnh báo rồi build tiếp vì kết quả là UI vẫn chạy nhưng browser engine không thể import runtime.

### 4.5 Proxy key

Các biến `NEXT_PUBLIC_*` được đưa vào client bundle. Vì vậy `NEXT_PUBLIC_YTDLP_PROXY_KEY` không phải secret thực sự. Chỉ dùng key có thể rotate, giới hạn origin, rate-limit/quota và chỉ cho phép host cần thiết. Không đưa cookie tài khoản hay credentials nhạy cảm qua proxy không do mình kiểm soát.

---

## 5. YouTube audio-only: phân biệt kỹ thuật và điều khoản

### 5.1 Những gì source hiện tại đang làm

`components/shared/youtube/youtube-music-search.tsx` có `SaveAudioButton`:

1. Gọi `inspectMediaSource()` với URL YouTube.
2. Lọc formats có `audioCodec` và không có `videoCodec`.
3. Chọn format audio-only có bitrate cao nhất.
4. Tạo download job và tải vào OPFS.

`transferManager.ts` ghi `audioOnly` dựa trên format đã chọn. Khi job hoàn tất, `putAudioTrack()` tạo `TrackRecord` với `sourceType: 'opfs-file'`. `ensureAudioTrack()` có thể khôi phục track record còn thiếu.

Đây là **download một file audio-only trước, sau đó phát file local**. Nó không phải live streaming audio từ YouTube và không phải một URL audio ổn định để player dùng trực tiếp. Signed media URLs, nếu có, cũng không phải API URL ổn định để cache làm nguồn phát lâu dài.

### 5.2 Giới hạn YouTube cần tuân thủ

Vì ứng dụng đang dùng YouTube Data API và YouTube Embedded Player, nó là một YouTube API Client. YouTube Developer Policies nêu rõ API Client không được:

- tải, lưu bản sao audiovisual content hoặc cung cấp phát offline nếu không có sự cho phép cần thiết;
- tách hoặc cô lập phần audio/video của nội dung YouTube;
- cung cấp hoặc quảng bá audio/video component độc lập;
- phát nội dung từ background player không được hiển thị trên trang/tab/màn hình người dùng đang xem.

YouTube Terms cũng giới hạn tải/sử dụng content ngoài những trường hợp được Service cho phép hoặc có permission phù hợp.

Do đó, với bản phát hành dùng YouTube Data API, không nên triển khai `YouTube result -> yt-dlp bestaudio -> custom HTMLAudioElement/MediaSession background player` như một tính năng sản phẩm. Việc thay tên nút, tải ở client thay vì server, hay dùng WebAssembly không thay đổi bản chất tính năng.

### 5.3 Cách đáp ứng nhu cầu nghe không tải video

**Lựa chọn được hỗ trợ chính thức:**

- Tìm video/bài hát bằng YouTube Data API như hiện tại.
- Thêm hành động `Open in YouTube Music` dùng video ID để điều hướng sang YouTube Music app/site.
- Trên Android, người dùng có thể bật Audio-only mode trong YouTube Music. Audio-only mode cho music yêu cầu YouTube Music Premium/YouTube Premium; nền tảng YouTube Music hỗ trợ background play theo gói dịch vụ.
- Với video xem trong app, giữ YouTube IFrame Player tiêu chuẩn, không che/hide player, không trích xuất audio. Embedded player có kích thước tối thiểu 200x200 px; tài liệu khuyến nghị 480x270 cho 16:9.

**Trong TM-Youtube:**

- `Watch`: mở route Watch với YouTube Embedded Player chính thức.
- `Listen on YouTube Music`: mở app/site YouTube Music; không đưa âm thanh vào GlobalAudioPlayer riêng.
- `Play local audio`: chỉ dùng cho file audio người dùng sở hữu hoặc nguồn có quyền tải/phát, gồm podcast/RSS/direct media được phép.

---

## 6. Route transition và background playback

### 6.1 Local/OPFS audio — đã có nền tảng tốt

Repo hiện có:

- `AudioPlaybackService` tạo một `HTMLAudioElement` singleton.
- `AppProviders` gọi `audioPlaybackService.init()` ở root client provider.
- `AppShell` mount `GlobalAudioPlayer` bên ngoài vùng route content.
- `AudioPlaybackService.resolvePlayableUrl()` xử lý `sourceType: 'opfs-file'` bằng `createOpfsObjectUrl()`.
- Media Session API được cập nhật metadata và trạng thái playback.

Vì player nằm trong AppShell, internal Next.js route navigation không unmount audio engine. Đây là kiến trúc phù hợp cho music local, podcast, RSS, file download hợp lệ và stream audio bên ngoài được cấp phép.

### 6.2 YouTube iframe — hiện không persistent

`app/youtube/watch/[videoId]/page.tsx` tạo iframe bên trong chính route Watch. Khi chuyển sang `/music`, `/downloads` hoặc `/library`, route component unmount và iframe bị hủy. `GlobalAudioPlayer` không thể tiếp tục video YouTube vì nó chỉ sở hữu HTMLAudioElement cho local/direct audio.

Có thể cân nhắc giữ official player trong một host component thuộc AppShell khi mục tiêu chỉ là internal route navigation, nhưng phải đảm bảo player vẫn hiển thị, không bị ẩn/che, đủ kích thước tiêu chuẩn và giữ đầy đủ YouTube controls/branding. Không được biến nó thành background player khi tab/app bị ẩn, thu nhỏ hoặc màn hình khóa.

### 6.3 Background local audio trên Android PWA

Đối với media được phép phát bằng HTMLAudioElement:

- Duy trì một audio element duy nhất ở root.
- Đăng ký `navigator.mediaSession` handlers (play/pause/previous/next/seekto).
- Cập nhật `MediaMetadata` và playback position.
- Kiểm tra behavior trên Android Chrome PWA đã cài đặt, khóa màn hình, chuyển app, tai nghe Bluetooth, audio focus interruption và battery saver.
- Không dựa vào Service Worker để tự phát audio hoặc để giữ JavaScript chạy nền; audio element/media session của browser là cơ chế playback.

---

## 7. Kiến trúc module mục tiêu

```text
modules/
  youtube/
    api/                 # search/home/suggest/video/categories via Data API
    components/          # official result cards and watch UI
    playback/            # official IFrame integration only
    policies/            # YouTube API policy boundary and attribution

  music/
    discovery/           # search authorized catalog sources
    playback/            # persistent HTMLAudioElement + Media Session
    library/             # Dexie TrackRecord and playlists

  downloader/
    domain/              # MediaSourceDescriptor, DownloadJob
    providers/           # direct-http, RSS, public non-DRM HLS/DASH, permitted site providers
    extractors/          # client WASM / optional server extraction for allowed providers
    transfer/            # OPFS streaming, resume, retry, cancellation
    workers/             # runtime capability checks and RPC

storage/
  db/                    # Dexie records, playlists, queues, history
  opfs/                  # local media and partial transfer files

components/
  media/                 # GlobalAudioPlayer, FullPlayer, queue sheet
  shared/youtube/        # search and discovery components
```

Boundary rule:

- YouTube Data API results lead to official YouTube player or official YouTube Music link.
- `MusicPlaybackService` never receives a YouTube watch URL or extracted YouTube media URL.
- `DownloaderProviderRegistry` handles only sources allowed by their publisher/license/terms and app policy.
- Completed OPFS files can be turned into TrackRecords only when the source is allowed for local playback.

---

## 8. Hướng xử lý file audio đã download

Đối với nguồn có quyền download:

1. Extractor/direct provider returns a descriptor with `mediaType='audio'`, supported MIME and file size.
2. Transfer manager writes chunks to an OPFS temp/final file.
3. On completion, create `TrackRecord`:
   - `sourceType: 'opfs-file'`
   - `sourceProviderId` identifies the original provider
   - `opfsKey` points to final OPFS file
   - `mimeType`, title, creator, artwork, duration, fileSizeBytes
4. Library and Downloads read the same track record.
5. `audioPlaybackService.playTrack(trackId)` resolves OPFS object URL, sets `audio.src`, sets Media Session metadata and begins user-initiated playback.
6. Route changes do not destroy the singleton player.

Nên có action rõ ràng:

- `Play` — phát file local đã tải.
- `Add to playlist` — thêm track vào playlist.
- `Export to device` — xuất file từ OPFS ra thư mục người dùng.
- `Remove from library` — chỉ xóa track record; hỏi riêng trước khi xóa file OPFS nếu file còn được tham chiếu bởi download job.

Không phát trực tiếp file từ temp/incomplete OPFS file. Chỉ đánh dấu track sẵn sàng sau khi `finalizeJob()` đã close writer và commit file hoàn chỉnh.

---

## 9. Các vấn đề cụ thể cần xử lý trong repo

### P0 — Policy/product boundary

- Đánh giá lại việc `policyRegistry.ts` hiện cho phép YouTube URL.
- `tests/downloader-policies.test.ts` hiện kỳ vọng YouTube allowed; `tests/youtube-policy-guard.test.ts` xác nhận không còn `assertNotYouTubeForDownload`.
- `YouTubeMusicSearch.SaveAudioButton` gọi extractor với YouTube URL.
- Nếu app tiếp tục dùng YouTube Data API/Embedded Player, cần tách lại official YouTube flow khỏi generic downloader và không cung cấp YouTube audio extraction/background playback trong sản phẩm.

**Resolved 2026-12-08:** kept as a personal-use feature; see `docs/decisions/002-youtube-audio-extraction-tradeoff.md`.

### P0 — WASM runtime smoke test

Unit tests `ytDlpMap.test.ts` mới xác minh map format/metadata, không chứng minh Pyodide/Worker/JSPI thực sự khởi tạo trong Chrome. Cần thêm Playwright smoke test chạy trên browser có JSPI với một URL test thuộc nguồn có quyền tải.

Kiểm tra:

- `isClientEngineSupported()` true/false chính xác.
- `/vendor/yt-dlp-wasm/src/browser.mjs` trả HTTP 200.
- Worker import và wheel manifest load thành công.
- proxy request không bị CORS/403.
- UI hiển thị engine thực tế `Client WASM` hay `Server fallback`.
- nếu init fail thì báo error code rõ ràng, không chỉ fallback im lặng.

### P1 — Client memory/transfer

- Hiện file được trả về một buffer hoàn chỉnh; giới hạn kích thước theo `navigator.deviceMemory`, Storage estimate và file size.
- Không gọi FFmpeg WASM khi chỉ cần audio file đã có container hợp lệ.
- Không báo pause/cancel thành công ngay khi WASM chưa thực sự dừng.
- Khi browser OOM hoặc tab bị reload, persist trạng thái `interrupted` và hiển thị resume/retry đúng khả năng thực tế.

**Resolved:** size guard → `shouldRunClientTransfer` (`transferManager.ts`, Task 3); fake pause → `canPause: job.engine !== 'client'` + honest interrupted message (Task 4); direct `googlevideo` streaming stays disallowed → `docs/decisions/002-youtube-audio-extraction-tradeoff.md`.

### P1 — Server runtime

- Đồng bộ Node 26 cho Vercel, local test server extractor và CI.
- Tách media processing lớn sang worker service/container nếu cần chạy ổn định.
- Giới hạn URL/host bằng SSRF allow/deny rules; không expose proxy mở.
- Quản lý temp directory bằng TTL và cleanup cả trường hợp client ngắt kết nối/function timeout.

### P1 — YouTube Data API quota and metadata

- `search.list` có quota cost cao hơn `videos.list`; autocomplete debounce 350ms không ngăn mỗi prefix khác nhau tiêu tốn một search request.
- Giữ recent terms local trước; chỉ gọi API khi đủ độ dài, có debounce, cache query và giới hạn suggestions.
- Hạn chế hydrate metadata theo trang; cache theo videoId trong thời hạn chính sách.
- Hoàn thiện các metadata/compliance fields cần thiết, bao gồm trạng thái Made for Kids theo hướng dẫn YouTube cho video nhúng.

### P2 — User experience

- Hiển thị source engine và runtime status trong Settings → Providers.
- Tách trạng thái `WASM not supported`, `WASM initializing`, `WASM ready`, `proxy blocked`, `server fallback`.
- Home recent items phân biệt `YouTube watch history/bookmark` với `Local audio recently played`.
- Music tab phân biệt `Local Library`, `Podcasts/RSS`, `Other permitted sources`, và `YouTube Music` (mở dịch vụ chính thức).

---

## 10. Roadmap an toàn và khả thi

### Phase A — Stabilize current implementation

- Pin Node 26 cho deploy/CI nếu dùng Node entry của yt-dlp-wasm.
- Assert vendor runtime generated after install.
- Thêm runtime health diagnostics và hiển thị client/server engine.
- Thêm browser smoke test cho JSPI/Worker/proxy trên source test được phép tải.
- Đảm bảo build/typecheck/unit tests chạy trong CI.

### Phase B — Make OPFS audio playback robust

- Dùng một `TrackRecord` chung cho Downloads, Library và Music.
- Chỉ tạo track sau khi transfer hoàn thành.
- Thêm play/add-to-queue từ Download detail và Library.
- Kiểm tra route persistence, lock-screen controls và interruption trên Android thật.
- Kiểm tra xóa download job không vô tình xóa file còn đang được playlist/tracks tham chiếu.

### Phase C — Separate official YouTube from independent Music

- YouTube: Home/Search/Watch official player, recent searches và bookmarks.
- Music: phát file local, podcast/RSS, direct audio có quyền phát.
- Thêm `Open in YouTube Music` từ search result để dùng audio-only/background playback chính thức ở Android.
- Không đưa YouTube watch URL hoặc YouTube extracted stream vào `AudioPlaybackService`.

### Phase D — Scale broad downloader for permitted sources

- Direct HTTP/RSS/HLS non-DRM: browser streaming to OPFS, Range resume.
- Extractor providers khác: client WASM khi phù hợp; dedicated server worker cho file lớn/nguồn cần xử lý nặng.
- Thêm per-provider capability matrix, license review và policy tests.
- Có quota/rate-limit/SSRF protection cho server proxy.

---

## 11. Acceptance checklist

### WASM

- [ ] Install/build chạy `postinstall` và `public/vendor/yt-dlp-wasm` tồn tại.
- [ ] Trình duyệt Android Chrome hỗ trợ JSPI khởi tạo client engine.
- [ ] Trình duyệt không hỗ trợ JSPI thấy trạng thái fallback rõ ràng.
- [ ] Smoke test kiểm tra worker, wheel, ffmpeg core (nếu thực sự cần), proxy.
- [ ] Engine được giải phóng/terminate khi người dùng đóng job hoặc rời module theo lifecycle thiết kế.
- [ ] File lớn bị chặn/cảnh báo trước khi gây OOM.

### Local audio playback

- [ ] Completed OPFS audio có TrackRecord.
- [ ] Có thể Play từ Library, Downloads và Home.
- [ ] Chuyển tab nội bộ vẫn phát.
- [ ] Lock screen/notification hiện metadata và nút Play/Pause/Next/Previous trên Android được hỗ trợ.
- [ ] Reload/reopen app phục hồi metadata và vị trí phát, nhưng không tự phát khi chưa có user gesture nếu browser yêu cầu.

### YouTube official

- [ ] Video chỉ phát bằng official Embedded Player hoặc mở ứng dụng YouTube.
- [ ] Metadata và attribution được giữ đúng.
- [ ] Không tách audio/video hoặc tạo custom background player.
- [ ] Player không bị ẩn/che; tuân thủ kích thước tối thiểu.
- [ ] Có nút mở bài trong YouTube Music để người dùng dùng Audio-only mode/background play chính thức.

### Server deployment

- [ ] Vercel runtime Node 26 được xác minh.
- [ ] `/api/downloader/inspect` và `/api/downloader/fetch` có timeout, cleanup và error mapping.
- [ ] Test function duration/memory với file hợp lệ ở kích thước thực tế.
- [ ] File lớn được chuyển sang dedicated worker service thay vì giữ request serverless lâu.

---

## 12. Source references

### Repo và implementation

- TM-Youtube: https://github.com/tuanmjnh/tm-youtube
- WASM client: https://github.com/tuanmjnh/tm-youtube/blob/main/modules/downloader/extractors/ytDlpClient.ts
- WASM map: https://github.com/tuanmjnh/tm-youtube/blob/main/modules/downloader/extractors/ytDlpMap.ts
- Client/server provider: https://github.com/tuanmjnh/tm-youtube/blob/main/modules/downloader/providers/ytDlpProvider.ts
- Transfer manager: https://github.com/tuanmjnh/tm-youtube/blob/main/modules/downloader/transfer/transferManager.ts
- Music audio search: https://github.com/tuanmjnh/tm-youtube/blob/main/components/shared/youtube/youtube-music-search.tsx
- Audio playback: https://github.com/tuanmjnh/tm-youtube/blob/main/modules/music/playback/audioPlaybackService.ts
- Global audio player: https://github.com/tuanmjnh/tm-youtube/blob/main/components/media/global-audio-player.tsx

### Reference projects

- Project516/yt-dlp-wasm: https://github.com/Project516/yt-dlp-wasm — yt-dlp Python chạy trên Pyodide/WebAssembly, browser Worker và Node runtime.
- yt-dlp/yt-dlp: https://github.com/yt-dlp/yt-dlp — upstream extractor, format selection và hỗ trợ nhiều site.
- maxgfr/siphon: https://github.com/maxgfr/siphon — tham khảo browser downloader, streamed fetch, OPFS writer, resume và CORS fallback; không phải giải pháp thay thế YouTube official player.
- LuanRT/YouTube.js: https://github.com/LuanRT/YouTube.js — client JavaScript cho YouTube InnerTube/private API; không phải API chính thức và không nên dùng để xây đường audio extraction/background playback của YouTube API Client.

### Official documentation

- YouTube API Developer Policies: https://developers.google.com/youtube/terms/developer-policies
- YouTube policy compliance guide: https://developers.google.com/youtube/terms/developer-policies-guide
- IFrame Player API: https://developers.google.com/youtube/iframe_api_reference
- YouTube Music audio-only mode: https://support.google.com/youtubemusic/answer/6313574
- YouTube Music Premium benefits/background play: https://support.google.com/youtubemusic/answer/9266556
- Vercel Node.js versions: https://vercel.com/docs/functions/runtimes/node-js/node-js-versions
- Vercel function limits: https://vercel.com/docs/functions/limitations

---

## 13. Chỉ dẫn cho AI coding agent

Trước khi sửa code:

1. Đọc toàn bộ file này cùng `docs/TM-Media-PWA-Architecture-v1.md`, `docs/TM-Media-PWA-UI-Design-System-v1.md` và `docs/TM-Youtube-Discovery-Music-Search-Downloader-Upgrade-v1.md`.
2. Đọc source code hiện tại trên branch đang checkout; không giả định code còn giống snapshot trong tài liệu này.
3. Không xóa các chức năng đang chạy tốt của Music/OPFS/Downloads để viết lại toàn bộ.
4. Ưu tiên ổn định client WASM và local OPFS playback cho các nguồn được phép tải.
5. Giữ official YouTube player boundary; không thêm code tách stream audio YouTube hoặc phát YouTube ở background player riêng.
6. Không tự động đẩy media bytes, cookies hoặc tokens lên backend/cloud storage.
7. Chạy typecheck, lint, unit tests, production build và browser smoke test; báo kết quả thực tế, không giả định các test đã chạy.
8. Tóm tắt file thay đổi, trade-off, giới hạn browser, deployment requirement và các test chưa thể chạy.

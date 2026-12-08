# TM-Youtube — YouTube Discovery, Music Search & Downloader Upgrade

**Tài liệu triển khai cho AI coding agent**  
**Repository:** `https://github.com/tuanmjnh/tm-youtube`  
**Branch baseline đã rà soát:** `main`  
**Stack hiện tại:** Next.js App Router, React 19, TypeScript, Tailwind CSS 4, Radix UI primitives, TanStack Query, Zustand, Dexie/IndexedDB, OPFS.  
**Mục tiêu:** nâng cấp YouTube discovery như một trang khám phá video hiện đại, thêm autocomplete, tìm kiếm nhạc từ YouTube trong Music, cải thiện trang xem video và mở rộng downloader để tải video từ YouTube cùng hơn 1000 trang qua `yt-dlp` server-side.

---

## 0. Quyết định sản phẩm và ranh giới chức năng

### 0.1. Ba module phải tiếp tục độc lập

1. **YouTube Discovery & Viewer**
   - Tìm kiếm video/kênh/playlist công khai theo phạm vi API hỗ trợ.
   - Trang khám phá có feed phổ biến theo khu vực và danh mục.
   - Autocomplete theo mô hình gợi ý từ khóa và video.
   - Xem nội dung bằng YouTube Embedded Player chính thức.
   - Lưu bookmark/ID video và lịch sử tìm kiếm trong app.

2. **Music**
   - Vẫn quản lý và phát audio độc lập từ file người dùng, URL audio trực tiếp do nhà phát hành cung cấp, podcast/RSS enclosure và các nguồn audio được phép.
   - Bổ sung khu vực **Search YouTube Music** để tìm và khám phá video âm nhạc.
   - Khi người dùng chọn kết quả YouTube, mở trang YouTube Viewer chính thức (`/youtube/watch/[videoId]`). Không gửi kết quả đó vào `audioPlaybackService`, `GlobalAudioPlayer`, audio queue hay sleep timer.
   - Kết quả YouTube có thể được lưu thành YouTube bookmark/collection. Chỉ khi người dùng **tải file audio về máy** (OPFS), file đó mới trở thành `TrackRecord` và phát được trong Music — kết quả tìm kiếm không tự biến thành track.

3. **Downloader**
   - Tiếp tục hỗ trợ URL media trực tiếp, Podcast/RSS và HLS VOD không DRM.
   - Mở rộng extractor đa website bằng provider adapter độc lập, có thể dùng `yt-dlp-wasm` khi đã qua kiểm tra giấy phép, JSPI, bộ nhớ và quyền tải của nguồn.
   - YouTube URL được phép tải qua `yt-dlp` server-side (xem §6.1). Audio playback boundary vẫn giữ nguyên: video/audio YouTube không đi vào Music engine.

### 0.2. Ràng buộc YouTube (đã cập nhật)

YouTube Data API và YouTube Embedded Player không cho phép ứng dụng API:

- Tách audio/video, cung cấp audio-only từ nội dung YouTube hoặc sửa đổi phần audio/video.
- Phát nội dung YouTube từ background player không hiển thị trên màn hình/tab người dùng.
- Tải, cache hoặc cung cấp nội dung audiovisual YouTube để phát offline nếu không có quyền cho phép riêng.
- Loại bỏ/quảng cáo bị hạn chế, thay đổi thumbnail/title/metadata do YouTube cung cấp hoặc can thiệp các chức năng chuẩn của player.

Do đó vẫn giữ:

- **Tìm nhạc trên YouTube** là chức năng khám phá, mở trình phát YouTube chính thức.
- **Nghe nhạc nền trong PWA** chỉ áp dụng với nguồn audio độc lập được phép; không đưa video/audio YouTube vào `HTMLAudioElement` hay queue.

Khác với bản đầu tiên của tài liệu này: **downloader được phép tải YouTube** theo yêu cầu sản phẩm (`yt-dlp` server-side). Xem §6.1. Audio playback boundary vẫn giữ nguyên.

### 0.3. UX cho URL YouTube trong `/downloads` (đã cập nhật)

- YouTube URL đi qua `inspectMediaSource()` bình thường cùng các nguồn khác.
- Không còn notice `YOUTUBE_OFFICIAL_PLAYER_ONLY`, không còn CTA "Open in YouTube Player" riêng cho downloader.
- Playback link sang `/youtube/watch/[videoId]` vẫn tồn tại cho kết quả tìm kiếm và Watch→Music pin, không liên quan downloader.

---

## 1. Audit baseline từ repository hiện tại

AI agent phải đọc lại các file này trước khi sửa và giữ nguyên các chức năng đang hoạt động.

### 1.1. YouTube hiện tại

| File | Trạng thái đã thấy | Việc cần nâng cấp |
|---|---|---|
| `app/youtube/page.tsx` | Client page dùng `useQuery` gọi `/api/youtube/search?q=...`; có input search và card grid cơ bản. | Chuyển thành discovery homepage: feed, category chips, autocomplete, loading/empty/error, pagination/infinite load. |
| `app/api/youtube/search/route.ts` | Gọi `youtube/v3/search`, `type=video`, `maxResults=16`; fallback curated khi thiếu key/API lỗi. | Validate query bằng Zod, hỗ trợ pagination/category/region/order, enrich metadata bằng `videos.list`, bổ sung cache/rate control. |
| `modules/youtube/services/youtubeCatalog.ts` | `YouTubeVideoItem` hiện có videoId/title/channelTitle/channelId/thumbnailUrl/publishedAt/durationLabel/description và curated seed. | Chuẩn hóa model, giữ `publishedAt` dạng ISO string, bổ sung thống kê/duration/category/metadata timestamp. |
| `app/youtube/watch/[videoId]/page.tsx` | Dùng iframe embed URL, metadata chỉ lấy từ curated item; video không curated hiện title/channel generic. | Load metadata theo videoId; hiển thị title, channel, thumbnail/avatar, views, published date, description và related results. Giữ iframe/player chính thức, không phủ controls. |
| `modules/youtube/policies/youtubePolicyGuard.ts` | Nhận diện nhiều host YouTube, parse video/playlist/channel, `assertNotYouTubeForDownload()`. | Giữ nguyên và tăng test cho host/subdomain/URL encoding/redirect edge cases. |

Hiện `/api/youtube/search` fallback sang curated list khi không có `YOUTUBE_API_KEY`. Giữ fallback nhưng phải luôn hiển thị trạng thái dữ liệu mẫu/curated; không giả vờ đây là kết quả tìm kiếm trực tiếp.

### 1.2. Music hiện tại

| File | Trạng thái đã thấy | Việc cần nâng cấp |
|---|---|---|
| `app/music/page.tsx` | Quản lý local tracks, playlists, import audio, add direct audio URL, podcast link; ô search hiện chỉ lọc thư viện cục bộ. | Thêm tab/khu vực tìm kiếm YouTube Music; kết quả mở Official YouTube Viewer, không phát bằng Audio Engine. |
| `modules/music/playback/audioPlaybackService.ts` | Singleton `HTMLAudioElement`; Media Session; chặn URL YouTube. | Giữ nguyên boundary; tuyệt đối không thêm code để load videoId/YouTube stream vào `HTMLAudioElement`. |
| `components/media/global-audio-player.tsx` | Global mini-player và controls cho TrackRecord. | Không hiển thị YouTube results như track audio. Có thể thêm link tới YouTube Viewer ở card/result riêng, không thêm vào player queue. |
| `stores/player-store.ts` | Store trạng thái audio player/queue. | Không thay đổi shape để chứa YouTube video như audio source. |

### 1.3. Downloader hiện tại

> **Lưu ý:** bảng dưới là audit baseline ban đầu. Trạng thái hiện tại: guard `YOUTUBE_OFFICIAL_PLAYER_ONLY` đã xoá, `YtDlpProvider` hoạt động và nhận cả YouTube (xem §6.1–6.3). Đừng khôi phục guard khi đọc bảng này.

| File | Trạng thái đã thấy | Việc cần nâng cấp |
|---|---|---|
| `modules/downloader/policies/policyRegistry.ts` | `evaluateSourcePolicy()` block toàn bộ YouTube host với code `YOUTUBE_OFFICIAL_PLAYER_ONLY`. | Giữ nguyên; thêm test các biến thể URL. |
| `modules/downloader/providers/providerRegistry.ts` | Có `HlsProvider`, `RssPodcastProvider`, `DirectHttpProvider`; không có yt-dlp provider đang hoạt động. | Bổ sung provider đa website riêng nhưng không bao giờ match YouTube. |
| `modules/downloader/domain/types.ts` | Có `PolicyCode`, `MediaSourceDescriptor`, `SourceProvider`. | Chỉ mở rộng type khi cần; giữ policy code cụ thể và typed. |
| `modules/downloader/workers/extractorCapabilities.ts` | Feature detect Worker/JSPI/OPFS/SharedArrayBuffer; yt-dlp-wasm đang `gated` và `youtubeBlocked: true`. | Hoàn thiện capability status và gate extractor. Không enable mặc định nếu chưa review license/performance. |
| `modules/downloader/workers/workerRpcClient.ts` | Worker probe RPC; `inspectInWorker()` gọi `assertNotYouTubeForDownload()`. | Duy trì defense-in-depth trong Worker, không chỉ dựa vào UI. |
| `app/downloads/page.tsx` | Inspect URL, hiển thị policy descriptor và CTA mở YouTube viewer nếu parse ra videoId. | Làm rõ policy state sớm hơn; không gọi extractor khi là YouTube URL. |
| `modules/downloader/transfer/transferManager.ts` | OPFS streaming, HLS segment transfer, HTTP Range resume, interrupted job recovery. | Giữ nguyên transfer pipeline; chỉ nhận descriptor hợp lệ từ provider. |

### 1.4. Dependencies đã có — ưu tiên tái sử dụng

`package.json` hiện đã có:

- `next`, `react`, `react-dom`, TypeScript.
- `@tanstack/react-query` để cache search/feed và quản lý request.
- `dexie` cho IndexedDB, `zustand` cho state.
- `hls.js`, `lucide-react`, `motion`, Radix UI primitives, Sonner, Zod.

Không thêm thư viện autocomplete/data-fetching mới nếu chưa chứng minh TanStack Query + Radix Popover/Command chưa đáp ứng. Giữ Tailwind CSS v4, style tokens và UI components hiện tại.

---

## 2. Mục tiêu UX mới

### 2.1. YouTube Discovery Home (`/youtube`)

Thiết kế một trang discovery có các phần:

1. **Header / search bar**
   - Search luôn dễ tiếp cận trên desktop, tablet và mobile.
   - Clear button, submit button, keyboard navigation, recent searches.
   - Khi focus hoặc nhập query, mở autocomplete popover/combobox.

2. **Category chips**
   - Gợi ý: Tất cả, Âm nhạc, Gaming, Podcast, Tin tức, Công nghệ, Thể thao, Giải trí.
   - Category có thể map qua `videoCategories.list` theo `regionCode=VN`; không assume mọi category tồn tại ở mọi vùng.
   - Chọn chip sẽ cập nhật query/filter, reset `pageToken` và refresh feed.

3. **Discovery feed**
   - Khi chưa có query: hiển thị các section như "Đang phổ biến tại Việt Nam", "Âm nhạc nổi bật", "Khám phá theo chủ đề".
   - Dùng `videos.list(chart=mostPopular, regionCode=VN)` làm feed phổ biến; nếu lọc category, dùng `videoCategoryId`.
   - Không gọi đây là "For You / Recommended for you" nếu không có dữ liệu/thuật toán recommendation cá nhân hóa. Ghi rõ đây là Popular/Explore.
   - Pagination dựa theo `nextPageToken` nếu endpoint trả về; không tự tạo page index.

4. **Video cards**
   - Thumbnail gốc từ API, không crop/alter nội dung hình thumbnail ngoài việc hiển thị theo aspect ratio.
   - Duration badge từ `contentDetails.duration`.
   - Title, channel title, view count, published date.
   - Kebab action menu chỉ gồm hành động hợp lệ: Save YouTube link, Copy link, Open in YouTube, Share.
   - Không có Download YouTube, Extract Audio, Play in background.

5. **Responsive layouts**
   - Desktop: grid 4–5 cột tùy viewport, content max width, category strip sticky tùy thiết kế.
   - Tablet: 2–3 cột.
   - Mobile: 1–2 cột tùy breakpoint, thumbnail 16:9, title/meta dễ đọc, tap target tối thiểu 44px.

### 2.2. YouTube Video Viewer (`/youtube/watch/[videoId]`)

- Giữ official iframe player hiển thị đầy đủ.
- Fetch metadata theo videoId qua server API.
- Metadata card: title, channel, views, upload date, description/collapse.
- Related videos lấy từ search API với query dựa trên title/category; không scraping DOM/HTML YouTube.
- Bookmark chỉ lưu video ID và metadata cache có thời hạn; không tạo offline media file.
- Có CTA mở trong app YouTube/system browser.
- Không overlay controls che player, không loại bỏ branding/ads/related links, không auto-play trước khi người dùng chủ động bấm.

### 2.3. Music page: YouTube Music Search

Giữ trải nghiệm hiện tại của Music library, nhưng thêm chế độ discovery:

- Tab 1: `My Library` — local files, direct audio, Podcast, playlists.
- Tab 2: `YouTube Music Search` — tìm video âm nhạc trên YouTube.
- Search gợi ý: tên bài hát, nghệ sĩ, album, live performance, music video.
- Kết quả có thumbnail, title, channel, views, published date, duration.
- Nút chính: **Watch on YouTube** / **Open Official Player**.
- Có thể có action **Save YouTube link** vào YouTube bookmarks/collection.
- Không có nút **Play Audio** trên kết quả tìm kiếm, không add vào audio queue, không tự tạo `TrackRecord`, không gọi `audioPlaybackService.playTrack()`.
- Nút **Lưu âm thanh** tải luồng audio-only về OPFS; đó là lúc file trở thành `TrackRecord` và có nút Play trong Music/Thư viện/Trang chủ.
- Nếu người dùng bấm Play trên kết quả YouTube, mở `/youtube/watch/[videoId]`; phát trong iframe player đang hiển thị.
- Nếu muốn nghe nhạc nền, UI giải thích cần chọn file audio/podcast/direct audio source được phép; không chuyển ngầm YouTube video sang audio.

### 2.4. Downloads page: YouTube URL handling (đã cập nhật)

Người dùng nhập `youtube.com/watch?v=...`, `youtu.be/...`, `shorts/...`, `live/...`, `music.youtube.com/...`, playlist/channel:

1. `inspectMediaSource()` chạy như mọi URL khác; không còn short-circuit YouTube.
2. `policyRegistry` cho phép; `providerRegistry` rơi xuống `YtDlpProvider` → yt-dlp trong browser (JSPI) hoặc `POST /api/downloader/inspect` khi fallback → danh sách format (merged/MP4/WebM/M4A/MP3).
3. Chọn format → job `engine = 'client'` tải/merge trong tab rồi ghi OPFS, hoặc `engine = 'server'` → `/api/downloader/fetch?url=…&format=…` → stream vào OPFS như pipeline cũ.

Ví dụ nguồn ngoài YouTube: Direct HTTP / HLS / RSS giữ nguyên; website khác rơi xuống cùng yt-dlp extractor. Playlist chỉ lấy video đầu tiên (`noplaylist: true`).

---

## 3. YouTube Data API design

### 3.1. Không có autocomplete endpoint chính thức tương đương UI YouTube

YouTube Data API v3 `search.list` nhận query `q` và trả về các resource search result. Thiết kế autocomplete theo hai lớp:

1. **Local query suggestions**
   - Recent search terms đã lưu trong IndexedDB.
   - Prefix match trong danh sách query phổ biến/được seed theo locale.
   - Không gọi mạng, hiển thị ngay khi focus.

2. **Remote matching suggestions**
   - Khi query có tối thiểu 2–3 ký tự, debounce 300–400ms.
   - Gọi `search.list` với `type=video`, `maxResults=5` (hoặc 6), chỉ lấy title/channel/thumbnail.
   - Hiển thị các video suggestion trong dropdown; user chọn một suggestion để mở video hoặc nhấn Enter để search toàn bộ.
   - Abort request cũ khi query thay đổi; cache query key; không gọi theo từng keypress ngay lập tức.

Không sử dụng endpoint autocomplete không được tài liệu hóa hoặc scrape `youtube.com` search page. Nếu cần word completion chuẩn, dùng recent/local suggestions hoặc danh sách query nội bộ do app quản lý.

### 3.2. API endpoints đề xuất

Giữ endpoint hiện tại tương thích, có thể mở rộng hoặc tách endpoint có tên rõ ràng:

| Endpoint | Mục tiêu | Phương thức |
|---|---|---|
| `GET /api/youtube/home` | Feed phổ biến theo region/category | `videos.list chart=mostPopular` |
| `GET /api/youtube/search` | Search video query đầy đủ + pagination | `search.list` + optional `videos.list` hydration |
| `GET /api/youtube/suggest` | Gợi ý từ khóa/video ngắn | Local history + `search.list maxResults=5` |
| `GET /api/youtube/video/[videoId]` | Metadata cho trang watch | `videos.list id=videoId` |
| `GET /api/youtube/categories` | Category theo region | `videoCategories.list` |

Không nhất thiết phải tạo route riêng nếu app có convention khác, nhưng các mode phải có schema/response tách bạch và dễ test.

### 3.3. Server-only API key

- Dùng `process.env.YOUTUBE_API_KEY` trong Route Handler server-side.
- Không đặt `NEXT_PUBLIC_YOUTUBE_API_KEY`.
- Không đưa API key vào URL được render ở client hoặc response JSON.
- Cập nhật `.env.example` với tên biến hiện tại và tài liệu setup; không đưa secret thật vào Git.
- Giới hạn API key trong Google Cloud Console theo YouTube Data API v3.
- Bảo vệ route bằng validation, query length limit, maxResults allowlist, rate limiting phù hợp và cache.

### 3.4. Search endpoint parameters

Gợi ý:

- `q`: trim, min 1 hoặc 2 chars, max 100–150 chars.
- `type=video` (chỉ video nếu trang này render video cards).
- `part=snippet`.
- `maxResults=20` (allowlist 10/20/25, không nhận arbitrary lớn).
- `regionCode=VN` mặc định, validate 2 ký tự.
- `relevanceLanguage=vi` mặc định; cho phép user đổi locale nếu app đã hỗ trợ.
- `order=relevance` mặc định; cho phép `date`, `viewCount` nếu cần.
- `pageToken` optional; chỉ pass token do YouTube trả về và không tự fabricate.
- `videoCategoryId` optional; validate theo danh mục API đã lấy.
- `safeSearch` theo lựa chọn app/region, default moderate.

### 3.5. Hydrate video metadata

`search.list` không chứa đầy đủ view count và duration. Quy trình:

1. Gọi `search.list` để lấy `videoId` và `snippet`.
2. Batch ID tối đa 50 video/lần qua `videos.list` với `part=snippet,contentDetails,statistics`.
3. Merge theo videoId, giữ thứ tự của search results (không dùng thứ tự response `videos.list` thay cho thứ tự tìm kiếm).
4. Parse `contentDetails.duration` ISO 8601 thành seconds và format trên client.
5. Format `statistics.viewCount` bằng locale; nếu API không trả statistic, hiển thị `—` hoặc bỏ field, không tự bịa.
6. Giữ `publishedAt` dạng ISO 8601; format thành relative/local date trong UI.
7. Optional: batch `channels.list(part=snippet,id=...)` lấy avatar channel nếu muốn. Nếu thêm request này, phải batch unique `channelId` và cache hợp lệ.

Model đề xuất:

```ts
export interface YouTubeVideoItem {
  videoId: string;
  title: string;
  description?: string;
  channelId: string;
  channelTitle: string;
  channelThumbnailUrl?: string;
  thumbnailUrl: string;
  publishedAt?: string; // ISO 8601
  durationSeconds?: number;
  viewCount?: number;
  likeCount?: number;
  commentCount?: number;
  categoryId?: string;
  liveBroadcastContent?: 'live' | 'upcoming' | 'none';
  embeddable?: boolean;
  metadataFetchedAt: number;
}

export interface YouTubeSearchResponse {
  items: YouTubeVideoItem[];
  nextPageToken?: string;
  prevPageToken?: string;
  source: 'youtube-api' | 'curated-official';
  notice?: string;
  query?: string;
  regionCode?: string;
}
```

Không bắt buộc lưu tất cả field nếu API không cung cấp. `metadataFetchedAt` để kiểm soát cache/refresh.

### 3.6. Homepage feed

- Sử dụng `videos.list` với `chart=mostPopular`, `regionCode=VN`, `maxResults=20–25`, `part=snippet,contentDetails,statistics`.
- Dùng `videoCategoryId` khi user chọn category; category list lấy từ `videoCategories.list` theo region.
- Có thể tạo section Popular, Music, Gaming, Technology, News... dựa trên category/queries, nhưng không gọi là recommendation cá nhân hóa nếu không có dữ liệu recommendation.
- Khi category không tồn tại hoặc API trả 0 items, fallback về Popular/Explore và hiển thị notice.
- Không seed dữ liệu động thành curated static list rồi trình bày như kết quả mới.

### 3.7. API quota, cache và data retention

- `search.list` tiêu thụ quota đáng kể hơn nhiều method list đơn giản. Không gọi trên mỗi ký tự; debounce, local suggestions, TanStack Query cache và server response cache là bắt buộc.
- Dùng `maxResults=5` cho suggestions và `20` cho search page.
- `staleTime` đề xuất: search results 3–5 phút; home feed 5–10 phút; video metadata 5–15 phút (tùy nhu cầu và quota).
- Server cache phải có key chuẩn hóa theo endpoint + query + category + region + pageToken.
- Theo YouTube Developer Policies, API Data có giới hạn lưu trữ/refresh tối đa 30 ngày trong các trường hợp được áp dụng; phải thiết kế cơ chế refresh/delete. Không giữ thống kê/metadata API trong IndexedDB vô thời hạn.
- Với local bookmark, ưu tiên lưu videoId, user-created label và timestamp. Metadata snapshot lưu cùng `metadataFetchedAt`, tự refresh/xóa trước khi quá hạn chính sách.
- Không dùng YouTube API data để xây profile người dùng hoặc recommendation không được phép.

---

## 4. Autocomplete UI specification

### 4.1. States

`YouTubeSearchAutocomplete` cần có các trạng thái:

- `closed`: input chưa focus.
- `recent`: focus nhưng query rỗng, hiển thị recent searches / suggested topics.
- `typing`: query đang được debounce.
- `loading`: đang gọi remote suggestion.
- `results`: danh sách suggestions.
- `empty`: không có matching suggestion.
- `error`: remote call lỗi; vẫn giữ local recent suggestions.

### 4.2. Keyboard & accessibility

- `ArrowDown` / `ArrowUp`: di chuyển active option.
- `Enter`: chọn active suggestion; nếu không active option thì submit query.
- `Escape`: đóng popover; không xóa input.
- `Tab`: hành vi focus bình thường, không trap trong popover.
- `aria-expanded`, `aria-controls`, `aria-activedescendant`, role combobox/listbox/option đúng chuẩn.
- Khi chọn suggestion, đóng popover và cập nhật URL/query.
- Không để pointer click và keyboard selection bị lệch state.

### 4.3. Debounce and cancellation

- Debounce 300–400ms.
- Bỏ qua query < 2 ký tự (trừ exact recent history).
- Dùng `AbortController` để cancel request trước khi query mới được phát.
- Không tạo nhiều query song song khi người dùng gõ liên tục.
- Dùng TanStack Query với `queryKey: ['youtube-suggest', normalizedQuery, regionCode]`.
- `enabled` false khi popover đóng hoặc query chưa đủ dài.
- Không gọi suggestion request khi user paste URL; nhận diện URL và route trực tiếp.

### 4.4. Suggestion presentation

Gợi ý hiển thị theo nhóm:

- **Recent searches**: icon history, text query.
- **Search suggestions**: icon search, phrase.
- **Matching videos**: thumbnail nhỏ, title, channel title, duration nếu có.

Click query suggestion => search results. Click matching video => official watch page. Không tự autoplay.

---

## 5. Music page integration

### 5.1. Route & state

Giữ route `/music`. Thêm sub-view/tabs:

```text
/music
  ├── Library
  └── YouTube Music Search
```

Có thể giữ tab state trong query param (`?tab=youtube`) nếu muốn share deep link; không làm hỏng route hiện tại.

### 5.2. YouTube Music search request

- Query qua API server-side, không gọi Data API trực tiếp từ client bằng key.
- `type=video`.
- Dùng category Music ID lấy từ `videoCategories.list` theo `regionCode=VN`; cache category IDs, không assume cứng nếu API thay đổi.
- Có thể thêm keyword helper như `official audio`, `music video`, `live performance` theo lựa chọn người dùng; không tự thay đổi query để làm sai ý tìm kiếm.
- Sort relevance mặc định; option date/viewCount nếu cần.
- Debounce 300–400ms, cache theo query.

### 5.3. Result actions

Mỗi result card:

- Thumbnail + duration.
- Title, channel, views, published date.
- Primary action `Watch` -> `/youtube/watch/[videoId]`.
- Secondary action `Save link` -> YouTube bookmarks.
- External action `Open YouTube` -> `https://www.youtube.com/watch?v=...`.

Không cung cấp:

- `Play audio` gọi audio service.
- `Add to audio queue`.
- `Download MP3`/`Download video`.
- Background playback.
- Lưu YouTube result thành `TrackRecord` (chỉ sau khi tải file audio về OPFS).

### 5.4. Playlist separation

- Playlist audio trong Music vẫn chỉ chứa `TrackRecord` có audio source hợp lệ.
- YouTube collection/bookmark dùng entity/store riêng (có thể tận dụng `youtubeBookmarks` hiện có).
- Không cho `addTrackToPlaylist()` nhận `YouTubeVideoItem` hoặc videoId YouTube.
- Nếu muốn một danh sách "YouTube Music Links", tạo collection riêng theo video IDs, không dùng Music audio queue.

---

## 6. Downloader behavior and provider expansion

### 6.1. Policy guard (đã cập nhật)

**Quyết định sản phẩm hiện tại (thay thế mục 0.1.3 / 0.2 / 0.3):** downloader được phép tải nội dung YouTube. Guard `YOUTUBE_OFFICIAL_PLAYER_ONLY` đã bị xoá khỏi `policyRegistry`, `workerRpcClient`, `extractorCapabilities` và `/downloads`. Các mục 0.1–0.3, 2.4 và 11.1 bên dưới được giữ lại như lịch sử quyết định ban đầu, không còn hiệu lực.

`evaluateSourcePolicy()` vẫn phải luôn chạy trước `PROVIDERS.find()` để chặn URL không hợp lệ, mạng private/loopback và SSRF.

Pseudo-flow:

```ts
const policy = evaluateSourcePolicy(rawUrl);
if (!policy.allowed || !policy.parsedUrl) {
  return createBlockedDescriptor(policy);
}
const provider = findProvider(policy.parsedUrl);
return provider.inspect(policy.parsedUrl, signal);
```

Với YouTube URL: policy cho phép, `providerRegistry` rơi xuống `YtDlpProvider` (cuối chuỗi) và gọi server-side extractor.

### 6.2. Kiến trúc extractor đã triển khai

```text
modules/downloader/
  providers/
    directHttpProvider.ts     # file trực tiếp; trả FORMATS_UNSUPPORTED cho text/html
    ytDlpProvider.ts          # chọn engine: browser (JSPI) trước, server fallback
  extractors/
    ytDlpMap.ts               # map info dict → descriptor (dùng chung client + server)
    ytDlpClient.ts            # Pyodide + ffmpeg.wasm trong Worker của tab
    ytDlpExtractor.ts         # Pyodide server-side (fallback)
app/api/downloader/
  inspect/route.ts            # POST → format list (fallback)
  fetch/route.ts              # GET → stream file đã tải/merge (fallback)
app/api/ytdlp-proxy/route.ts  # proxy same-origin cho yt_dlp trong browser
scripts/sync-ytdlp-vendor.mjs # copy runtime yt-dlp-wasm sang public/vendor (postinstall)
```

- **Mặc định chạy client-side**: `ytDlpProvider.inspect()` gọi `extractMediaInBrowser()` khi browser có JSPI (`WebAssembly.Suspending` + `promising`); engine Pyodide + ffmpeg.wasm nằm trong Dedicated Worker cùng origin, bytes không rời máy. File đã merge được ghi thẳng vào OPFS (`job.engine = 'client'`, `sourceUrl = canonicalUrl`).
- **Fallback server-side** khi thiếu JSPI hoặc lần init client lỗi (43 MB WASM tải hỏng, proxy chết): provider rơi về `/api/downloader/inspect`, job có `engine = 'server'` và đi qua `/api/downloader/fetch`.
- `BEST_MERGED_FORMAT_ID = 'bestvideo*+bestaudio/best'` đứng đầu danh sách; merge bằng ffmpeg.wasm (client) hoặc ffmpeg server.
- `resumeData.acceptsRanges = false` cho cả hai engine: client chạy một lượt, server chạy lại yt-dlp mỗi request.
- Chỉ tải nguồn công khai; không DRM, không bypass paywall/login. Client path giới hạn bởi RAM của tab (file về dưới dạng một `Uint8Array`).

### 6.3. CORS và URL validation

- YouTube CDN không trả `Access-Control-Allow-Origin` nên `yt_dlp` trong browser phải đi qua proxy. Mặc định là route same-origin `/api/ytdlp-proxy` (chặn cross-site bằng `Sec-Fetch-Site`, chặn private/loopback/cloud metadata bằng `assertSafeRemoteUrl`); đặt `NEXT_PUBLIC_YTDLP_PROXY_URL` (+ `NEXT_PUBLIC_YTDLP_PROXY_KEY`) để trỏ sang Cloudflare Worker tự host nếu muốn giữ traffic ngoài server này.
- Proxy tuân theo contract của `yt-dlp-wasm`: `?url=`, `X-Ytdlp-Headers`, và trả `X-Ytdlp-Status` / `X-Ytdlp-Reason` / `X-Ytdlp-Response-Headers`; redirect không follow để yt-dlp tự xử lý.
- Temp dir của yt-dlp server được dọn sau khi stream đóng/lỗi/abort; đã smoke-test không còn leftover.
- Không đưa cookies/secret vào client logs hoặc IndexedDB plaintext.

---

## 7. Component architecture

Tận dụng `components/ui/*`, `components/shared/*`, `modules/youtube/*` và pattern hiện tại. Không viết lại App Shell.

### 7.1. Shared UI components đề xuất

```text
components/shared/youtube/
  youtube-search-bar.tsx
  youtube-search-autocomplete.tsx
  youtube-category-chips.tsx
  youtube-video-card.tsx
  youtube-video-grid.tsx
  youtube-video-row.tsx
  youtube-video-metadata.tsx
  youtube-channel-avatar.tsx
  youtube-results-skeleton.tsx
```

Tên có thể thay đổi theo convention trong repo; ưu tiên reuse `Artwork`, `IconButton`, `EmptyState`, `StatusBadge`, `DropdownMenu`, `Popover`, `Tooltip`, `Button`, `Input`.

### 7.2. YouTube module structure

```text
modules/youtube/
  domain/
    types.ts
    schemas.ts
  policies/
    youtubePolicyGuard.ts
  services/
    youtubeCatalog.ts
    youtubeSearchService.ts
    youtubeHistoryService.ts
    youtubeMetadataService.ts
  hooks/
    use-youtube-home.ts
    use-youtube-search.ts
    use-youtube-suggestions.ts
    use-youtube-video.ts
  components/
    youtube-search-bar.tsx
    youtube-autocomplete.tsx
    youtube-category-filter.tsx
    youtube-video-card.tsx
    youtube-video-grid.tsx
    youtube-video-row.tsx
```

Nếu repo không dùng module-level hooks pattern, giữ cấu trúc nhỏ hơn; tránh tạo quá nhiều abstraction chỉ cho một page.

### 7.3. API route organization

```text
app/api/youtube/
  home/route.ts
  search/route.ts
  suggest/route.ts
  video/[videoId]/route.ts
  categories/route.ts
```

Có thể tiếp tục dùng `app/api/youtube/search/route.ts` và thêm `mode`, nhưng nên giữ response schemas riêng cho `home`, `search`, `suggest`, `video` để frontend không phải đoán shape.

---

## 8. Cache, IndexedDB and data model

### 8.1. TanStack Query

Query keys đề xuất:

```ts
['youtube-home', regionCode, categoryId]
['youtube-search', normalizedQuery, regionCode, categoryId, order, pageToken]
['youtube-suggest', normalizedQuery, regionCode]
['youtube-video', videoId]
['youtube-categories', regionCode]
```

- Stale times có cấu hình riêng.
- Infinite query có thể sử dụng `useInfiniteQuery` với `nextPageToken`.
- Không cache lỗi hoặc empty response như success data dài hạn.
- Retry có giới hạn cho lỗi tạm thời; không retry 403 quota/invalid API key liên tục.

### 8.2. Dexie

Kiểm tra schema trong `storage/db/mediaDb.ts`. Mở rộng có migration version mới, không xóa dữ liệu cũ.

Entities gợi ý:

- `youtubeSearchHistory`: `{ id, query, searchedAt, locale }`.
- `youtubeBookmarks`: lưu `videoId`, `addedAt`, customLabel; cached metadata phải có `metadataFetchedAt` và TTL.
- `youtubeCollections` (optional): collections của video IDs, không phải audio playlist.

Không ghi file bytes YouTube vào OPFS. Không cache video thumbnails/data lâu hơn chính sách cho phép. Thực hiện refresh/delete metadata cũ định kỳ.

### 8.3. Local search history

- Giới hạn 20–50 recent queries.
- Cho phép clear one/all.
- Không lưu raw private user query nếu user tắt history.
- Không đẩy history lên backend nếu chưa có đồng bộ và consent.

---

## 9. Error and empty states

Map error code sang UI message có hành động:

| Code | UI message | Action |
|---|---|---|
| `YOUTUBE_OFFICIAL_PLAYER_ONLY` | Chỉ còn trong Music/video playback boundary: YouTube không phát qua audio/video engine nội bộ. | Open Official Player |
| `YOUTUBE_API_KEY_MISSING` | Live YouTube search chưa được cấu hình. Đang hiển thị dữ liệu mẫu. | Show config notice |
| `YOUTUBE_QUOTA_EXCEEDED` | YouTube API đã hết quota hiện tại. | Retry later / show cached recent feed |
| `YOUTUBE_API_UNAVAILABLE` | Không thể kết nối YouTube API. | Retry |
| `YOUTUBE_VIDEO_UNAVAILABLE` | Video không tồn tại, bị giới hạn hoặc không thể nhúng. | Open YouTube / Back to search |
| `EXTRACTOR_UNAVAILABLE` | Website này chưa có extractor tương thích. | Use supported direct media link |
| `CORS_BLOCKED` | Website không cho phép browser đọc nguồn media trực tiếp. | Explain, do not silently proxy |
| `DRM_OR_PROTECTED_MEDIA` | Nội dung được bảo vệ/DRM không thể tải. | No bypass |

Không để người dùng thấy raw stack trace hoặc technical enum duy nhất. Có thể hiển thị mã lỗi ở phần details/diagnostics.

---

## 10. Implementation phases

### Phase A — Data API and domain model

1. Rà soát model hiện tại trong `youtubeCatalog.ts`.
2. Tạo Zod schemas cho query params và response.
3. Nâng cấp `/api/youtube/search` với pagination, regionCode, category, order.
4. Thêm `videos.list` hydration cho duration/views/statistics.
5. Thêm `/api/youtube/home` dùng `videos.list chart=mostPopular`.
6. Thêm `/api/youtube/video/[videoId]` metadata detail.
7. Giữ API key server-only và fallback curated rõ ràng.

**Acceptance:**
- Search returns live items when API key exists.
- Results contain title, channel, thumbnails, duration, views, published date where API supplies them.
- Order of search results is preserved after hydration.
- No key/API error returns a clearly labeled curated fallback.
- Invalid inputs are rejected and don't call Google API.

### Phase B — Autocomplete and YouTube Home UI

1. Build reusable `YouTubeSearchBar` and `YouTubeAutocomplete`.
2. Add local recent history in Dexie.
3. Add remote matching suggestions after debounce and cancellation.
4. Build category chips and home feed sections.
5. Build reusable video card/grid/row and skeleton.
6. Add infinite loading/pagination.

**Acceptance:**
- Suggestions show on focus from local history.
- Remote request only after minimum chars and debounce.
- Old request cancels when query changes.
- Keyboard and screen reader interactions work.
- Home uses real API feed, not hardcoded curated data presented as fresh feed.

### Phase C — Watch page metadata

1. Fetch metadata by videoId.
2. Render metadata and related items.
3. Keep official player visible and untouched.
4. Add bookmark with 30-day metadata cache/refresh behavior.

**Acceptance:**
- Non-curated video displays real title/channel/thumbnail if public metadata is available.
- Unavailable video shows valid error state.
- IFrame playback remains official and visible.
- No custom audio player is introduced on watch page.

### Phase D — Music YouTube Search

1. Add Library / YouTube Music Search tabs.
2. Add music-category query and genre/search suggestions.
3. Reuse YouTube search hooks and result components.
4. Selection opens official watch route.
5. Save result into YouTube bookmark/collection only.

**Acceptance:**
- Search can be initiated from `/music` without entering a URL.
- Clicking result always opens official YouTube Viewer.
- No YouTube result enters `TrackRecord`, audio queue or GlobalAudioPlayer.
- Local music, direct audio and RSS podcast flows continue working.

### Phase E — Downloader provider expansion (đã cập nhật)

1. `evaluateSourcePolicy()` vẫn chạy trước `PROVIDERS.find()` để chặn URL sai/private/loopback/SSRF.
2. YouTube URL được nhận và xử lý bởi `YtDlpProvider`: engine browser (JSPI + ffmpeg.wasm) mặc định, `/api/downloader/inspect` là fallback.
3. Giữ Direct HTTP, HLS, RSS provider hiện tại; direct HTTP trả `FORMATS_UNSUPPORTED` cho `text/html` để fallback.
4. Client-side download/merge ghi thẳng vào OPFS; server-side `/api/downloader/fetch` stream file đã merge khi fallback.
5. Tests chứng minh unsupported/DRM/private vẫn bị chặn.

**Acceptance:**
- Mọi biến thể YouTube URL đều inspect và tải được (xem §6.1).
- URL private/loopback/cloud-metadata vẫn bị `assertSafeRemoteUrl` chặn.
- Supported URL ngoài YouTube vẫn inspect/download bình thường.
- Unknown provider trả `EXTRACTOR_UNAVAILABLE`.
- Unknown providers return `EXTRACTOR_UNAVAILABLE`, not YouTube policy error.

### Phase F — Quality, privacy and compatibility

1. Run `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`.
2. Test Android Chrome installed PWA, mobile browser, tablet and desktop.
3. Test API quota/rate limiting/cache behavior.
4. Verify YouTube API data refresh/delete rules.
5. Update README and docs roadmap.

---

## 11. Required test matrix

### 11.1. YouTube URL guard tests

Test URL variants:

- `https://www.youtube.com/watch?v=VIDEO_ID`
- `https://youtu.be/VIDEO_ID`
- `https://m.youtube.com/watch?v=VIDEO_ID`
- `https://music.youtube.com/watch?v=VIDEO_ID`
- `https://www.youtube.com/shorts/VIDEO_ID`
- `https://www.youtube.com/live/VIDEO_ID`
- `https://www.youtube.com/embed/VIDEO_ID`
- `https://www.youtube.com/playlist?list=PLAYLIST_ID`
- `https://www.youtube-nocookie.com/embed/VIDEO_ID`

`isYouTubeUrl`/`parseYouTubeUrl` must recognise each variant for feed and playback routing. Downloader paths no longer block YouTube (see §6.1); the Extractors must still reject private/loopback URLs.

### 11.2. YouTube API tests

- Missing API key.
- Invalid API key.
- Quota exceeded.
- Empty search.
- Query normalization and length limit.
- Search `nextPageToken` preserved.
- `videos.list` hydration partial/missing item handling.
- Duration parser handles `PT1H2M3S`, `PT4M`, `PT45S`.
- `viewCount` formatting and missing stats.
- Category unsupported by VN fallback.
- 429/5xx retry behavior and cache fallback.

### 11.3. Autocomplete tests

- Focus empty input shows local recent terms.
- Query shorter than threshold doesn't call remote API.
- Debounce works.
- Request A canceled when query B typed.
- ArrowUp/Down/Enter/Escape works.
- URL paste routes to viewer, doesn't query API.
- Screen reader labels and active-descendant state.

### 11.4. Music separation tests

- Search YouTube Music via Data API.
- Select result -> `/youtube/watch/[videoId]`.
- `audioPlaybackService` never receives YouTube URL.
- YouTube search result never written as a `TrackRecord`; only a downloaded audio file becomes one.
- Existing local file, RSS, direct audio still play.
- YouTube URL manually submitted to direct-audio modal is rejected.

### 11.5. Downloader tests

- YouTube URL short/standard/music/shorts/live/channel/playlist are accepted and resolved by the server-side extractor.
- Direct HTTP, RSS and unencrypted HLS continue to work.
- DRM/encrypted HLS blocked.
- private/local host blocked.
- Merge pseudo-format and audio-only format both stream a playable file.
- unknown site without provider returns informative unsupported status.

---

## 12. AI coding agent execution instructions

Before changing code:

1. Read `README.md`, `docs/TM-Media-PWA-Architecture-v1.md`, `docs/TM-Media-PWA-UI-Design-System-v1.md`, `docs/ROADMAP-NEXT-PHASES.md`.
2. Inspect current files listed in §1 from the current branch, not from old generated docs.
3. Run baseline `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build` and record existing failures before implementation.
4. Preserve existing local Music library, Podcast RSS, global audio player, OPFS transfer manager, PWA shell, theme/i18n and Downloader policy isolation.
5. Do not rewrite the project or replace dependency stack.

Implementation rules:

- Work in small phases/commits. Do not combine large refactors of YouTube, Music and Downloader into one change.
- Reuse TanStack Query, Dexie, existing Radix/shadcn-style components, `Artwork`, `EmptyState`, `IconButton`, `Tooltip`, `Popover`, `DropdownMenu` and existing formatters.
- Keep API key on server only.
- Put all YouTube API calls behind typed server-side services; do not call Google API from random components.
- Keep YouTube metadata model separate from audio `TrackRecord`.
- Keep one canonical YouTube host/URL guard for feed/playback routing; it must not block downloads anymore.
- Do not implement cookie theft or DRM bypass.
- Do not require YouTube extraction/autocomplete endpoints when the official Data API is configured.
- Use `videos.list` and `search.list` according to their documented API parameters.
- Handle API quota, pagination, missing metadata, unavailable videos and 30-day data refresh/delete lifecycle.
- Do not claim YouTube API search results are personalized recommendations.
- Ensure UI is responsive and keyboard accessible.
- Update tests and docs with each phase.

Before declaring complete:

1. Run typecheck, lint, all Vitest tests and production build.
2. Add new regression tests for every guard/policy boundary.
3. Check bundle size; do not import worker/WASM into initial YouTube/music bundle.
4. Manually test Android Chrome PWA, especially mobile autocomplete focus/keyboard and YouTube iframe dimensions.
5. Summarize files changed, API variables added, tests run, known limitations and deployment steps.

---

## 13. API reference links

Use official and current Google documentation; do not rely on undocumented endpoints:

- YouTube Data API `search.list`: https://developers.google.com/youtube/data/reference/rest/v3/search/list
- YouTube Data API `videos.list`: https://developers.google.com/youtube/data/reference/rest/v3/videos/list
- YouTube Data API `videoCategories.list`: https://developers.google.com/youtube/data/reference/rest/v3/videoCategories/list
- YouTube Data API videos / mostPopular guide: https://developers.google.com/youtube/data/guides/implementation/videos
- YouTube API Services Developer Policies: https://developers.google.com/youtube/terms/developer-policies
- Complying with YouTube Developer Policies: https://developers.google.com/youtube/terms/developer-policies-guide
- YouTube API Services Terms: https://developers.google.com/youtube/terms/api-services-terms-of-service

## 14. Definition of Done

- `/youtube` behaves as a polished discovery homepage with dynamic feed, category filters, full search, autocomplete-like suggestions, video metadata and pagination.
- Search result cards show real data when YouTube API is available; fallback content is clearly identified.
- `/youtube/watch/[videoId]` displays current metadata and official embedded player.
- `/music` can search YouTube music videos without entering URLs; selecting a result opens official YouTube Viewer.
- YouTube result is never treated as a background audio track and never enters audio player queue.
- `/downloads` accepts YouTube URLs through the server-side yt-dlp extractor, lists formats, and streams the finished file into OPFS.
- `YOUTUBE_OFFICIAL_PLAYER_ONLY` no longer exists; the guard was removed by product decision (see §6.1). Non-YouTube providers and the Music library remain functional.
- Tests, lint, typecheck and production build pass.

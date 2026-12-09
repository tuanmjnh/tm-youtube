# TM-Youtube — Full App Optimization & Unified Player Implementation Spec v1

> **Ngày rà soát:** 2026-12-09  
> **Repository:** https://github.com/tuanmjnh/tm-youtube  
> **Branch:** `main`  
> **Reviewed HEAD:** `299e5a1d14682a5e82da9e8177d5ed3ecadcaeb0`  
> **Nền tảng:** Next.js App Router, React 19, TypeScript, Tailwind CSS v4, Android-first PWA  
> **Mục tiêu:** Tối ưu toàn ứng dụng, hoàn thiện một hệ thống player thống nhất cho Audio và Video, sửa lỗi phát đồng thời nhiều nguồn, cải thiện thao tác tua bằng một thanh seek dài có thể kéo trực tiếp.  
> **Đối tượng thực hiện:** AI coding agent (Google AI Studio, Codex, OpenCode hoặc agent tương đương).

---

## 0. Chỉ dẫn bắt buộc cho AI coding agent

Đọc toàn bộ tài liệu này trước khi chỉnh sửa. Sau đó đọc lại mã nguồn tại branch `main` vì tài liệu mô tả snapshot đã rà soát ngày 2026-12-09; không giả định repository vẫn đứng yên ở commit trên.

### Nguyên tắc thực hiện

1. **Không xây lại ứng dụng từ đầu.** Repository đã có nhiều phần kiến trúc tốt: Next.js App Router, Zustand, TanStack Query, Dexie, OPFS, Worker RPC, HLS.js lazy loading, `PlayerCoordinator`, các adapter và `PlayerHost`.
2. **Không thay đổi trải nghiệm Listen hiện tại trong đợt này.** Giữ nguyên hành vi hiện có: người dùng nhấn Listen, engine chạy client-side, tạo track/cache OPFS và phát bằng audio service. Nhiệm vụ là đưa quyền điều khiển playback về một nơi thống nhất, không viết lại extractor hoặc xóa dữ liệu người dùng.
3. **Không thêm Video.js, Vidstack, Plyr hoặc Shaka chỉ để sửa player.** Thiết kế hiện tại đã chọn native `<audio>` / `<video>`, YouTube IFrame Player API và `hls.js` được lazy-load. Tiếp tục theo lựa chọn này trừ khi có benchmark chứng minh cần đổi.
4. **Không dùng một thẻ HTML duy nhất cho mọi loại media.** Dùng một player shell, một state model, một coordinator và nhiều adapter tương ứng với nguồn media.
5. **Chỉ được có một nguồn phát active tại một thời điểm.** Không được để audio tiếp tục phát ngầm khi người dùng chuyển sang video hoặc ngược lại.
6. Không xóa hoặc migrate OPFS/Dexie data tự động. Bất kỳ thao tác cleanup nào phải kiểm tra metadata, có phạm vi rõ ràng và không làm mất file người dùng.
7. Không cache stream URL có chữ ký, URL media tạm thời hoặc media bytes trong Service Worker cache. Không đưa WASM/FFmpeg vào initial app bundle hoặc precache mặc định.
8. Không bỏ qua typecheck, lint, unit tests, build hoặc các kiểm thử chuyển đổi player được yêu cầu trong tài liệu.
9. Không hardcode thông báo người dùng mới bằng tiếng Anh; dùng i18n hiện tại (`useT()` / `lib/i18n.ts`) và bổ sung đủ `vi` + `en`.
10. Trước khi sửa một file, kiểm tra thay đổi hiện tại trong file đó; không ghi đè những thay đổi mới hơn.

### Definition of Done

- Tắt được nguồn phát cũ trước khi nguồn mới bắt đầu.
- Listen → Video, Video → Listen, Audio → Video, Video → Audio đều hoạt động ổn định.
- Không còn trường hợp mini-player biến mất trong khi audio vẫn phát.
- Video được chọn từ thẻ có thử autoplay; khi browser/YouTube chặn autoplay phải hiện nút Play, không giả trạng thái đang phát.
- Có một thanh tua dài, kéo được trên desktop và mobile; bỏ thanh tiến trình mảnh trùng lặp.
- Player dock dùng chung cho audio và video, điều khiển đúng adapter đang active.
- Giữ nguyên queue, OPFS, playback history và tính năng Listen hiện tại.
- Tất cả các gate kiểm thử cuối tài liệu đạt.

---

## 1. Tóm tắt quyết định kiến trúc

### 1.1 Có thể dùng chung một player cho Video và Music không?

**Có — dùng chung ở cấp độ trải nghiệm, giao diện điều khiển, trạng thái và bộ điều phối. Không dùng chung một media element duy nhất.**

Một `<audio>` không thể thay thế YouTube IFrame Player. Một `<video>` cũng không thể trở thành audio engine có queue/Media Session/OPFS của app. Mỗi nguồn có cơ chế riêng, nhưng người dùng cần cảm nhận đó là một player duy nhất.

| Nguồn | Engine | Điều khiển qua |
|---|---|---|
| YouTube video | YouTube IFrame Player API chính thức, hiển thị trực tiếp trong player surface | `youtubeIframeAdapter` |
| Audio/Listen/OPFS/local audio/direct audio | `audioPlaybackService` sở hữu HTMLAudioElement | `directAudioAdapter` |
| HLS audio hợp lệ | HTMLAudioElement + `hls.js` lazy-loaded | nhánh HLS của `directAudioAdapter` |
| Video local/OPFS/direct video/HLS video | HTMLVideoElement + adapter HLS hiện có | `htmlVideoAdapter` |

**Một Unified Player Shell** cung cấp metadata, trạng thái, Play/Pause, Seek, Volume, Mute, progress và các tính năng theo capability. Player surface chọn renderer phù hợp với nguồn.

YouTube vẫn phải có vùng phát iframe hiển thị, không biến thành audio player ẩn. Giữ đầy đủ controls/branding/behavior tiêu chuẩn của YouTube trong iframe; các controls chung của app (nếu hiển thị thêm) đặt bên ngoài iframe, không phủ lên vùng player.

### 1.2 Giữ chế độ Listen hiện tại

Không đổi flow tạo track/cache hiện tại trong đợt tối ưu này. Điểm cần sửa là **điểm bàn giao sang player**:

- Hiện tại `listenToYouTubeVideo()` gọi trực tiếp `audioPlaybackService.playTrack()`.
- Các track khác được chọn qua `playerCoordinator.selectTrack()`.
- Vì Listen đi vòng ngoài coordinator, coordinator không biết audio engine đang active. Khi người dùng chọn YouTube video, coordinator không có audio adapter để dừng.
- `GlobalAudioPlayer` lại ẩn khi `sourceKind` là `youtube-embed` hoặc `video`, dẫn đến audio có thể vẫn phát nhưng giao diện điều khiển đã biến mất.

AI phải sửa để mọi điểm bắt đầu playback đi qua cùng một coordinator. `audioPlaybackService` vẫn giữ trách nhiệm kỹ thuật của audio engine; nó không tự quyết định nguồn phát toàn app.

### 1.3 Không đảm bảo autoplay tuyệt đối

Khi người dùng nhấn một video card, app phải thử bắt đầu video ngay. Tuy nhiên YouTube IFrame Player hoặc browser có thể chặn autoplay. Trường hợp bị chặn phải hiện nút Play rõ ràng và giữ trạng thái `blocked`/`paused`; không được giả lập `playing`.

Đối với deep link `/?v=...` mở trực tiếp hoặc reload trang không có user gesture, không tự động phát. Hiển thị player và nút Play.

---

## 2. Kết quả rà soát repository hiện tại

### 2.1 Stack và kiến trúc đã có

- Next.js App Router + React 19 + TypeScript.
- Tailwind CSS v4, Radix UI, component UI dùng chung.
- Zustand cho trạng thái player/preferences/UI.
- TanStack Query cho metadata và discovery feed.
- Dexie/IndexedDB cho metadata, playlists, queue/history/download jobs.
- OPFS cho media file và download fragments.
- `hls.js` đã có trong dependencies và được lazy import.
- `@project516/yt-dlp-wasm` chạy trong Worker; không được tải vào initial route bundle.
- PWA app shell và Service Worker riêng.

### 2.2 Player code hiện có

| File | Vai trò hiện tại | Hướng xử lý |
|---|---|---|
| `modules/player/controller/playerCoordinator.ts` | Điều phối một adapter active, giữ generation/inflight guard | Giữ và hoàn thiện; không tạo coordinator thứ hai |
| `modules/player/domain/playbackSource.ts` | Union `youtube-embed`, `audio`, `video`, capabilities | Bổ sung snapshot/current source nếu cần |
| `modules/player/domain/playbackAdapter.ts` | Contract attach/play/pause/stop/seek/volume/mute/destroy | Bổ sung lifecycle semantics an toàn khi chuyển nguồn |
| `modules/player/adapters/directAudioAdapter.ts` | Bridge sang `audioPlaybackService`, nhánh HLS audio | Giữ; chỉnh pause/deactivate để không xóa queue khi chuyển nguồn |
| `modules/player/adapters/youtubeIframeAdapter.ts` | YouTube IFrame Player API adapter | Sửa attach chờ `onReady`, autoplay và update video |
| `modules/player/adapters/htmlVideoAdapter.ts` | HTMLVideoElement + standalone video adapter | Giữ và chuẩn hóa progress/capabilities |
| `components/player/player-host.tsx` | Mount host lâu dài ở app shell | Giữ; hiển thị video surface + trạng thái phù hợp |
| `components/media/global-audio-player.tsx` | Mini-player audio và expanded player/queue | Nâng cấp thành Unified Player Dock, dùng coordinator |
| `modules/music/playback/audioPlaybackService.ts` | Audio singleton, Media Session, queue, repeat/shuffle/sleep, OPFS | Giữ nguyên các tính năng; tách trách nhiệm orchestration khỏi service |
| `components/shared/youtube/youtube-theater.tsx` | In-place theater `/?v=` | Chuyển selection từ user click vào coordinator trực tiếp |
| `components/app-shell/app-shell.tsx` | Mount `PlayerHost` + `GlobalAudioPlayer` | Giữ persistent host; thay dock bằng unified dock khi hoàn thiện |

### 2.3 Các lỗi/điểm chưa hoàn chỉnh được xác định

#### Lỗi A — Listen không thuộc quyền sở hữu của coordinator

`modules/youtube/services/youtubeLibraryService.ts` gọi `audioPlaybackService.playTrack()` trực tiếp ở cả đường cache OPFS và đường vừa tạo track. Đường này không đăng ký `audio` adapter làm active adapter trong `playerCoordinator`.

Hệ quả: khi chọn video, `playerCoordinator.teardown()` chỉ dừng `active` adapter mà nó biết. Nếu audio đang phát từ Listen qua service trực tiếp thì `active` không phải audio adapter. Store đổi `sourceKind` sang video/YouTube, `GlobalAudioPlayer` bị ẩn, nhưng audio service vẫn đang phát.

#### Lỗi B — `GlobalAudioPlayer` ẩn theo `sourceKind` thay vì render một unified player

Trong `components/media/global-audio-player.tsx`, component return `null` khi source là `youtube-embed` hoặc `video`. Đây là một cách ẩn audio dock, không phải một cơ chế dừng audio engine. Cần thay bằng unified dock đọc `currentSource` và render controls theo capability.

#### Lỗi C — YouTube adapter không chờ `onReady`

`youtubeIframeAdapter.attach()` tạo `new YT.Player(...)` rồi resolve ngay. `playerCoordinator.selectSource()` tiếp tục gọi `adapter.play()` sau khi `attach()` hoàn tất. Việc gọi `playVideo()` có thể xảy ra trước callback `onReady`; lúc đó player chưa sẵn sàng và lệnh phát có thể không được thực thi như mong đợi.

Cần biến `attach()` thành một Promise chỉ resolve khi nhận `onReady` (hoặc reject khi `onError`/timeout). Sau đó coordinator mới ra lệnh play.

#### Lỗi D — User gesture bị mất khi lựa chọn video phụ thuộc vào effect/metadata

Hiện tại card/row dùng Link cập nhật URL; `YouTubeTheater` đợi metadata query xong mới gọi `playerCoordinator.selectSource()` trong `useEffect`. Đây không còn là thao tác phát trực tiếp trong click handler ban đầu, vì vậy browser/YouTube có thể không còn công nhận user activation để autoplay.

Khi người dùng nhấn Watch, phải gọi `playerCoordinator.selectSource()` ngay trong click handler với metadata sẵn có trên card, đồng thời cập nhật `/?v=`. Effect trên page chỉ làm nhiệm vụ khôi phục deep link, không được tạo autoplay không có user gesture.

#### Lỗi E — Audio service đang làm cả nhiệm vụ orchestration

`audioPlaybackService` import `playerCoordinator` và trong `playTrack()` tự gọi `playerCoordinator.stopPlayback()` khi nguồn hiện tại không phải audio. Logic này khiến quyền điều phối bị chia đôi giữa service và coordinator.

Coordinator phải là nơi duy nhất quyết định chuyển nguồn. Service chỉ điều khiển audio element và quản lý queue/session của Music. Tách dependency orchestration ra khỏi service; gọi service thông qua `directAudioAdapter`.

#### Lỗi F — Có hai progress control hiển thị cho một audio player

`GlobalAudioPlayer` hiện có:

- Một progress hairline rất mảnh `h-0.5` ở đầu dock.
- Một `Slider` seek trong hàng controls chỉ hiện ở breakpoint `lg` trở lên.
- Một Slider khác trong expanded player dialog.

Yêu cầu UI mới: chỉ có **một thanh tua chính dạng dài, có thể kéo**, có nhãn thời gian. Xóa hairline `h-0.5`; không hiển thị hai thanh tiến trình đồng thời. Dùng chung một component seekbar cho dock và expanded view.

#### Lỗi G — Chưa thực sự có một control contract dùng chung

`PlayerCoordinator` hiện mới có `selectSource`, `selectTrack`, `stopPlayback`, `togglePlayback`, `getActiveAdapter`, `snapshot`. `GlobalAudioPlayer` vẫn gọi trực tiếp `audioPlaybackService.seek()`, `togglePlayPause()`, `setVolume()`, `toggleMute()`.

Bổ sung các command thống nhất qua coordinator (`play/pause/toggle/seek/setVolume/setMuted`) và dispatch đến active adapter. Các tác vụ queue/repeat/shuffle/sleep chỉ hiển thị khi capability cho phép.

---

## 3. Mô hình player mục tiêu

### 3.1 Data model

Giữ `PlaybackSource` discriminated union hiện tại. Bổ sung metadata active source vào store, tránh lấy title/artwork từ `currentTrack` trong khi video đang active.

Đề xuất:

```ts
export interface PlayerSnapshot {
  source: PlaybackSource | null;
  sourceKind: PlaybackSource['kind'] | null;
  status: PlaybackStatus;
  positionSeconds: number;
  durationSeconds: number;
  volume: number;
  muted: boolean;
  lastError: string | null;
  capabilities: MediaCapabilities | null;
}
```

Trong `PlayerStoreState`:

- Giữ `currentTrack` cho audio queue/session hiện tại.
- Bổ sung `currentSource: PlaybackSource | null` để hiển thị metadata của audio/video/YouTube nhất quán.
- Giữ `sourceKind`, `capabilities`, `status`, `positionSeconds`, `durationSeconds` hiện có.
- Bổ sung `isSeeking`/`seekPreviewSeconds` nếu cần cho UI; không ghi preview vào playback service cho mỗi pointer movement.
- Không lưu `HTMLMediaElement`, `YT.Player`, adapter instance hoặc object URL vào Zustand store.

### 3.2 Coordinator API

Hoàn thiện API theo hướng sau (được phép điều chỉnh tên theo code style, nhưng không được tạo nhiều nơi quản lý nguồn phát):

```ts
interface PlayerCoordinator {
  registerAdapterFactory(kind: PlaybackSource['kind'], factory: () => PlaybackAdapter): void;
  setHostElement(el: HTMLElement | null): void;

  selectSource(
    source: PlaybackSource,
    options?: { autoplay?: boolean; origin?: 'user-action' | 'deep-link' | 'restore' }
  ): Promise<void>;
  selectTrack(track: TrackRecord, queue?: TrackRecord[]): Promise<void>;

  play(): Promise<void>;
  pause(): void;
  togglePlayback(): Promise<void>;
  seek(seconds: number): void;
  setVolume(volume: number): void;
  setMuted(muted: boolean): void;
  stopPlayback(options?: { clearSession?: boolean }): void;

  getActiveAdapter(): PlaybackAdapter | null;
  snapshot(): PlayerStoreState;
}
```

Đây là contract mục tiêu; hãy tránh phá các caller cũ trong khi migrate. Có thể thêm deprecation wrapper rồi xóa sau khi đã tìm và chuyển tất cả call sites.

### 3.3 Invariant — chỉ một nguồn phát

Tại mọi thời điểm:

```text
activeAdapterCount <= 1
activeAudioPlaying && activeVideoPlaying === false
activeAudioPlaying && activeYouTubePlaying === false
activeVideoPlaying && activeYouTubePlaying === false
```

Mọi thao tác bắt đầu playback phải đi qua coordinator. Ngoại lệ duy nhất là nội bộ adapter gọi low-level audio/video service sau khi coordinator đã chọn adapter đó.

Không cho phép component tự tạo một `new Audio()` hoặc `new YT.Player()` ngoài adapter, trừ test fixture.

### 3.4 Lifecycle khi chuyển nguồn

Phân biệt **switch source** với **clear/stop session**.

- Khi chuyển từ audio sang video: pause audio ngay lập tức, giữ `currentTrack`, queue và playback position để người dùng có thể quay lại nghe; không gọi routine xóa current track khỏi queue.
- Khi chuyển từ YouTube video sang audio: pause/destroy iframe và release adapter; sau đó mới start audio.
- Khi chuyển từ video sang audio: pause video, detach HLS/session và revoke Object URL nếu nguồn không còn dùng; sau đó mới start audio.
- Khi chuyển từ audio này sang audio khác: dừng track trước, giữ queue semantics hiện tại, sau đó load track mới.
- Khi người dùng bấm Stop/Clear: mới thực hiện hành vi clear/reset theo đúng ý nghĩa nút đó.
- Không tự động resume audio sau khi video kết thúc. Người dùng phải chọn lại audio hoặc bấm resume; tránh phát âm thanh bất ngờ.

Bổ sung `pauseForHandoff()` hoặc lifecycle option tương đương cho audio service/adapter. **Không dùng `stopIfCurrentTrack()` như cách chuyển nguồn mặc định**, vì hàm hiện tại đồng thời xóa current track khỏi queue.

---

## 4. Sửa lỗi Listen → Video phát song song

### 4.1 Luồng hiện tại cần thay đổi

Hiện tại:

```text
YouTubeVideoCard.handleListen()
  -> listenToYouTubeVideo(video)
      -> extract/cache OPFS
      -> audioPlaybackService.playTrack(track)  // bypass coordinator

Người dùng chọn Video
  -> playerCoordinator.selectSource(youtube/video)
      -> teardown() chỉ biết active adapter
      -> không biết audio service đang phát trực tiếp
      -> sourceKind chuyển sang video/youtube
      -> GlobalAudioPlayer return null
      -> audio vẫn phát phía sau
```

### 4.2 Luồng mục tiêu

```text
YouTubeVideoCard.handleListen()
  -> listenToYouTubeVideo(video) // giữ nguyên extract/cache hiện tại
      -> tạo/lấy TrackRecord từ OPFS
      -> playerCoordinator.selectTrack(track, [track])
          -> deactivate nguồn trước
          -> attach directAudioAdapter
          -> audioPlaybackService.playTrack(track, queue)
          -> adapter event cập nhật store

YouTubeVideoCard / Row Watch
  -> playerCoordinator.selectSource(youtubeSource, { autoplay: true, origin: 'user-action' })
  -> cập nhật URL /?v=<id>
      -> coordinator pause audio adapter + giữ queue/session
      -> attach YouTube iframe và chờ onReady
      -> playVideo()
      -> onStateChange mới xác nhận playing
```

### 4.3 Files cần rà soát

- `modules/youtube/services/youtubeLibraryService.ts`
- `modules/music/playback/audioPlaybackService.ts`
- `modules/player/adapters/directAudioAdapter.ts`
- `modules/player/controller/playerCoordinator.ts`
- `components/shared/youtube/youtube-video-card.tsx`
- `components/shared/youtube/youtube-video-row.tsx`
- `components/library/*`, `app/library/page.tsx`, `app/workspace/page.tsx`, `app/downloads/page.tsx` và toàn bộ nơi có lệnh phát track.

Thực hiện tìm kiếm toàn repo cho:

```text
audioPlaybackService.playTrack(
audioPlaybackService.togglePlayPause(
new Audio(
new YT.Player(
playerCoordinator.selectTrack(
```

Mục tiêu:

- Tất cả UI entry point gọi coordinator.
- Chỉ `directAudioAdapter` gọi `audioPlaybackService.playTrack()`.
- Không để card Listen hoặc các component khác gọi `audioPlaybackService.playTrack()` trực tiếp.
- Các nút Next/Previous/Queue/Repeat/Shuffle/Sleep có thể gọi service thông qua adapter hoặc coordinator command đã chuẩn hóa, nhưng không được thay đổi ownership.

### 4.4 Tách AudioPlaybackService khỏi coordinator

- Xóa import orchestration `playerCoordinator` khỏi `audioPlaybackService` sau khi đã chuyển các caller.
- `audioPlaybackService.playTrack()` chỉ load/play audio, quản lý queue và persistence.
- Thêm `pauseForHandoff()` để pause audio, persist current position và giữ queue/currentTrack.
- Thêm/chuẩn hóa `resumeCurrentTrack()` nếu cần.
- `directAudioAdapter` triển khai lifecycle pause/suspend/destroy rõ ràng.
- Không xóa OPFS file, không xóa track record, không xóa playlist khi chỉ chuyển sang video.

---

## 5. Sửa lỗi Video không tự động phát

### 5.1 Sửa `youtubeIframeAdapter.attach()`

Trong `modules/player/adapters/youtubeIframeAdapter.ts`:

1. Tạo một Promise chờ `onReady`.
2. Chỉ resolve `attach()` khi player thực sự ready.
3. Reject hoặc emit error khi `onError` hoặc timeout hợp lý (ví dụ 10–15 giây); cleanup script/player/listeners đúng cách.
4. Sau khi `attach()` resolve, coordinator mới gọi `adapter.play()` nếu `autoplay === true`.
5. `playVideo()` không có Promise cho biết đã phát; không set status `playing` ngay sau khi gọi. Chỉ event `onStateChange` map sang `playing` mới cập nhật trạng thái.
6. Lắng nghe `onAutoplayBlocked`. Khi xảy ra, set `blocked`, hiển thị nút Play ở player dock/surface.
7. Nếu user bấm Play lại, gọi `playVideo()` từ button handler và tiếp tục theo event thật.
8. Với `onError`, map thành lỗi thân thiện; không để player loading vô hạn.

Pseudo-flow:

```ts
async attach(host, source, emit) {
  const api = await loadYouTubeIframeApi();
  await new Promise<void>((resolve, reject) => {
    player = new api.Player(mount, {
      videoId: source.videoId,
      events: {
        onReady: () => resolve(),
        onStateChange: (event) => emit(mapState(event.data)),
        onAutoplayBlocked: () => emit({ type: 'status', status: 'blocked' }),
        onError: (event) => reject(toPlayerError(event)),
      },
    });
    // Add timeout + cleanup; never leave a pending Promise forever.
  });
}
```

Pseudocode minh họa lifecycle; phải dùng typings/API hiện có và xử lý callback/timeout/cleanup đầy đủ.

### 5.2 Gọi coordinator trực tiếp từ user action

- Thumbnail, title, Watch button và related video row cần dùng chung một `selectVideo(video)` handler.
- Trong click handler: gọi `playerCoordinator.selectSource(...)` với metadata đã có ngay trong `YouTubeVideoItem`, sau đó update URL `/?v=<id>` và giữ `q` nếu có.
- Không chờ API metadata/related search fetch xong mới bắt đầu tạo player.
- `YouTubeTheater` effect chỉ sync khi deep-link/load/back-forward; với `origin: 'deep-link'`, không autoplay tự động.
- Khi card/row dùng Link để hỗ trợ mở tab mới/copy link, bảo đảm click bình thường vẫn khởi chạy coordinator ngay trong user gesture; nếu cần đổi thành button + anchor phụ thì giữ accessibility và khả năng mở link.
- Có thể warm-load YouTube IFrame API khi user hover/focus card hoặc sau khi trang Home idle; không mount iframe cho tất cả video trong feed.

### 5.3 Chuyển video trong cùng YouTube player

Ưu tiên tái sử dụng cùng YouTube player instance khi video mới được chọn:

- Bổ sung API `loadVideoById` vào interface `YouTubePlayer` nếu dùng.
- Nếu adapter hiện tại active và cùng provider type, gọi update/load video mới thay vì destroy/recreate iframe.
- Khi thay video, reset progress/duration/title/source trong store trước khi nhận event video mới.
- Dùng generation/request ID để event đến muộn từ video cũ không ghi đè trạng thái video mới.
- Chỉ có một iframe trong DOM.

### 5.4 Hành vi autoplay

| Tình huống | Hành vi |
|---|---|
| Người dùng click Watch card/row | Thử autoplay ngay |
| Click related video | Load video mới trong cùng player và thử phát |
| Mở trực tiếp `/?v=id` hoặc reload | Không autoplay; hiện Play |
| Browser/YouTube chặn | `blocked` + nút Play |
| Đóng theater/player | Pause/stop YouTube, không phát nền ẩn |
| Chuyển sang Listen/Audio | Pause/destroy YouTube trước khi audio bắt đầu |

---

## 6. Unified Player Dock và thanh tua dài

### 6.1 Hợp nhất giao diện điều khiển

Thay `GlobalAudioPlayer` theo hướng `UnifiedPlayerDock` (có thể giữ tên file trong giai đoạn đầu để giảm diff). Dock không còn chỉ dành cho audio; nó render theo `currentSource` và `capabilities`.

**Audio active:**
- Artwork, title, artist.
- Play/Pause, Previous/Next.
- Seekbar dài, current time và duration.
- Volume/Mute.
- Queue, Repeat, Shuffle, Sleep Timer theo capability hiện có.

**Video active:**
- Thumbnail/title/channel hoặc metadata video.
- Play/Pause, Seekbar, current time/duration, Volume/Mute.
- Có thể có nút Fullscreen/PiP nếu adapter/browser thực sự hỗ trợ.
- Ẩn Queue/Repeat/Shuffle/Sleep Timer nếu không có capability.
- Dock vẫn hiển thị; video surface/iframe vẫn hiển thị ở PlayerHost/theater.

**Không active source:**
- Dock không hiển thị.

Điều này sửa trải nghiệm hiện tại: khi chuyển sang video, người dùng không mất toàn bộ player controls chỉ vì `sourceKind` đổi khỏi audio.

### 6.2 Một seekbar duy nhất dạng dài

Yêu cầu thiết kế:

- Có một thanh seek chính full-width trong player dock, đặt ở dòng riêng phía trên hàng thông tin/transport controls.
- Bỏ progress hairline `h-0.5` cũ hoàn toàn.
- Không hiển thị hairline và seekbar dài cùng lúc.
- Có thời gian hiện tại ở trái, tổng thời lượng ở phải (hoặc thời gian còn lại theo thiết kế), dùng tabular numerals.
- Dễ kéo bằng chuột, trackpad và cảm ứng Android; vùng tương tác cao ít nhất 32–44 px, thumb khoảng 12–16 px.
- Khi kéo, UI hiển thị thời gian preview; chỉ gọi adapter seek khi commit/release để không gửi nhiều lệnh seek không cần thiết.
- Hỗ trợ keyboard Arrow/Home/End, focus ring và aria-label.
- Khi duration chưa biết hoặc bằng 0, disable seek và hiển thị `--:--`; không chia cho 0.
- Nếu adapter không hỗ trợ seek, ẩn/disable seekbar dựa trên capability.
- Khi expanded player modal mở, reuse cùng `PlayerSeekBar`; chỉ render một seek control đang active, tránh hai control sync lệch nhau.

`components/ui/slider.tsx` hiện bọc Radix Slider, nên có thể dùng `onValueChange` để preview và `onValueCommit` để dispatch seek. Không cần thêm thư viện slider.

Pseudo-component:

```tsx
<PlayerSeekBar
  value={positionSeconds}
  duration={durationSeconds}
  disabled={!capabilities?.seek || durationSeconds <= 0}
  onPreview={setSeekPreview}
  onCommit={(seconds) => playerCoordinator.seek(seconds)}
/>
```

### 6.3 Tất cả command qua coordinator

Không gọi trực tiếp `audioPlaybackService.seek()` trong unified controls. Dùng:

- `playerCoordinator.togglePlayback()`
- `playerCoordinator.seek(seconds)`
- `playerCoordinator.setVolume(value)`
- `playerCoordinator.setMuted(value)`

Audio-only actions có thể dispatch sang audio adapter/service khi `capabilities.queue/repeat/shuffle/sleepTimer` là true.

### 6.4 Progress events

- Audio adapter/service tiếp tục cập nhật progress từ `timeupdate`/durationchange.
- HTML video adapter phát progress qua `timeupdate`, durationchange, waiting/playing/ended.
- YouTube adapter map `onStateChange` và polling/available currentTime/duration có kiểm soát; nếu dùng polling, chỉ chạy khi player active/visible và clear interval khi teardown.
- Không cập nhật Zustand metadata nặng theo từng animation frame.
- Không ghi IndexedDB mỗi `timeupdate`; giữ persistence throttle hiện tại hoặc cải thiện thành 2–5 giây/lần và pagehide.
- Không lưu callback/adapter instance vào Zustand.

---

## 7. Tổng thể tối ưu toàn app

Mục tiêu là tăng tốc app trên Android PWA mà không tăng bundle khởi động, không chuyển media qua server TM-Youtube và không mất tính local-first.

### 7.1 Home / YouTube discovery / Search

**Hiện trạng đã tốt:** TanStack Query, `useInfiniteQuery`, pagination token, query keys có region/category/query, AbortSignal, staleTime cho categories, URL-driven query.

**Tối ưu đề xuất:**

1. Giữ pagination; không tải toàn bộ feed ngay khi mở trang.
2. Search autocomplete phải debounce network calls (khoảng 250–350 ms), hủy request cũ bằng AbortSignal và dedupe cùng query.
3. Dùng `staleTime` phù hợp theo loại data: categories dài hơn, feed vừa phải, video metadata/related vừa phải; tránh cache vô hạn vì YouTube metadata có freshness/policy constraints.
4. `prefetchQuery` chỉ cho item có xác suất người dùng mở cao (hover/focus trên desktop hoặc idle prefetch giới hạn); không prefetch tất cả cards.
5. Lazy-load thumbnail ngoài viewport; set width/height/aspect ratio để không layout shift.
6. Nếu feed có hàng trăm item, cân nhắc virtualization sau khi benchmark, không thêm virtualization library nếu chưa có vấn đề thực tế.
7. Card/row dùng cùng helper selection, tránh duplicate logic.
8. Khi update URL `v` phải giữ `q` và các query params cần thiết; back/forward phải đồng bộ player state.
9. Tránh render lại toàn grid mỗi khi `positionSeconds` đổi. Tách player UI khỏi discovery list và dùng Zustand selector nhỏ.
10. Có trạng thái error/rate limit/quota exhausted rõ ràng và fallback có nhãn; không tự retry vô hạn.

### 7.2 YouTube Data API và Route Handlers

- Giữ `YOUTUBE_API_KEY` server-only; không prefix public và không serialize trong client bundles.
- Chuẩn hóa output qua Zod/schema hiện có.
- Mọi fetch trong queryFn nhận `signal` và pass đến fetch/API call.
- Cân nhắc `Cache-Control`/Next fetch revalidate phù hợp cho categories/home/search/video metadata; không cache quá dài dữ liệu thay đổi nhanh hoặc vượt giới hạn lưu trữ metadata của YouTube.
- Giới hạn `maxResults`, validate `pageToken`, `regionCode`, query string.
- Dedupe identical upstream request trong cùng thời gian ngắn nếu nhiều component cùng cần metadata.
- Thêm lightweight metrics cho quota/error code/latency; tuyệt đối không ghi API key vào log.
- Khi thiếu API key hoặc quota lỗi, fallback data phải phân biệt rõ là curated/fallback, không giả làm live results.

### 7.3 Bundle size / Lazy loading

Giữ nguyên nguyên tắc `client-only + dynamic import` cho các module nặng:

- `hls.js`: chỉ load khi source `.m3u8` thực sự được mở.
- `yt-dlp-wasm` / Pyodide: chỉ load sau thao tác extractor được hỗ trợ.
- FFmpeg WASM: chỉ load khi thao tác cần merge/transcode.
- Không import HLS, Pyodide, ffmpeg trong root layout, player dock hoặc Home feed.
- Tách route-level code cho `/downloads`, `/library`, `/workspace`, `/settings`.
- Tránh import cả module downloader vào YouTube card nếu chỉ cần gọi một facade nhỏ.
- Kiểm tra `next build` bundle analyzer hoặc thống kê chunks trước/sau; không chỉ nhìn build success.
- Kiểm tra Service Worker không precache WASM wheels, ffmpeg core, yt-dlp engine hoặc runtime vendor folder.
- Không tự thêm player framework mới.

### 7.4 Downloader / Worker / Network

Giữ cấu trúc client-first và Worker RPC hiện có.

1. Worker phải nhận được AbortSignal/cancel message và có timeout rõ ràng.
2. Download HTTP direct tiếp tục hỗ trợ Range/If-Range/Content-Range và resume.
3. HLS VOD tiếp tục ghi fragment theo từng segment vào OPFS temp; không gom mọi segment vào một Uint8Array.
4. Track progress gồm bytes, total, speed, ETA và stage; throttle UI updates khoảng 100–250 ms.
5. Dọn temp fragment khi completed/cancelled; không xóa partial file khi job còn trạng thái resumable.
6. Client-engine lỗi một lần thì không tải lại runtime nặng liên tục trong cùng session; hiển thị fallback rõ ràng.
7. Không chuyển media bytes qua Next.js/Vercel function mặc định. Chỉ API metadata/config đi qua app backend.
8. Giữ SSRF validation, protocol allowlist, private IP block, redirect revalidation, auth/rate limit cho proxy fallback. Không biến proxy thành open proxy.
9. Không log signed stream URLs, cookie, query token hoặc API keys.
10. Không đưa nguồn YouTube vào generic downloader path khác với flow hiện có; không đổi guard ngoài yêu cầu cụ thể và review policy.

### 7.5 OPFS / Dexie / Storage UX

- Dexie giữ metadata/index/queue/history; OPFS giữ file lớn. Không nhét file nhiều GB vào IndexedDB.
- Mỗi track cần metadata nhất quán: file key, size, mimeType, sourceType, updatedAt, lastPlayedAt.
- Khi phát track OPFS: lấy File/URL object từ OPFS, không đọc `arrayBuffer()` toàn file vào RAM.
- Revoke Object URL khi chuyển nguồn/đóng session, nhưng không revoke URL đang được media element dùng.
- Storage page cần thể hiện quota/usage, OPFS total, số file, file thiếu metadata, temp fragments cũ.
- Cleanup temp jobs phải so sánh với DB job status; không xóa job `interrupted`/`resumable`.
- Dùng `navigator.storage.estimate()` để cảnh báo trước file lớn; xử lý `QuotaExceededError` có thông báo và giữ trạng thái job có thể resume.
- `navigator.storage.persist()` chỉ gọi theo flow giải thích/cho phép rõ ràng, không mặc định spam prompt.
- Khi xóa library item, thực hiện transaction/cleanup metadata + OPFS có thứ tự an toàn; có confirm và undo nếu khả thi.
- Không tự động xóa cached Listen track hoặc local media khi cập nhật schema.

### 7.6 PWA / Android

- Root app shell, manifest, icons và offline page giữ gọn.
- Service Worker cache app shell/versioned static assets. API metadata dùng network-first/stale-while-revalidate có giới hạn; không cache response chứa signed URL, media bytes hoặc dữ liệu nhạy cảm.
- Audio background behavior chỉ áp dụng cho audio engine hiện tại trên browser/device hỗ trợ; không coi Media Session API là cơ chế chạy JS nền.
- Đảm bảo Media Session metadata/action handlers phản ánh **active source**. Khi active là video, không để metadata của bài nhạc trước vẫn nằm trên notification/lock screen.
- Khi handoff sang video: pause audio và chuyển `navigator.mediaSession` metadata/state phù hợp; khi quay lại audio mới phục hồi audio metadata.
- Test app khi chuyển background, khóa màn hình, tai nghe Bluetooth, cuộc gọi đến và Android reclaim memory.
- Không tự bật Wake Lock liên tục; chỉ dùng khi tác vụ foreground cần thiết và giải phóng khi xong.
- Nút Back trên Android phải ưu tiên đóng expanded player/queue/theater đúng thứ tự trước khi thoát route/app.

### 7.7 Rendering / React / Zustand

- Không subscribe toàn component vào toàn bộ Zustand state.
- Player dock chỉ subscribe các trường cần hiển thị; card feed không subscribe playback position.
- Dùng `useShallow` hoặc selector ổn định nếu selector trả object/array.
- Không tạo object/function mới mỗi render khi truyền xuống hàng trăm card nếu có thể dùng callback ổn định.
- Progress events update tối thiểu cần thiết; không chạy animation React 60fps cho timeline.
- Không đặt `PlayerHost` trong subtree bị remount theo route. Giữ nó ở app shell như hiện tại.
- `useEffect` cleanup phải dọn listeners, timer, object URLs, HLS instance, iframe instance và abort controller.
- Tránh hydration mismatch do đọc `window`, `navigator`, localStorage, IndexedDB trong render; dùng client effect/external store.

### 7.8 Accessibility / Responsive

- Kiểm tra viewport 320px trở lên; không overflow ngang.
- Player controls có aria-label, keyboard focus, tooltip, 44px touch target ưu tiên mobile.
- Seekbar hỗ trợ keyboard và screen reader, báo `aria-valuenow/min/max`.
- Khi source thay đổi, focus không bị nhảy bất ngờ; trạng thái loading/block/error có live announcement phù hợp.
- YouTube iframe đủ kích thước tối thiểu và visible; không thu nhỏ thành mini-player ẩn trong lúc phát.
- Queue và sleep timer chỉ xuất hiện khi active source hỗ trợ.
- Duy trì Light/Dark/System, vi/en và compact density.

---

## 8. Đề xuất thứ tự triển khai theo Phase

Không làm tất cả trong một commit lớn. Mỗi phase kết thúc bằng test, typecheck, lint và commit riêng.

### Phase 0 — Baseline + tìm mọi entry point

**Mục tiêu:** Lập bản đồ playback thực tế và khóa regression hiện hữu.

- [ ] Pull latest `main`; ghi SHA.
- [ ] Search toàn repo các lời gọi `audioPlaybackService.playTrack`, `togglePlayPause`, `new Audio`, `new YT.Player`, `playerCoordinator.selectSource/selectTrack`.
- [ ] Ghi lại nguồn nào đã vào coordinator, nguồn nào bypass.
- [ ] Kiểm tra toàn bộ `PlaybackSource` union và `MediaCapabilities`.
- [ ] Thêm test failing trước cho Listen → Video vẫn phát song song.
- [ ] Ghi baseline `pnpm typecheck`, `pnpm lint`, `pnpm test`, `pnpm build`.

**Không chỉnh UI lớn ở phase này.**

### Phase 1 — Sửa single-active engine (P0)

- [ ] Đưa cached Listen và cold Listen về `playerCoordinator.selectTrack()`.
- [ ] Route mọi Library/Downloads/Workspace audio play entry point qua coordinator.
- [ ] Tách `audioPlaybackService` khỏi điều phối toàn app; service không gọi coordinator khi `playTrack()`.
- [ ] Thêm pause-for-handoff giữ queue/current track/position.
- [ ] Coordinator dừng/pause nguồn cũ trước khi gắn adapter mới.
- [ ] Store phản ánh active source; không để `currentTrack` cũ đánh lừa UI khi video active.
- [ ] Bảo đảm Media Session state được reset/update khi chuyển nguồn.
- [ ] Thêm tests Audio → YouTube, Audio → Video, YouTube → Audio, Video → Audio.

**Acceptance Phase 1:** Không có hai media engine đang phát cùng lúc; queue/audio session không mất khi chuyển sang video.

### Phase 2 — Autoplay và YouTube adapter lifecycle (P0)

- [ ] `youtubeIframeAdapter.attach()` chờ `onReady`.
- [ ] Thêm timeout/reject/cleanup cho IFrame API và player init.
- [ ] Tách origin user-action/deep-link/restore.
- [ ] Card/row gọi coordinator ngay trong click handler, không chờ metadata effect.
- [ ] Deep link chỉ mount player, không tự động phát.
- [ ] Handle `onAutoplayBlocked`, `onError`, `onStateChange` đúng.
- [ ] Reuse cùng iframe khi đổi video nếu an toàn; chống stale event bằng generation.
- [ ] Không có hơn một YouTube iframe trong DOM.

**Acceptance Phase 2:** Click Watch thử autoplay; deep-link không autoplay; blocked state có nút Play; không còn lệnh play chạy trước onReady.

### Phase 3 — Unified dock + seekbar dài (P0)

- [ ] Bổ sung `currentSource` và capabilities đầy đủ vào store.
- [ ] Bổ sung coordinator commands: play/pause/toggle/seek/volume/mute.
- [ ] Tạo `PlayerSeekBar` dùng Radix Slider hiện tại.
- [ ] Xóa hairline `h-0.5` khỏi `GlobalAudioPlayer`.
- [ ] Thay mini audio player bằng Unified Player Dock hiển thị cho Audio và Video.
- [ ] Render transport controls theo capabilities.
- [ ] Dùng chung seekbar giữa dock và expanded player; không render duplicate khi cùng một view.
- [ ] Progress của audio/video/YouTube đều được phản ánh vào cùng state.
- [ ] Tua bằng pointer drag và touch drag; commit seek khi thả.

**Acceptance Phase 3:** Thanh seek dài kéo được trên 320px mobile, tablet và desktop; chỉ có một thanh tua chính; cùng play/pause/seek dispatch đến adapter đang active.

### Phase 4 — Home/YouTube discovery tối ưu

- [ ] Review Query keys/cache/staleTime theo endpoint.
- [ ] Debounce autocomplete và cancel request cũ.
- [ ] Lazy load thumbnail; không prefetch mọi card.
- [ ] Đảm bảo list key ổn định và không render lại vì progress tick.
- [ ] Kiểm tra scroll/load-more và query URL `q` + `v` + Back/Forward.
- [ ] Xử lý quota/rate limit và fallback có nhãn.

### Phase 5 — Downloader, Worker và Storage

- [ ] Dynamic import audit: HLS, yt-dlp-wasm, FFmpeg, parser nặng.
- [ ] Không tải runtime nặng trong Home startup hoặc SW precache.
- [ ] Verify direct transfer → OPFS streaming, Range/resume, cancellation.
- [ ] Throttle progress UI; persist job state an toàn.
- [ ] Storage quota/cleanup/resume audit.
- [ ] Proxy security review: SSRF, redirects, private IP, protocol allowlist, rate limit.

### Phase 6 — PWA, Android và UI polish

- [ ] Service Worker cache policy review.
- [ ] Media Session handoff Audio ↔ Video.
- [ ] Android background/lockscreen/Bluetooth test.
- [ ] Responsive/accessibility test.
- [ ] Player skeleton/error/blocked/empty states.
- [ ] Theme/i18n/compact-density regression.

### Phase 7 — Performance benchmark và tổng kết

- [ ] Bundle/chunk report trước và sau.
- [ ] Cold launch Home LCP/INP/CLS baseline.
- [ ] Tap Watch → iframe ready / first playing event.
- [ ] Tap Listen → audio `playing` event (không thay đổi Listen pipeline trong phase này).
- [ ] Tap Play local/OPFS audio → playing latency.
- [ ] Download throughput và memory peak trên Android thật.
- [ ] Báo cáo trước/sau, nêu metrics chưa đo được.

---

## 9. Test matrix bắt buộc

### 9.1 Player transition tests

| Bước | Kỳ vọng |
|---|---|
| Listen một video (cold) → audio phát | `sourceKind === 'audio'`, dock hiển thị |
| Listen cùng video lần hai (cache OPFS) | Phát lại track cache; vẫn qua coordinator |
| Đang Listen → click Watch video | Audio pause trước; YouTube player ready rồi mới play; không có âm thanh song song |
| Đang Listen → mở local video | Audio pause; video play; queue audio vẫn còn |
| YouTube đang phát → Listen | Iframe pause/destroy; audio play; không để YouTube tiếp tục ngầm |
| Video đang phát → chọn audio trong Library | Video pause/destroy; audio play |
| Đang audio → chọn audio khác | Audio cũ pause/stop; audio mới play |
| Chuyển sang video rồi quay lại audio | Audio cũ còn queue/position và có thể resume bằng thao tác người dùng |
| Stop/Close | Theo semantics được định nghĩa; không rơi vào trạng thái audio ẩn vẫn phát |

Dùng fake adapters trong Vitest để assert thứ tự sự kiện: `old.pause/stop` phải xảy ra trước `new.attach/play`.

### 9.2 YouTube adapter tests

- [ ] `attach()` chưa resolve trước `onReady`.
- [ ] `play()` chỉ được gọi sau onReady.
- [ ] `onAutoplayBlocked` set `blocked`.
- [ ] `onStateChange(PLAYING)` mới set `playing`.
- [ ] `onError` giải phóng player và báo lỗi.
- [ ] timeout init không để Promise treo.
- [ ] select video mới không tạo iframe thứ hai.
- [ ] deep-link origin không autoplay.

### 9.3 Seekbar tests

- [ ] Audio seek: kéo slider đến 25%, audio currentTime nhận giá trị tương ứng.
- [ ] HTML video seek: gọi `video.currentTime` qua adapter.
- [ ] YouTube seek: gọi `seekTo(seconds, true)` qua adapter.
- [ ] Kéo giữ preview không gọi seek nhiều lần liên tục; thả mới commit.
- [ ] `duration = 0`, `NaN`, `Infinity` không crash.
- [ ] Disable nếu capabilities không hỗ trợ seek.
- [ ] Keyboard Arrow, Home, End hoạt động.
- [ ] Có một seekbar chính, không còn thin hairline song song.

### 9.4 Whole app regression

- [ ] Home feed + pagination + search q.
- [ ] Search URL/back-forward.
- [ ] Saved links / watch history / continue watching.
- [ ] Listen OPFS cold/warm path.
- [ ] Library metadata, playlist, queue, history.
- [ ] Direct audio / podcast / HLS audio.
- [ ] Direct video / OPFS video / HLS video.
- [ ] Downloader client engine, fallback, resume, cancel.
- [ ] Storage settings, quota warnings, cleanup.
- [ ] PWA install/update/offline shell.
- [ ] `vi/en`, Light/Dark/System, compact density.

### 9.5 Device/browser matrix

Tối thiểu:

- Chrome desktop (latest stable available).
- Chrome Android ở cả tab thường và standalone PWA.
- Safari iOS nếu có thiết bị; ghi lại khác biệt autoplay/Media Session/OPFS.
- Firefox desktop/mobile nếu app hỗ trợ trong scope hiện tại.

Không kết luận autoplay luôn thành công. Test cả trạng thái allowed và blocked.

---

## 10. File map cần thay đổi

### P0 — Player

- `modules/youtube/services/youtubeLibraryService.ts` — đổi điểm bàn giao track sang coordinator, giữ nguyên extraction/cache/OPFS.
- `modules/music/playback/audioPlaybackService.ts` — pause-for-handoff, không tự orchestration, giữ nguyên queue/session.
- `modules/player/controller/playerCoordinator.ts` — exclusive source lifecycle, command API, active source.
- `modules/player/domain/playbackSource.ts` — source/snapshot/capability.
- `modules/player/domain/playbackAdapter.ts` — lifecycle/command contract.
- `modules/player/adapters/directAudioAdapter.ts` — bridge, pause/deactivate và command delegation.
- `modules/player/adapters/youtubeIframeAdapter.ts` — await ready, autoplay event, loadVideoById, cleanup.
- `modules/player/adapters/htmlVideoAdapter.ts` — progress/status/cleanup thống nhất.
- `components/player/player-host.tsx` — persistent visible video surface.
- `components/media/global-audio-player.tsx` — migrate thành unified dock hoặc wrapper tương thích.
- `components/app-shell/app-shell.tsx` — mount unified controls đúng vị trí, giữ player không remount khi route change.
- `stores/player-store.ts` — active source/snapshot/capabilities.
- `components/shared/youtube/youtube-video-card.tsx`, `youtube-video-row.tsx`, `youtube-theater.tsx` — click handler và URL state.

### P1/P2 — Toàn app

- `components/shared/youtube/youtube-discovery.tsx` — query cache/debounce/pagination.
- `modules/youtube/services/youtubeApi.ts` + `app/api/youtube/**` — API caching/error/quota/validation.
- `modules/downloader/**`, `workers/**` — bundle/worker/transfer progress/cancellation.
- `storage/db/mediaDb.ts` — schema/index/migration chỉ khi có bằng chứng truy vấn chậm.
- `storage/opfs/opfsStorage.ts` — quota/temp cleanup/streaming/revoke lifecycle.
- `public/sw.js`, `app/manifest.ts`, `next.config.ts` — cache và security review.
- `lib/i18n.ts` — labels/errors/controls mới.
- `tests/player-*.test.ts`, `tests/youtube-*.test.ts` và test downloader/storage hiện có.

---

## 11. Non-goals / không làm trong đợt này

- Không viết lại app sang Vue/Electron hoặc đổi framework.
- Không thay Next.js/PWA bằng app server mới.
- Không thay engine audio hiện tại nếu không có regression/benchmark chứng minh cần thiết.
- Không thêm Video.js, Shaka, Plyr hoặc player library mới trong phase đầu.
- Không biến YouTube iframe thành player audio ẩn hoặc thay thế cơ chế YouTube embedded player.
- Không thay pipeline Listen đang hoạt động: không bỏ OPFS cache, không xóa track hiện tại, không tự động dọn media.
- Không đưa file media qua server/Vercel proxy mặc định.
- Không preload hàng loạt iframe hoặc tải WASM nặng lúc app vừa mở.
- Không thay DB schema chỉ vì muốn “tối ưu” nếu chưa đo được bottleneck và chưa có migration test.
- Không thực hiện cleanup dữ liệu người dùng trong cùng commit với thay đổi player.

**Lưu ý chính sách:** repository đã ghi nhận rủi ro chính sách của flow Listen ở ADR-003/ADR-004. Tài liệu này giữ nguyên cơ chế hiện có theo yêu cầu sản phẩm, không khẳng định cơ chế đó được YouTube API policy cho phép và không mở rộng kỹ thuật trích xuất mới. Chủ dự án cần tự đánh giá rủi ro phân phối/API access trước khi phát hành rộng rãi.

---

## 12. Lệnh kiểm tra và báo cáo cuối

Chạy theo package manager/lockfile hiện tại của repository. Với pnpm:

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

Nếu script hiện tại khác tên, đọc `package.json` rồi dùng command tương đương; không tự bỏ qua bước.

AI agent phải tạo báo cáo cuối trong câu trả lời gồm:

1. Commit/branch/HEAD đã sửa.
2. Những lỗi gốc được xác nhận và cách sửa.
3. File chính đã thay đổi.
4. Test đã chạy và kết quả thực tế.
5. Những bước cần người dùng test trên Android thật.
6. Metrics trước/sau nếu đã đo; ghi rõ mục nào chưa đo, không tự bịa số liệu.
7. Rủi ro còn lại.

---

## 13. Prompt thực thi dành cho AI coding agent

Copy prompt sau để giao việc:

> Hãy đọc toàn bộ `TM-Youtube-Full-App-Optimization-and-Unified-Player-v1.md` và rà soát branch `main` mới nhất của repository trước khi chỉnh sửa. Đây là một đợt nâng cấp trên kiến trúc hiện có, không phải viết lại app.
>
> Ưu tiên hoàn thành Phase 0 → Phase 3 trước: (1) đưa Listen/audio về quyền sở hữu duy nhất của `playerCoordinator`, (2) bảo đảm chuyển Audio ↔ Video/YouTube chỉ còn một nguồn active, giữ queue và playback position khi pause để chuyển nguồn, (3) sửa YouTube IFrame adapter chờ `onReady` và gọi autoplay từ user action, (4) chuyển audio dock thành unified player dock có một thanh seek dài kéo trực tiếp, bỏ progress hairline trùng lặp.
>
> Giữ nguyên pipeline Listen đang hoạt động (extract/cache OPFS/playback), không xóa dữ liệu và không đổi engine nếu không cần thiết. Không thêm player library mới. Sau khi P0 ổn định mới triển khai tối ưu Home/API, Downloader/Worker/OPFS và PWA theo các phase tiếp theo.
>
> Trước mỗi phase, nêu ngắn gọn file sẽ sửa và test sẽ thêm. Viết test trước cho bug chuyển nguồn và thứ tự stop/pause. Không tuyên bố autoplay thành công nếu player chưa phát event thật. Không để audio ẩn phát tiếp khi video active. Chạy typecheck, lint, test và build; sửa toàn bộ regression do thay đổi gây ra. Cuối cùng cập nhật tài liệu/ADR nếu behavior kiến trúc thay đổi và báo cáo chính xác những gì đã thực hiện, những gì chưa thực hiện.

---

## 14. Tài liệu/repository tham chiếu

- Repository: https://github.com/tuanmjnh/tm-youtube
- Current player coordinator: https://github.com/tuanmjnh/tm-youtube/blob/main/modules/player/controller/playerCoordinator.ts
- Current player adapters: https://github.com/tuanmjnh/tm-youtube/tree/main/modules/player/adapters
- Current player host: https://github.com/tuanmjnh/tm-youtube/blob/main/components/player/player-host.tsx
- Current audio service: https://github.com/tuanmjnh/tm-youtube/blob/main/modules/music/playback/audioPlaybackService.ts
- Current Listen flow: https://github.com/tuanmjnh/tm-youtube/blob/main/modules/youtube/services/youtubeLibraryService.ts
- Existing unified player design: https://github.com/tuanmjnh/tm-youtube/blob/main/docs/superpowers/specs/2026-12-09-unified-player-design.md
- Existing unified player plan: https://github.com/tuanmjnh/tm-youtube/blob/main/docs/superpowers/plans/2026-12-09-unified-player.md
- ADR-004: https://github.com/tuanmjnh/tm-youtube/blob/main/docs/decisions/004-youtube-playback-boundary.md
- Next.js PWA guide: https://nextjs.org/docs/app/guides/progressive-web-apps
- YouTube IFrame Player API: https://developers.google.com/youtube/iframe_api_reference
- YouTube API Services Developer Policies: https://developers.google.com/youtube/terms/developer-policies

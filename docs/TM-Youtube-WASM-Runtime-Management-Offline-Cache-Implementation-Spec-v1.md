# TM-Youtube — WASM Runtime Management & Offline Runtime Cache

> **Loại tài liệu:** Technical design + implementation specification cho AI coding agent  
> **Phiên bản:** 1.0  
> **Ngày:** 2026-12-09  
> **Phạm vi:** Quản lý, tải trước, lưu cache, kiểm tra, cập nhật, sửa chữa và xóa các tài nguyên runtime cần thiết cho bộ máy trích xuất/tải media chạy bằng WebAssembly.  
> **Nguyên tắc:** Không thay đổi trải nghiệm Listen hiện tại, không thay thế luồng tải media, không đưa các file runtime vào `localStorage` và không tự động tải một gói lớn khi người dùng vừa mở ứng dụng.

---

## 1. Mục tiêu

TM-Youtube hiện đã có cơ chế tải runtime theo nhu cầu (lazy-load) khi người dùng sử dụng extractor. Một phần mã nguồn WASM được vendoring vào `public/vendor`, trong khi Pyodide, FFmpeg core, wheel và các tài nguyên liên quan có thể được tải từ URL CDN mặc định hoặc URL cấu hình qua biến môi trường. Tuy nhiên, ứng dụng chưa có hệ thống hoàn chỉnh để quản lý những tài nguyên này ở phía trình duyệt.

Mục tiêu của hạng mục này là bổ sung một **WASM Runtime Manager** có thể:

1. Phát hiện chính xác các tài nguyên runtime cần thiết cho phiên bản ứng dụng hiện tại.
2. Cho phép người dùng chủ động tải trước runtime để lần dùng extractor sau nhanh hơn và có khả năng sử dụng các tài nguyên engine khi mất kết nối.
3. Lưu các HTTP response của runtime vào **CacheStorage** theo phiên bản.
4. Lưu manifest, metadata, trạng thái, thời điểm tải, kích thước, checksum và lỗi vào **IndexedDB** (ưu tiên tích hợp Dexie hiện tại).
5. Phục vụ runtime từ cache thông qua Service Worker khi URL nằm trong phạm vi kiểm soát và cache hợp lệ.
6. Kiểm tra thiếu file, sai phiên bản, sai checksum, response lỗi hoặc cache không hoàn chỉnh; hỗ trợ tải lại/sửa chữa.
7. Quản lý nâng cấp và dọn cache cũ mà không xóa nhầm shell cache, dữ liệu media hoặc cache còn được phiên bản ứng dụng đang chạy sử dụng.
8. Cung cấp giao diện Settings để xem dung lượng, phiên bản, trạng thái, tiến trình và thực hiện Prepare / Update / Repair / Clear.
9. Theo dõi trạng thái engine thực tế: `idle`, `loading`, `ready`, `failed`... thay vì suy luận `ready` chỉ vì đã tạo Promise.
10. Hoạt động an toàn trên Android PWA, có giới hạn concurrency và bộ nhớ phù hợp thiết bị yếu.

### 1.1. Kết quả mong muốn

- Lần đầu: người dùng có thể tiếp tục dùng app bình thường; runtime chỉ tải khi cần hoặc khi họ chọn **Prepare Download Engine**.
- Sau khi chuẩn bị thành công: lần chạy extractor kế tiếp sử dụng file same-origin/cache được lưu nếu tài nguyên còn hợp lệ; không phải tải lại các file runtime dung lượng lớn.
- Khi mất mạng: phần runtime đã cache vẫn có thể được nạp, nhưng các chức năng cần kết nối YouTube/nguồn media/API vẫn cần Internet. **Không quảng bá tính năng này là tải video offline hoặc trích xuất YouTube hoàn toàn offline.**
- Khi ứng dụng cập nhật runtime: manifest mới được kiểm tra và cache mới được tạo riêng; cache đang được phiên bản cũ sử dụng không bị xóa quá sớm.
- Người dùng có thể xóa runtime cache mà không mất các video/audio đã tải về.

---

## 2. Phát hiện từ mã nguồn hiện tại cần giữ làm cơ sở

Các vị trí dưới đây được xác định trong lần rà soát repo gần nhất. Coding agent phải kiểm tra lại nhánh/commit hiện tại trước khi sửa, vì cấu trúc có thể đã thay đổi.

| Vị trí | Hiện trạng đã ghi nhận | Việc cần xử lý |
|---|---|---|
| `modules/downloader/extractors/ytDlpClient.ts` | `ENGINE_URL` trỏ tới `/vendor/yt-dlp-wasm/src/browser.mjs`; khởi tạo engine theo nhu cầu thông qua `handlePromise`; Pyodide, FFmpeg core và wheel lấy từ biến môi trường hoặc package defaults/CDN. | Bổ sung trạng thái tải/khởi tạo chính xác, runtime manifest và kiểm soát URL; không khởi tạo engine chỉ để kiểm tra cache. |
| `scripts/sync-ytdlp-vendor.mjs` | Copy các module/metadata cần thiết từ package vào `public/vendor/yt-dlp-wasm` khi install/build. | Mở rộng theo hướng sinh manifest từ dependency/package artifacts; không nhầm việc vendoring khi build với prefetch ở trình duyệt. |
| `modules/downloader/workers/vendorRuntime.ts` | Kiểm tra một số file vendor ở server/build side. | Giữ kiểm tra server-side; bổ sung kiểm tra client cache riêng, không dùng kết quả server làm bằng chứng thiết bị đã cache. |
| `modules/downloader/workers/extractorCapabilities.ts` | Phát hiện Worker, JSPI, OPFS, memory ceiling và license matrix. | Tận dụng để đánh giá hỗ trợ và giới hạn tải; không đánh đồng capability với cache status. |
| `public/sw.js` | Shell cache hiện tại là `tm-youtube-shell-v4`; activate xóa cache khác shell cache. Shell precache không gồm toàn bộ WASM runtime. | Sửa quy tắc quản lý cache để bảo vệ các cache có namespace riêng; thêm runtime cache strategy. |
| `app/settings/providers/page.tsx` | Có provider/policy, capability, license và engine status; status đọc một lần khi mount. | Bổ sung khu vực WASM Runtime, subscribe trạng thái và các thao tác quản trị. |
| `app/settings/storage/page.tsx` | Quản lý quota, persistence và OPFS media. | Không gộp runtime cache vào danh sách media OPFS; có thể liên kết sang trang Providers/Runtime. |
| `storage/opfs/opfsStorage.ts` | Dùng OPFS cho các media tải về và dữ liệu media liên quan. | Tiếp tục giữ OPFS cho media; không chuyển WASM runtime sang OPFS mặc định. |
| `components/providers/app-providers.tsx` | Khởi tạo playback service và đăng ký Service Worker. | Kiểm tra tương thích khi nâng cấp SW; không tự động tải runtime tại app startup. |
| `package.json` / lockfile | Dependency `@project516/yt-dlp-wasm`, script `sync:ytdlp` và `postinstall`. | Dùng lockfile/artifact thực tế làm nguồn xác định version; không hard-code version ở nhiều nơi. |
| `.env.example` | Có URL tùy chọn cho runtime assets. | Giữ cấu hình tương thích; thêm kiểm tra URL/manifest rõ ràng và tài liệu hóa self-host/CDN. |

### 2.1. Vấn đề trạng thái hiện tại

Hàm `getClientEngineStatus()` hiện được ghi nhận là có logic tương đương:

- `failed` nếu engine đã bị vô hiệu sau lỗi.
- `unsupported` nếu thiếu Worker/JSPI cần thiết.
- `ready` nếu `handlePromise` đã tồn tại.
- `idle` nếu chưa có Promise.

Logic cuối chưa chính xác: Promise có thể vừa được tạo và engine vẫn đang tải/khởi tạo. Phải tách **engine initialization state** và **runtime asset cache state** thành hai trạng thái khác nhau.

### 2.2. Rủi ro Service Worker hiện tại

`activate` hiện xóa các cache không trùng `CACHE_NAME`. Nếu thêm cache runtime riêng, quy tắc này có thể xóa cache runtime ở lần activate tiếp theo. Không được triển khai prefetch trước khi sửa chính sách cache lifecycle.

---

## 3. Kiến trúc lưu trữ được chọn

### 3.1. Quyết định

| Loại dữ liệu | Nơi lưu | Mục đích |
|---|---|---|
| Runtime response: `.mjs`, `.js`, `.wasm`, `.data`, worker script, wheel và tài nguyên HTTP tương ứng | **CacheStorage** | Lưu và trả lại HTTP `Request`/`Response`; tích hợp trực tiếp với Service Worker. |
| Manifest runtime, version, checksum, size, trạng thái từng file, tiến trình gần nhất, lỗi, timestamps, cache namespace active | **IndexedDB** | Metadata có cấu trúc, truy vấn/cập nhật bất đồng bộ, hỗ trợ UI quản trị. Ưu tiên mở rộng Dexie hiện tại nếu phù hợp. |
| Media người dùng tải về | **OPFS** theo kiến trúc đang có | Lưu video/audio thật; không thay đổi cách quản lý media hiện tại. |
| Cài đặt nhỏ của người dùng (ví dụ tùy chọn auto-prepare) | Store/settings hiện tại (ưu tiên DB hiện có) | Không lưu blob/file runtime trong localStorage. |
| `localStorage` | **Không dùng cho runtime files** | Chỉ phù hợp giá trị nhỏ dạng string; không phù hợp lưu WASM/worker/wheel. |

### 3.2. Vì sao không dùng localStorage?

- Web Storage lưu chuỗi, không phải kho response nhị phân phù hợp cho file `.wasm` hoặc `.data`.
- API đồng bộ có thể chặn main thread khi đọc/ghi.
- Dung lượng nhỏ và quota/hành vi khác nhau giữa các trình duyệt.
- Không thể tích hợp tự nhiên với chiến lược fetch của Service Worker như CacheStorage.

### 3.3. Vì sao không dùng OPFS cho runtime mặc định?

OPFS đang phục vụ media download và có luồng quản lý riêng. CacheStorage được thiết kế cho HTTP response, có key theo request và có thể được Service Worker trả về trực tiếp. Tách riêng hai mục tiêu giúp trang Storage không nhầm runtime engine với media của người dùng.

### 3.4. Nguyên tắc tách biệt

- Xóa runtime cache không được xóa OPFS media, metadata media, playlist hoặc lịch sử người dùng.
- Xóa media không được xóa runtime cache.
- Clear app shell cache không được xóa runtime cache.
- Runtime cache không được dùng làm nơi lưu video/audio đã tải.
- Không dùng một cache name chung cho shell, thumbnails, media và WASM runtime.

---

## 4. Runtime Asset Manifest

Manifest là nguồn dữ liệu chuẩn để biết ứng dụng cần tải file nào. Không viết danh sách URL/phiên bản rải rác ở UI, Service Worker và extractor.

### 4.1. Yêu cầu đối với manifest

Manifest cần được tạo hoặc xác định ở build time từ:

- Package version chính xác lấy từ lockfile/package metadata.
- Các file đã vendoring trong `public/vendor/yt-dlp-wasm`.
- URL runtime được package sử dụng thực tế: Pyodide, FFmpeg core, wheel và các dependency phụ thuộc.
- Cấu hình URL override từ environment nếu được bật.
- Danh sách các file phụ thuộc được xác minh bằng cách inspect import/worker code và network requests khi chạy extractor.

Không giả định ba file `browser.mjs`, `worker.mjs`, `wheel.json` là toàn bộ runtime. Coding agent phải xác minh runtime có tải thêm `.wasm`, `.data`, `.js`, `.mjs`, wheel hoặc file phụ trợ nào khác. Đặc biệt kiểm tra những request được tạo động từ worker.

### 4.2. Ví dụ schema đề xuất

Schema dưới đây là định hướng, cần điều chỉnh theo convention TypeScript hiện tại. Không nhất thiết phải tạo đúng tên file/thư mục nếu repo đã có cấu trúc tương đương.

```ts
export type RuntimeAssetKind =
  | 'engine-module'
  | 'worker-script'
  | 'wasm-binary'
  | 'data-file'
  | 'wheel'
  | 'metadata'
  | 'support-script';

export interface RuntimeAssetManifestEntry {
  id: string;
  kind: RuntimeAssetKind;
  url: string;
  required: boolean;
  expectedBytes?: number;
  sha256?: string;
  contentType?: string;
  version: string;
  cacheable: boolean;
  description?: string;
}

export interface RuntimeAssetManifest {
  schemaVersion: 1;
  runtimeId: 'yt-dlp-wasm';
  runtimeVersion: string;
  manifestVersion: string;
  generatedAt: string;
  assets: RuntimeAssetManifestEntry[];
}
```

### 4.3. Các thuộc tính bắt buộc/khuyến nghị

- `id`: stable, duy nhất trong manifest.
- `url`: URL chuẩn hóa tuyệt đối khi runtime manager sử dụng. Không tự ghép hoặc sửa URL tùy tiện ở nhiều nơi.
- `required`: phân biệt file bắt buộc và optional.
- `expectedBytes`: dùng ước lượng quota và tiến trình tổng; nếu không biết chính xác thì bỏ qua, không bịa.
- `sha256`: nên có đối với tài nguyên self-host/build-controlled. Chỉ kiểm tra checksum khi có hash tin cậy.
- `version`: version nguồn của asset hoặc version runtime gắn với manifest.
- `cacheable`: chỉ đánh dấu true sau khi xác nhận response có thể lưu và phục vụ đúng origin/CORS.
- `contentType`: hỗ trợ diagnostics và xác minh response.

### 4.4. Sinh manifest

Nên mở rộng `scripts/sync-ytdlp-vendor.mjs` hoặc tạo script build riêng theo convention hiện tại để:

1. Đọc package version chính xác.
2. Xác nhận file vendor cần thiết tồn tại.
3. Phát hiện/đọc metadata về runtime URL.
4. Tạo manifest có version nhất quán.
5. Nếu có SHA-256, tính từ chính file local đã vendoring hoặc artifact tải về trong pipeline đáng tin cậy.
6. Fail build nếu thiếu required asset hoặc manifest không hợp lệ.
7. Không commit hoặc tạo checksum giả cho asset CDN không được xác minh.

Nếu một asset CDN không thể kiểm soát nội dung tại build time, ưu tiên self-host asset đó. Trường hợp vẫn phải dùng CDN, đánh dấu rõ `external`, yêu cầu CORS phù hợp, chỉ cache response hợp lệ và thể hiện rõ hạn chế xác minh. Không cache opaque response như một asset đã được integrity-verified.

### 4.5. Quy tắc URL và bảo mật

- Chỉ cho phép các origin được cấu hình/tin cậy.
- Ưu tiên URL same-origin dưới `/vendor/...` để Service Worker kiểm soát và kiểm tra response nhất quán.
- Không nhận URL runtime tùy ý từ user input.
- Kiểm tra protocol `https:` ở production; chỉ cho phép `http:` trong local development khi phù hợp.
- Không đưa credential/cookie/token vào request runtime.
- Không cache response có thông tin xác thực hoặc response user-specific.
- Chuẩn hóa URL để không tạo nhiều cache key cho cùng một file do query/hash không cần thiết.

---

## 5. Thiết kế các module đề xuất

Coding agent cần ưu tiên tái sử dụng cấu trúc module hiện tại. Đây là ranh giới chức năng đề xuất, không phải yêu cầu tạo thật nhiều abstraction nếu repo đã có service tương tự.

### 5.1. Runtime manifest

Trách nhiệm:

- Expose manifest hiện tại cho client.
- Validate schema và duplicate IDs/URLs.
- Tính cache namespace theo runtime version/manifest version.
- Hỗ trợ migration khi schema version thay đổi.

### 5.2. Runtime cache repository

Trách nhiệm:

- Mở đúng CacheStorage namespace.
- `match`, `put`, `delete`, `keys` cho từng asset.
- Trả metadata response (status, content-type, content-length nếu có).
- Không tự quyết định trạng thái UI.
- Không xóa cache shell hoặc cache thuộc module khác.

### 5.3. Runtime metadata repository

Trách nhiệm:

- Lưu manifest snapshot/manifest version.
- Lưu trạng thái mỗi asset: `missing`, `downloading`, `cached`, `verifying`, `valid`, `invalid`, `failed`.
- Lưu bytes, checksum verified, timestamps, lỗi gần nhất.
- Lưu runtime cache version đang active.
- Dùng Dexie schema hiện tại nếu hợp lý; nếu không, tạo database/table có version/migration được kiểm soát.

Không lưu Blob/WASM binary vào metadata table nếu CacheStorage đã giữ response.

### 5.4. Runtime manager/orchestrator

API logic cần có các operation tương đương:

```ts
interface RuntimeManager {
  getManifest(): RuntimeAssetManifest;
  getStatus(): Promise<RuntimeManagerSnapshot>;
  inspectCache(): Promise<RuntimeManagerSnapshot>;
  prepare(options?: PrepareOptions): Promise<PrepareResult>;
  update(options?: PrepareOptions): Promise<PrepareResult>;
  repair(assetIds?: string[]): Promise<PrepareResult>;
  verify(options?: VerifyOptions): Promise<VerifyResult>;
  clear(options?: ClearRuntimeOptions): Promise<void>;
  subscribe(listener: (snapshot: RuntimeManagerSnapshot) => void): () => void;
  cancel(): void;
}
```

API trên là contract định hướng; giữ tên/style của repo nếu đã có pattern phù hợp.

### 5.5. Extractor engine state store

Tách riêng trạng thái thực thi engine khỏi trạng thái cache:

**Runtime cache state**
- `unknown`
- `checking`
- `not-prepared`
- `partial`
- `downloading`
- `verifying`
- `ready`
- `outdated`
- `repair-needed`
- `failed`
- `unsupported`

**Engine initialization state**
- `idle`
- `loading`
- `ready`
- `failed`
- `unsupported`

Không gộp hai state machine thành một giá trị boolean. Có thể expose snapshot tổng hợp cho UI nhưng phải giữ hai nguồn trạng thái riêng.

### 5.6. Error model

Chuẩn hóa các lỗi quan trọng để UI và log phân biệt được:

- `UNSUPPORTED_BROWSER`
- `WORKER_UNAVAILABLE`
- `RUNTIME_MANIFEST_INVALID`
- `ASSET_NOT_FOUND`
- `HTTP_ERROR`
- `NETWORK_ERROR`
- `CORS_OR_OPAQUE_RESPONSE`
- `CONTENT_TYPE_MISMATCH`
- `SIZE_MISMATCH`
- `CHECKSUM_MISMATCH`
- `QUOTA_EXCEEDED`
- `STORAGE_UNAVAILABLE`
- `CACHE_WRITE_FAILED`
- `CANCELLED`
- `ENGINE_INIT_FAILED`

Thông báo người dùng nên dễ hiểu; diagnostics có thể giữ error code, URL rút gọn, HTTP status và stack trace đã lọc dữ liệu nhạy cảm.

---

## 6. Quy trình Prepare Runtime

### 6.1. Khi người dùng nhấn Prepare

1. Kiểm tra browser capability cần thiết: CacheStorage, IndexedDB, Service Worker control/scope, Worker và khả năng runtime hiện có.
2. Đọc manifest hiện tại và validate schema.
3. Kiểm tra `navigator.storage.estimate()`; xác định quota/usage và tổng `expectedBytes` của required assets.
4. Nếu dung lượng trống không đủ hoặc không thể ước tính an toàn, cảnh báo và không bắt đầu tải tự động. Không coi `quota - usage` là dung lượng chắc chắn được cấp.
5. Kiểm tra asset đã có trong CacheStorage. Không tải lại asset có đúng version và vượt qua verify policy.
6. Tạo cache namespace tạm cho manifest/runtime version mới. Không ghi đè trực tiếp cache đang active.
7. Tải các asset còn thiếu với concurrency thấp (mặc định 1–2 request đồng thời; cho phép cấu hình bảo thủ trên thiết bị di động).
8. Cập nhật tiến trình tổng và theo asset.
9. Kiểm tra HTTP status, content-type, content-length/size nếu biết, checksum nếu manifest có hash.
10. Chỉ đánh dấu asset `valid` sau khi verify thành công.
11. Khi tất cả required asset hợp lệ, đánh dấu version mới là `ready` và chuyển active pointer.
12. Giữ cache trước đó trong giai đoạn an toàn/rollback; dọn cache cũ theo chính sách retention riêng.
13. Phát event/state update để UI cập nhật ngay, không cần reload trang.

### 6.2. Tiến trình và cancel

- Có progress tổng theo bytes nếu manifest có `expectedBytes`; nếu thiếu, dùng số file hoàn tất/tổng file và hiển thị là tiến trình ước lượng.
- Tiến trình không được hiển thị 100% trước khi verify hoàn tất.
- Có thể hiển thị tên asset đang tải, dung lượng đã nhận và tổng dự kiến.
- Hỗ trợ AbortController/cancel.
- Khi cancel hoặc tải lỗi: không promote cache tạm thành active.
- Xóa các entry dở dang trong cache tạm nếu biết chắc không có consumer đang dùng; lưu lỗi phục vụ retry.
- Không để Promise tải lỗi bị giữ vĩnh viễn trong state như thể đang tải.

### 6.3. Tải theo nhóm và giới hạn bộ nhớ

- Required assets tải trước; optional assets chỉ tải sau hoặc theo nhu cầu.
- Không `Promise.all()` tải tất cả asset lớn một lúc trên Android.
- Giới hạn concurrency mặc định 1 hoặc 2; không tự tăng theo CPU quá mức.
- Dùng streaming response khi có thể; tránh đọc mọi file lớn thành `ArrayBuffer` cùng lúc.
- Nếu API CacheStorage không cung cấp progress trực tiếp, có thể dùng `ReadableStream.tee()` để đếm bytes trong lúc nhánh còn lại được ghi cache. Phải xử lý cancel/backpressure và kiểm thử trên browser mục tiêu. Nếu cách này không ổn định, hiển thị progress theo file thay vì buffering toàn bộ file vào RAM.
- Không giữ đồng thời nhiều bản sao của file lớn trong JavaScript heap.

### 6.4. Kiểm tra response

Chỉ chấp nhận response khi:

- `response.ok === true`.
- Response không phải `opaque` nếu cần xác minh status/content/size/hash.
- Content-Type phù hợp với manifest hoặc dạng binary hợp lệ theo runtime.
- Nếu có expected size, size nằm trong sai số hợp lý đã định nghĩa; nếu kích thước không thể đọc do streaming/CDN thì không bịa kết quả verify.
- Nếu có SHA-256, so khớp chính xác.

Lưu ý: một số CDN có thể trả content-type không chuẩn hoặc header không expose qua CORS. Không nới verify một cách âm thầm; ghi rõ rule cho asset đó và ưu tiên self-host.

---

## 7. Service Worker và Cache Lifecycle

### 7.1. Cache namespace

Giữ shell cache tách biệt. Đặt tên runtime cache theo runtime ID và manifest/runtime version, ví dụ:

```text
 tm-youtube-shell-v4
 tm-youtube-runtime-ytdlp-wasm-v<runtimeVersion>-m<manifestVersion>
```

Tên thực tế phải thống nhất qua helper/manifest, không tạo string rải rác giữa page, worker và service worker.

### 7.2. Sửa activate cleanup

Đây là hạng mục bắt buộc trước khi phát hành:

- Không còn logic “xóa mọi cache khác `CACHE_NAME`”.
- Xác định cache do app sở hữu bằng namespace allowlist/prefix có kiểm soát.
- Bảo vệ cache runtime đang active và cache version trước đó nếu đang trong retention window.
- Xóa cache shell cũ theo shell version policy.
- Không xóa cache do browser/ứng dụng khác quản lý.
- Không xóa cache runtime mới tạo trong lúc app còn client cũ hoạt động.

Ví dụ pseudo logic:

```js
const APP_CACHE_PREFIXES = [
  'tm-youtube-shell-',
  'tm-youtube-runtime-ytdlp-wasm-',
];

// Chỉ dọn cache thuộc namespace của app và không nằm trong allowlist active/retained.
// Tuyệt đối không xóa tất cả cache chỉ vì tên khác CACHE_NAME.
```

Đây chỉ là ví dụ; cần hoàn thiện với active manifest pointer và migration rules.

### 7.3. Runtime fetch strategy

- Với asset same-origin đã khai báo trong manifest: ưu tiên cache-first khi bản cache đúng version, sau đó network fallback.
- Không cache URL bất kỳ chỉ vì URL có đuôi `.wasm`.
- Chỉ intercept asset runtime đã được allowlist/manifest xác nhận.
- Nếu cache thiếu và network còn, có thể network fetch bình thường; không biến lỗi cache thành lỗi chặn app.
- Với request `Range`, không áp dụng runtime strategy nếu tài nguyên không yêu cầu Range; tiếp tục giữ hành vi đặc biệt của media Range hiện có.
- Không thay đổi route navigation strategy, API strategy, icon strategy hoặc media streaming strategy ngoài phạm vi cần thiết.
- Không cache API/user-specific response.

### 7.4. CDN và worker imports

Một số file runtime có thể được worker tải động hoặc import từ CDN. Phải xác minh trên browser thực tế:

1. URL cuối cùng của từng request.
2. Request được phát sinh từ Window hay Worker.
3. Service Worker có kiểm soát request đó không.
4. CORS/credentials/response type.
5. Worker module import có dùng đúng URL tương đối/tuyệt đối.
6. Khi offline, worker có nạp được các dependency đã cache hay không.

Nếu worker request không thể được Service Worker phục vụ ổn định, ưu tiên self-host runtime dependency dưới cùng origin và cấu hình engine dùng URL đó. Không tuyên bố offline runtime sẵn sàng chỉ vì page đã cache một vài file.

### 7.5. Client/SW coordination

- Runtime manager có thể gửi message tới SW để yêu cầu đọc manifest/kiểm tra trạng thái hoặc yêu cầu cập nhật cache nếu đó là thiết kế đã chọn.
- Định nghĩa message type có version, payload được validate và correlation ID khi cần.
- Luôn có fallback khi SW chưa active/controlling: manager có thể gọi fetch/CacheStorage trực tiếp cho việc prepare; UI báo rõ trạng thái SW nếu ảnh hưởng khả năng offline.
- Không tạo hai nguồn sự thật khác nhau giữa page và SW. Manifest là nguồn chuẩn; SW chỉ thực thi cache/fetch policy.

---

## 8. Tích hợp với `ytDlpClient` và extractor

### 8.1. Giữ lazy initialization

Mặc định, engine tiếp tục lazy-load khi lần đầu người dùng dùng extractor. Việc thêm Prepare không có nghĩa phải khởi tạo engine ngay khi app mở.

- `prepare()` chỉ tải/kiểm tra asset và cache.
- `getHandle()` tiếp tục khởi tạo engine đúng lúc cần, trừ khi người dùng bấm nút Test/Verify Engine rõ ràng.
- Không tạo worker hoặc tải Pyodide chỉ để render trang chủ.

### 8.2. Sửa trạng thái `handlePromise`

Thiết kế trạng thái cần phân biệt:

- Chưa yêu cầu khởi tạo: `idle`.
- Đang import/khởi tạo: `loading`.
- Khởi tạo hoàn tất và handle usable: `ready`.
- Lỗi: `failed` kèm error code.
- Không hỗ trợ: `unsupported`.

Yêu cầu triển khai:

- Đặt `loading` đồng bộ trước khi bắt đầu async initialization.
- Đặt `ready` sau khi `createYtDlp` và các bước bắt buộc hoàn thành, không phải khi Promise vừa tồn tại.
- Đặt `failed` khi Promise reject; có chính sách retry/clear failed promise hợp lý.
- Khi runtime cache được sửa chữa, cung cấp thao tác reset/retry có chủ đích; không tự lặp retry vô hạn.
- Expose subscription hoặc store reactive để các component đang mở cập nhật ngay.
- Giữ API tương thích của `getClientEngineStatus()` nếu nhiều nơi đang dùng; nếu thay đổi, cập nhật toàn bộ call sites và tests.

### 8.3. Resolve asset URL từ manifest

- Tất cả URL runtime phải được resolve từ một nguồn cấu hình thống nhất.
- Không để `ytDlpClient`, Service Worker và Settings tự có ba danh sách URL khác nhau.
- Nếu package cần biến môi trường đặc biệt (Pyodide URL, FFmpeg core URL, wheel URL), map những biến đó vào manifest/URL resolver.
- Kiểm tra URL override không phá cache key hoặc mismatch manifest.
- Khi runtime version đổi, version manifest/cache namespace phải đổi.

### 8.4. Không làm ảnh hưởng các phần khác

- Không thay đổi cách chọn nguồn video/audio.
- Không thay đổi Listen mode hoặc audio playback service.
- Không thay đổi Player Coordinator.
- Không thay đổi provider policy/licensing logic ngoài việc hiển thị chính xác runtime asset và license info.
- Không đổi semantics của API tải media hoặc metadata media.

---

## 9. Giao diện quản trị trong Settings

Có thể đặt dưới `Settings → Providers` hiện có hoặc tạo `Settings → Runtime` nếu phù hợp navigation. Không tạo trang mới nếu một section trong Providers có thể làm rõ trạng thái mà không quá tải.

### 9.1. Runtime overview

Thông tin nên thể hiện:

- Runtime name: yt-dlp WebAssembly.
- Runtime version và manifest version.
- Trạng thái cache: Not prepared / Partial / Preparing / Ready / Update available / Repair required / Failed.
- Trạng thái engine: Idle / Loading / Ready / Failed / Unsupported.
- Số required assets hợp lệ / tổng required assets.
- Dung lượng runtime cache (tổng và theo file nếu xác định được).
- Thời điểm kiểm tra/tải gần nhất.
- Origin/source: Self-hosted hoặc CDN (không cần show URL dài cho người dùng phổ thông).
- Khả năng sử dụng khi offline đối với runtime assets: Yes / Partial / No, kèm diễn giải rõ ràng.

### 9.2. Hành động

| Action | Kết quả |
|---|---|
| **Prepare Download Engine** | Tải các required assets đang thiếu vào cache version mới và verify. |
| **Check / Verify** | Đối chiếu manifest với CacheStorage, kiểm tra status/size/hash có thể kiểm tra. Không tải lại nếu chưa được yêu cầu. |
| **Update Runtime** | Tải manifest/version hiện hành, verify rồi promote cache mới. |
| **Repair Cache** | Chỉ tải lại asset thiếu/hỏng/sai version; không xóa media. |
| **Cancel** | Dừng operation đang chạy an toàn. |
| **Clear Runtime Cache** | Xóa các cache runtime thuộc app sau xác nhận; giữ shell cache và media. |
| **Retry** | Chạy lại operation thất bại theo lỗi đã xác định. |

### 9.3. Progress UI

Trong lúc tải:

- Progress bar chính.
- `x / y files`.
- Bytes downloaded / estimated total khi có dữ liệu đáng tin.
- Asset hiện đang tải.
- Nút Cancel.
- Trạng thái Verifying sau tải, không gộp vào downloading.

Không hiển thị phần trăm giả hoặc 100% chỉ dựa trên số bytes trước khi checksum/verification hoàn tất.

### 9.4. Auto Prepare (tùy chọn)

Có thể thêm setting **Automatically prepare runtime** nhưng mặc định OFF.

Điều kiện khuyến nghị:

- Người dùng bật rõ ràng trong Settings.
- Không chạy trên lần mở đầu tiên nếu người dùng chưa bật.
- Tôn trọng `navigator.connection.saveData` và `effectiveType` khi browser có hỗ trợ; coi API này là tùy chọn, không phụ thuộc tuyệt đối.
- Nếu nhận biết mạng di động/Save-Data, hoãn và hỏi người dùng hoặc chỉ cho tải thủ công.
- Chỉ chạy khi app đang active/foreground và thiết bị có dung lượng đủ.
- Có thể chỉ tự prepare khi manifest version thay đổi.
- Có thông tin kích thước dự kiến trước khi tải.
- Không tự động tải liên tục mỗi lần app mở.

Nếu không thể xác định Wi-Fi/mobile đáng tin cậy, không suy đoán. Giữ auto prepare ở chế độ thận trọng và luôn cho user biết dung lượng.

### 9.5. Ngôn ngữ giao diện

Tuân theo hệ thống i18n hiện tại của dự án. Nội dung tiếng Việt đề xuất:

- `Chuẩn bị bộ máy tải xuống`
- `Kiểm tra tài nguyên`
- `Đang tải tài nguyên runtime...`
- `Đang xác minh file...`
- `Bộ máy đã sẵn sàng`
- `Một số tài nguyên bị thiếu hoặc không hợp lệ`
- `Cập nhật bộ máy`
- `Sửa chữa cache`
- `Xóa cache bộ máy`
- `Tự động chuẩn bị khi có phiên bản mới`

### 9.6. Accessibility và responsive

- Hoạt động tốt trên màn hình mobile hẹp và Android PWA.
- Có label cho progress bar và status.
- Không chỉ dùng màu để biểu thị state.
- Các thao tác phá hủy như Clear Runtime Cache cần confirm dialog.
- Không làm mất layout hiện có của Provider/Compliance Matrix.

---

## 10. Storage quota và persistence

### 10.1. Kiểm tra quota

- Dùng `navigator.storage.estimate()` nếu khả dụng.
- Hiển thị usage/quota gần đúng, không mô tả là dung lượng đảm bảo.
- So sánh với tổng expectedBytes của required assets cộng buffer an toàn.
- Bắt lỗi `QuotaExceededError` cả lúc ghi cache và metadata.
- Khi thiếu dung lượng, giải thích cách xử lý; không tự xóa media người dùng để nhường chỗ.

### 10.2. Persistent Storage

- Có thể cung cấp nút/request riêng để xin persistent storage qua `navigator.storage.persist()` nếu cần.
- Không gọi và coi như chắc chắn được cấp.
- Trình duyệt có thể từ chối; UI cần phản ánh kết quả.
- Việc xin persistence phải có ngữ cảnh/giải thích cho người dùng; không cần gọi ở mọi app startup.
- Dù persistent được cấp, code vẫn phải xử lý trường hợp cache bị xóa hoặc storage lỗi.

### 10.3. Eviction và cache mất bất ngờ

Browser có thể xóa dữ liệu origin trong một số tình huống. Do đó:

- Mỗi lần vào Settings Runtime có thể chạy inspect nhẹ.
- Trước khi dùng engine, cần xác minh asset bắt buộc đang có hoặc để fetch network fallback.
- Nếu metadata ghi `valid` nhưng CacheStorage entry không còn, chuyển thành `repair-needed`/`partial`.
- Không coi IndexedDB metadata là bằng chứng duy nhất file vẫn tồn tại.
- Khi CacheStorage có asset nhưng metadata thiếu, reconcile bằng manifest; verify trước khi đánh dấu hợp lệ.

---

## 11. Update, rollback và dọn dẹp

### 11.1. Atomic promotion

- Mỗi version tạo cache namespace mới.
- Chỉ promote sang active sau khi tất cả required assets đã verify.
- Nếu update lỗi giữa chừng, cache active cũ vẫn dùng được.
- Không xóa active cache trong lúc engine/worker hiện tại đang dùng nó.

### 11.2. Retention policy

- Giữ tối đa một cache version cũ trong retention window nếu dung lượng cho phép, hoặc giữ cache active cũ cho đến khi bản mới xác minh thành công.
- Sau khi promote, dọn cache cũ theo policy và kiểm tra quota.
- Không xóa cache shell hiện hành.
- Không xóa cache không thuộc namespace TM-Youtube.
- Nếu không xác định được cache nào thuộc runtime manager, không thực hiện destructive cleanup tự động.

### 11.3. Clear Runtime Cache

Khi người dùng xác nhận:

1. Kiểm tra engine đang chạy hay không.
2. Nếu engine đang sử dụng runtime, yêu cầu dừng/đóng engine an toàn hoặc cảnh báo và trì hoãn xóa.
3. Xóa cache namespace runtime thuộc app.
4. Xóa metadata runtime tương ứng.
5. Reset cache state về `not-prepared`.
6. Không xóa app shell cache, IndexedDB media tables, OPFS media, user settings hoặc playback history.
7. Lần dùng extractor sau vẫn có thể lazy-load network như trước.

---

## 12. Logging và diagnostics

Cần log đủ để chẩn đoán nhưng không làm lộ dữ liệu nhạy cảm:

- manifest/runtime version.
- asset ID (không nhất thiết hiển thị URL đầy đủ).
- operation: inspect/prepare/update/repair/clear.
- start/end time và duration.
- HTTP status và content-type.
- expected/actual bytes nếu đọc được.
- checksum result nếu có.
- cache namespace.
- browser capability liên quan.
- error code và nguyên nhân.

Không log cookie, authorization header, token hoặc query string có thể chứa dữ liệu riêng tư. Cung cấp nút copy diagnostics dạng text/JSON đã lọc để người dùng gửi báo lỗi.

---

## 13. Kiểm thử bắt buộc

### 13.1. Unit tests

- Manifest schema hợp lệ/không hợp lệ.
- Duplicate asset IDs và URL.
- Version/cache namespace generation.
- Status transition hợp lệ.
- Progress calculation khi có/không có expectedBytes.
- Error mapping.
- Metadata reconciliation với CacheStorage.
- Không xóa cache ngoài namespace.
- Engine state chuyển `idle → loading → ready` và `idle → loading → failed`.
- Promise bị reject có thể retry sau khi reset đúng cách.

### 13.2. Integration tests

- Prepare toàn bộ asset giả lập thành công.
- Một asset trả 404.
- Network offline giữa chừng.
- Cancel giữa lúc tải.
- Checksum mismatch.
- Size/content-type mismatch.
- CacheStorage put lỗi hoặc quota exceeded.
- Metadata transaction lỗi.
- Cache entry mất nhưng metadata còn.
- Cache entry còn nhưng metadata mất.
- Manifest version mới update thành công.
- Update thất bại nhưng cache active cũ còn nguyên.
- Clear Runtime Cache không xóa shell cache và media storage.

### 13.3. Service Worker tests

- Activate SW phiên bản mới không xóa runtime cache được allowlist.
- Activate không xóa cache ngoài namespace của app.
- Runtime asset có cache hợp lệ được trả từ cache.
- Runtime asset cache miss có network fallback.
- Asset không có trong manifest không bị cache tùy tiện.
- Range requests/media playback vẫn giữ hành vi cũ.
- API response không bị cache nhầm.
- Kiểm tra behavior khi client đang dùng SW cũ và SW mới waiting/activated.

### 13.4. End-to-end trên thiết bị

Kiểm thử tối thiểu:

1. Desktop Chrome/Edge.
2. Android Chrome cài PWA.
3. Android Chrome tab thường.
4. Một browser WebKit/Safari nếu dự án có hỗ trợ.

Kịch bản Android PWA quan trọng:

- Cài app mới, không prefetch: vào app bình thường, chưa tải runtime.
- Mở Settings, xem kích thước dự kiến, nhấn Prepare.
- Theo dõi tiến trình, chuyển màn hình trong app, quay lại thấy trạng thái đúng.
- Đóng/mở lại PWA, cache còn và status inspect chính xác.
- Bật airplane mode rồi kiểm tra runtime assets cache được load (không kỳ vọng thao tác truy vấn/tải YouTube hoạt động offline).
- Thử thiếu dung lượng/quota.
- Update phiên bản manifest.
- Clear runtime cache và xác nhận media đã tải vẫn còn.

### 13.5. Regression tests

- Extractor hoạt động như trước khi không có runtime cache.
- Extractor hoạt động sau Prepare.
- Lazy-load vẫn hoạt động mặc định.
- Không phát sinh tải runtime ngay lúc mở trang chủ.
- Không làm thay đổi playback/audio/video/Listen behavior.
- Không làm thay đổi provider enable/disable policy.
- Không làm thay đổi license/compliance display hiện có.

---

## 14. Tiêu chí nghiệm thu

Chỉ coi hạng mục hoàn thành khi đáp ứng toàn bộ nhóm tiêu chí sau.

### A. Runtime manifest

- [ ] Tất cả required runtime asset được xác định từ implementation thực tế.
- [ ] Manifest version đồng bộ với package/lockfile và asset version.
- [ ] Manifest được validate ở build/test.
- [ ] Không có URL/version hard-code trùng lặp giữa extractor, SW và UI.

### B. Cache và metadata

- [ ] Runtime responses lưu ở CacheStorage namespace riêng.
- [ ] Metadata lưu trong IndexedDB/Dexie và có migration.
- [ ] Cache hit được xác minh theo policy.
- [ ] Missing/corrupted/outdated cache được phát hiện.
- [ ] Không lưu binary runtime vào localStorage.
- [ ] OPFS vẫn chỉ quản lý media theo thiết kế hiện tại.

### C. Prepare/Repair/Update

- [ ] Có Prepare thủ công với progress.
- [ ] Có Cancel/Retry.
- [ ] Có verify status/size/hash theo khả năng manifest.
- [ ] Có Repair chỉ tải lại file hỏng/thiếu.
- [ ] Update có cache version mới và atomic promotion.
- [ ] Update fail không phá cache active cũ.

### D. Service Worker

- [ ] Activate cleanup không còn xóa mọi cache ngoài shell.
- [ ] Runtime cache được giữ theo allowlist/version policy.
- [ ] Fetch strategy chỉ áp dụng asset đã khai báo.
- [ ] CDN/Worker request behavior đã được xác minh thực tế.
- [ ] Media Range và API caching không bị regression.

### E. UI và trạng thái

- [ ] Settings hiển thị runtime version, cache state, engine state và dung lượng.
- [ ] Có Prepare, Verify, Update, Repair, Clear và Cancel phù hợp.
- [ ] UI cập nhật bằng subscription/event, không chỉ đọc status một lần khi mount.
- [ ] Engine `ready` chỉ được báo sau initialization thực sự thành công.
- [ ] Auto Prepare mặc định OFF và có kiểm soát dữ liệu di động.

### F. An toàn dữ liệu và hiệu năng

- [ ] Clear runtime không xóa media, app shell hoặc dữ liệu người dùng.
- [ ] Không tự xóa media để giải phóng quota.
- [ ] Có giới hạn concurrency và tránh nạp nhiều file lớn vào RAM.
- [ ] Xử lý QuotaExceededError, offline, CORS, checksum và cancellation.
- [ ] Không tự tải runtime dung lượng lớn lúc app startup.

### G. Regression

- [ ] Build, lint, typecheck và test liên quan đều pass.
- [ ] Extractor vẫn chạy trong chế độ lazy-load cũ.
- [ ] Prepare giúp lần dùng tiếp theo tận dụng cache.
- [ ] Các chức năng player và Listen hiện tại không bị ảnh hưởng.

---

## 15. Kế hoạch triển khai đề xuất

### Phase 0 — Rà soát dependency và runtime network graph

1. Đọc lại `ytDlpClient.ts`, worker, package source và lockfile.
2. Chạy extractor trong browser và ghi lại toàn bộ network requests liên quan runtime.
3. Phân loại asset same-origin/CDN, required/optional, worker/page initiated.
4. Xác minh URL override từ `.env` và defaults.
5. Xác minh license/source/redistribution constraints của từng asset trước khi self-host.
6. Chốt manifest và test fixture.

**Deliverable:** runtime asset inventory có version, URL pattern, size (nếu đo được), source, required flag, CORS/cache feasibility.

### Phase 1 — Manifest + storage foundation

1. Sinh manifest ở build time.
2. Tạo manifest validator.
3. Tạo CacheStorage repository.
4. Tạo metadata repository tích hợp Dexie hoặc DB hiện có.
5. Tạo cache namespace/version helper.
6. Viết unit tests.

**Deliverable:** có thể inspect manifest và cache state mà chưa thay đổi extractor.

### Phase 2 — Service Worker safety và cache serving

1. Sửa activate cleanup theo allowlist.
2. Tách runtime cache khỏi shell cache.
3. Bổ sung runtime asset allowlist/fetch policy.
4. Xác minh same-origin + worker import.
5. Viết SW lifecycle tests.

**Deliverable:** cache runtime không bị xóa nhầm và được phục vụ đúng khi hợp lệ.

### Phase 3 — Prepare / Verify / Repair / Update manager

1. Implement state machine.
2. Implement quota preflight.
3. Implement download queue giới hạn concurrency.
4. Implement progress, cancel, retry.
5. Implement size/hash/content verification.
6. Implement atomic promote/rollback/cleanup.
7. Implement reconciliation cache ↔ metadata.

**Deliverable:** runtime manager hoạt động độc lập với UI.

### Phase 4 — Extractor integration

1. Resolve asset URLs qua manifest.
2. Sửa engine initialization state.
3. Thêm subscription/state events.
4. Bảo đảm lazy initialization không đổi.
5. Thử chạy extractor với cache có/không có và khi offline ở mức runtime assets.

**Deliverable:** engine dùng đúng cache khi khả dụng, network fallback khi chưa prepare.

### Phase 5 — Settings UI

1. Thêm Runtime section vào Providers hoặc Settings Runtime.
2. Hiển thị cache state, engine state, version, dung lượng và capability.
3. Thêm Prepare/Verify/Update/Repair/Cancel/Clear.
4. Thêm Auto Prepare tùy chọn, mặc định OFF.
5. Thêm diagnostics export/copy.
6. Responsive + i18n + accessibility.

**Deliverable:** người dùng tự quản lý runtime mà không cần DevTools.

### Phase 6 — Device QA và release

1. Chạy unit/integration/e2e.
2. Test Android PWA thực tế.
3. Test SW update từ phiên bản trước.
4. Test quota thấp, offline, cancel và corrupt cache.
5. Kiểm tra dung lượng cache tăng thêm.
6. Rà soát license và deployment headers.
7. Cập nhật tài liệu dự án và release notes.

**Deliverable:** hoàn thành acceptance checklist và báo cáo test.

---

## 16. Chỉ dẫn trực tiếp cho AI coding agent

Hãy thực hiện hạng mục này như một nâng cấp end-to-end, không chỉ tạo UI giả lập hoặc chỉ thêm một hàm cache đơn lẻ.

### 16.1. Quy tắc làm việc

1. Đọc `AGENTS.md`, `README`, cấu trúc module và các tài liệu architecture/ADR hiện có trước khi sửa.
2. Kiểm tra `git status`, branch và HEAD. Không ghi đè thay đổi chưa commit của người dùng.
3. Đọc lại các file ở mục 2; không giả định line number hoặc API cũ còn nguyên.
4. Tìm tất cả nơi gọi `getClientEngineStatus`, `getHandle`, `createYtDlp`, `ENGINE_URL` và các biến `NEXT_PUBLIC_YTDLP_*`.
5. Kiểm tra nguồn runtime/package để xác định đầy đủ dependency và license. Không tự đoán danh sách file.
6. Lập runtime asset inventory trước khi code cache.
7. Triển khai từng phase, chạy test sau từng phase.
8. Tận dụng thư viện, Dexie database, Zustand/store, i18n và UI component hiện có; không thêm dependency mới nếu Web APIs hiện có đủ.
9. Không chuyển runtime binary vào localStorage hoặc OPFS chỉ để dễ triển khai.
10. Không thay đổi scope sang viết lại extractor, playback engine hoặc downloader architecture.

### 16.2. Những điều không được làm

- Không tải tự động toàn bộ WASM runtime ở app startup.
- Không bật Auto Prepare mặc định.
- Không xóa tất cả CacheStorage keys trong Service Worker activate.
- Không xóa media/OPFS khi Clear Runtime Cache.
- Không báo engine `ready` chỉ vì một Promise đã tồn tại.
- Không đánh dấu runtime cache `ready` khi chỉ có metadata mà không có response thực.
- Không coi CDN opaque response là đã kiểm tra checksum thành công.
- Không cache tất cả request có đuôi `.wasm` một cách rộng rãi.
- Không tải tất cả file lớn đồng thời.
- Không tuyên bố app có thể download/stream YouTube hoàn toàn offline chỉ vì runtime assets đã cache.
- Không làm thay đổi trải nghiệm Listen hiện tại hoặc player coordination.

### 16.3. Cách báo cáo sau khi hoàn thành

Cuối quá trình, cung cấp báo cáo gồm:

1. Tóm tắt kiến trúc thực tế đã triển khai.
2. Danh sách file tạo/sửa và vai trò từng file.
3. Asset inventory cuối cùng: file, source, version, expected size, required/optional, checksum policy.
4. Cache namespace và lifecycle policy.
5. State machine cache và engine.
6. Hành vi Prepare/Update/Repair/Clear.
7. Các giới hạn browser/CDN/worker còn tồn tại.
8. Kết quả lint/typecheck/unit/integration/e2e/build.
9. Kết quả test Android PWA nếu có thiết bị; nếu chưa test thiết bị thật phải nói rõ.
10. Các mục chưa hoàn thành hoặc cần quyết định, không đánh dấu done khi chưa xác minh.

---

## 17. Tài liệu kỹ thuật tham khảo

Dùng tài liệu chính thức để xác minh behavior/API tại thời điểm triển khai; không dựa vào trí nhớ nếu browser behavior thay đổi:

- MDN — Cache API: https://developer.mozilla.org/docs/Web/API/Cache
- MDN — CacheStorage: https://developer.mozilla.org/docs/Web/API/CacheStorage
- MDN — Storage quotas and eviction criteria: https://developer.mozilla.org/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria
- MDN — StorageManager.persist(): https://developer.mozilla.org/docs/Web/API/StorageManager/persist
- MDN — Web Storage API: https://developer.mozilla.org/docs/Web/API/Web_Storage_API
- MDN — Service Worker API: https://developer.mozilla.org/docs/Web/API/Service_Worker_API
- MDN — ReadableStream.tee(): https://developer.mozilla.org/docs/Web/API/ReadableStream/tee

---

## 18. Định nghĩa hoàn thành

Hạng mục này được xem là hoàn thành khi TM-Youtube có thể **quản trị runtime WASM một cách minh bạch và an toàn ở phía người dùng**: biết cần những file nào, đang có những file nào, phiên bản nào, dung lượng bao nhiêu, file nào lỗi, có thể chuẩn bị/cập nhật/sửa chữa/xóa độc lập; Service Worker không vô tình xóa cache; extractor vẫn lazy-load khi chưa chuẩn bị; và trải nghiệm Android PWA không bị tải dữ liệu lớn ngoài ý muốn.

Đây là hệ thống **quản lý tài nguyên runtime**, không phải hệ thống lưu trữ media và cũng không phải chế độ tải YouTube offline.

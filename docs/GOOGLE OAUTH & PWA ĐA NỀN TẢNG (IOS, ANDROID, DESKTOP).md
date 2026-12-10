# CHUẨN KỸ THUẬT TRIỂN KHAI: GOOGLE OAUTH & PWA ĐA NỀN TẢNG (IOS, ANDROID, DESKTOP)

> **Mục đích tài liệu:** Đây là tài liệu đặc tả kỹ thuật chuẩn (Standard Operating Procedure - SOP) dành cho các AI Coding Assistant (Cursor, Windsurf, Copilot, Gemini, Claude...) và lập trình viên. Khi nhận được yêu cầu tích hợp Đăng nhập Google và tối ưu PWA cho bất kỳ ứng dụng web nào, hệ thống **BẮT BUỘC** tuân thủ đầy đủ các cấu hình và logic dưới đây.

---

## PHẦN 1: CẤU HÌNH HTML META TAGS CHUẨN ĐA NỀN TẢNG

Để đảm bảo PWA hoạt động tràn viền, hiển thị đúng icon, không bị Safari mở văng ra trình duyệt ngoài và tương thích với tai thỏ/Dynamic Island trên iOS, hãy chèn toàn bộ khối thẻ sau vào thẻ `<head>` của file HTML gốc (`index.html` hoặc `app/layout.tsx` / `_document.tsx`):

```html
<!-- 1. Viewport tối ưu cho PWA & Tai thỏ / Dynamic Island (iOS) -->
<meta 
  name="viewport" 
  content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover" 
/>

<!-- 2. Liên kết Web App Manifest (Chuẩn Android, Desktop & iOS 16.4+) -->
<link rel="manifest" href="/manifest.json" />
<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)" />
<meta name="theme-color" content="#0f172a" media="(prefers-color-scheme: dark)" />

<!-- 3. Apple iOS / iPadOS PWA Meta Tags (Bắt buộc vì WebKit không đọc hết manifest.json) -->
<meta name="apple-mobile-web-app-capable" content="yes" />
<meta name="mobile-web-app-capable" content="yes" />
<!-- Chọn 1 trong 3: 'default' | 'black' | 'black-translucent' (khuyên dùng để tràn viền) -->
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
<meta name="apple-mobile-web-app-title" content="[TÊN_ỨNG_DỤNG]" />

<!-- 4. Bộ Icon chuẩn cho iOS (Lưu ý: Dùng nền đặc, KHÔNG dùng nền trong suốt) -->
<link rel="apple-touch-icon" href="/icons/apple-touch-icon-180x180.png" />
<link rel="apple-touch-icon" sizes="152x152" href="/icons/apple-touch-icon-152x152.png" />
<link rel="apple-touch-icon" sizes="167x167" href="/icons/apple-touch-icon-167x167.png" />
<link rel="apple-touch-icon" sizes="180x180" href="/icons/apple-touch-icon-180x180.png" />

<!-- 5. Favicon chuẩn cho Desktop -->
<link rel="icon" type="image/png" sizes="32x32" href="/icons/favicon-32x32.png" />
<link rel="icon" type="image/png" sizes="16x16" href="/icons/favicon-16x16.png" />
```

---

## PHẦN 2: CẤU HÌNH `manifest.json` CHUẨN

Tạo file `public/manifest.json` với cấu trúc bắt buộc sau để đảm bảo Android, Desktop và iOS nhận diện đúng phạm vi ứng dụng (`scope`), ngăn chặn việc mở liên kết OAuth ra trình duyệt bên ngoài:

```json
{
  "name": "[Tên Đầy Đủ Của Ứng Dụng]",
  "short_name": "[Tên Ngắn]",
  "description": "[Mô tả ngắn gọn về ứng dụng]",
  "start_url": "/?source=pwa",
  "scope": "/",
  "display": "standalone",
  "orientation": "portrait",
  "background_color": "#ffffff",
  "theme_color": "#ffffff",
  "icons": [
    {
      "src": "/icons/icon-192x192.png",
      "sizes": "192x192",
      "type": "image/png",
      "purpose": "any"
    },
    {
      "src": "/icons/icon-512x512.png",
      "sizes": "512x512",
      "type": "image/png",
      "purpose": "any"
    },
    {
      "src": "/icons/icon-maskable-512x512.png",
      "sizes": "512x512",
      "type": "image/png",
      "purpose": "maskable"
    }
  ]
}
```

### Quy tắc kiểm tra Icon cho AI:
1. `apple-touch-icon-180x180.png`: Bắt buộc có nền màu đặc (Solid background). Nếu dùng PNG nền trong suốt, iOS sẽ tự động tô màu đen lên phần trong suốt gây lỗi thẩm mỹ.
2. `icon-maskable-512x512.png`: Vùng nội dung chính (logo) phải nằm gọn trong vòng tròn an toàn chiếm **80% diện tích trung tâm** để không bị cắt góc trên Android.

---

## PHẦN 3: CSS SAFE AREA & GIAO DIỆN NATIVE CHO PWA

Khi bật `viewport-fit=cover` và `black-translucent`, nội dung web sẽ tràn lên dưới thanh trạng thái (giờ, pin, tai thỏ) và thanh vuốt Home dưới đáy iPhone. Cần áp dụng quy tắc CSS sau:

```css
:root {
  --sat: env(safe-area-inset-top, 0px);
  --sar: env(safe-area-inset-right, 0px);
  --sab: env(safe-area-inset-bottom, 0px);
  --sal: env(safe-area-inset-left, 0px);
}

/* Ngăn hiệu ứng kéo nảy trang (overscroll bounce) giống web thường */
html, body {
  overscroll-behavior-y: none;
  -webkit-tap-highlight-color: transparent;
}

/* Áp dụng cho Header cố định trên cùng */
.pwa-header {
  padding-top: max(12px, env(safe-area-inset-top));
}

/* Áp dụng cho Bottom Navigation / Thanh điều hướng dưới cùng */
.pwa-bottom-nav {
  padding-bottom: max(12px, env(safe-area-inset-bottom));
}
```

---

## PHẦN 4: KIẾN TRÚC ĐĂNG NHẬP GOOGLE OAUTH ĐA NỀN TẢNG

### 1. Nguyên tắc Bắt buộc (Core Rules)
* **TUYỆT ĐỐI KHÔNG** dùng `iframe` hoặc `popover` để nhúng trang đăng nhập Google (Google chặn 100% qua header `X-Frame-Options: DENY`).
* **TUYỆT ĐỐI KHÔNG** dùng `signInWithPopup` hoặc `window.open()` trên thiết bị **iOS** hoặc môi trường **PWA Standalone**, vì WebKit chặn pop-up và cô lập bộ nhớ giữa các cửa sổ.
* **BẮT BUỘC** sử dụng cơ chế **Tự động nhận diện môi trường (Adaptive Auth Flow)**:
  * **Desktop Browser:** Dùng **Pop-up** (trải nghiệm mượt, không reload trang).
  * **iOS / iPadOS / Android Mobile / PWA Standalone:** Dùng **Redirect** (chuyển hướng toàn trang và quay lại).

### 2. Hàm nhận diện môi trường chuẩn (`utils/platform.ts`)

```typescript
export interface PlatformInfo {
  isIOS: boolean;
  isAndroid: boolean;
  isMobile: boolean;
  isStandalone: boolean;
  shouldUseRedirectAuth: boolean;
}

export function getPlatformInfo(): PlatformInfo {
  if (typeof window === 'undefined') {
    return {
      isIOS: false,
      isAndroid: false,
      isMobile: false,
      isStandalone: false,
      shouldUseRedirectAuth: false,
    };
  }

  const ua = window.navigator.userAgent || '';
  
  // Nhận diện iOS (bao gồm cả iPadOS 13+ giả lập MacIntel)
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  const isAndroid = /Android/i.test(ua);
  const isMobile = isIOS || isAndroid || /Mobi|Android/i.test(ua);

  // Nhận diện ứng dụng đang chạy ở chế độ cài đặt ngoài màn hình chính (PWA)
  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as any).standalone === true ||
    document.referrer.includes('android-app://');

  // Bắt buộc dùng Redirect nếu là iOS, đang chạy trong PWA, hoặc thiết bị di động
  const shouldUseRedirectAuth = isIOS || isStandalone || isMobile;

  return {
    isIOS,
    isAndroid,
    isMobile,
    isStandalone,
    shouldUseRedirectAuth,
  };
}
```

### 3. Triển khai theo từng nền tảng Auth Provider

#### Trường hợp A: Sử dụng Firebase Authentication (Bắt buộc xử lý ITP trên iOS 16.1+)
Từ iOS 16.1+, Safari bật tính năng chặn cookie bên thứ ba (ITP). Nếu để `authDomain` mặc định là `<project-id>.firebaseapp.com`, luồng `signInWithRedirect` sẽ thất bại khi quay lại ứng dụng.

* **Bước 1: Cấu hình Reverse Proxy trên Hosting (Ví dụ `vercel.json`):**
  ```json
  {
    "rewrites": [
      {
        "source": "/__/auth/:path*",
        "destination": "https://[PROJECT_ID].firebaseapp.com/__/auth/:path*"
      }
    ]
  }
  ```
* **Bước 2: Cập nhật `authDomain` trong cấu hình Firebase SDK:**
  Đặt `authDomain` thành chính tên miền đang chạy ứng dụng (ví dụ: `tm-lingo.vercel.app` hoặc `window.location.host` trên client), đồng thời thêm tên miền này vào **Authorized domains** trong Firebase Console và Google Cloud Console (OAuth Redirect URI: `https://[YOUR_DOMAIN]/__/auth/handler`).

* **Bước 3: Code xử lý Login & Hứng kết quả Redirect (`services/auth.ts`):**
  ```typescript
  import { 
    getAuth, 
    GoogleAuthProvider, 
    signInWithPopup, 
    signInWithRedirect, 
    getRedirectResult 
  } from 'firebase/auth';
  import { getPlatformInfo } from '../utils/platform';

  const auth = getAuth();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  // 1. Hàm kích hoạt khi bấm nút "Đăng nhập với Google"
  export async function loginWithGoogle() {
    const { shouldUseRedirectAuth } = getPlatformInfo();

    if (shouldUseRedirectAuth) {
      // Lưu cờ trạng thái vào sessionStorage để hiển thị loading khi trang tải lại
      sessionStorage.setItem('google_auth_redirecting', 'true');
      await signInWithRedirect(auth, provider);
      return null;
    } else {
      // Desktop: Dùng Popup
      const result = await signInWithPopup(auth, provider);
      return result.user;
    }
  }

  // 2. Hàm gọi 1 lần duy nhất khi App khởi chạy (App.tsx / RootLayout)
  export async function handleGoogleRedirectResult() {
    try {
      const result = await getRedirectResult(auth);
      sessionStorage.removeItem('google_auth_redirecting');
      if (result?.user) {
        return result.user;
      }
      return null;
    } catch (error) {
      sessionStorage.removeItem('google_auth_redirecting');
      console.error('Lỗi xác thực Google Redirect:', error);
      throw error;
    }
  }
  ```

#### Trường hợp B: Sử dụng Supabase Auth / NextAuth (Auth.js)
* Các thư viện này mặc định dùng luồng OAuth Redirect chuẩn, tương thích tốt với PWA iOS nếu đảm bảo điều hướng trong cùng một cửa sổ (`window.location.href`).
* **Lưu ý cấu hình Supabase:**
  ```typescript
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: `${window.location.origin}/auth/callback`,
      // Không dùng skipBrowserRedirect: true kết hợp window.open() trên iOS
    },
  });
  ```

---

## PHẦN 5: SERVICE WORKER & HƯỚNG DẪN CÀI ĐẶT PWA (INSTALL PROMPT)

### 1. Quy tắc Service Worker (`sw.js`)
* **KHÔNG** cache các đường dẫn xác thực OAuth (`/auth/*`, `/__/auth/*`, `accounts.google.com`, `/api/auth/*`). Luôn dùng chiến lược `NetworkOnly` cho các route này để tránh lỗi token cũ hoặc sai state OAuth.

### 2. Cơ chế gợi ý cài đặt PWA thông minh theo thiết bị
* **Trên Android / Desktop (Chrome/Edge):** Lắng nghe sự kiện `window.addEventListener('beforeinstallprompt', (e) => ...)` để hiển thị nút **"Cài đặt ứng dụng"** trực tiếp.
* **Trên iOS (Safari / Chrome iOS):** Sự kiện `beforeinstallprompt` **không tồn tại**. Khi phát hiện `isIOS === true && isStandalone === false`, hãy hiển thị một banner/modal hướng dẫn trực quan gồm 2 bước:
  1. Nhấn vào biểu tượng **Chia sẻ (Share)** trên thanh công cụ trình duyệt.
  2. Chọn **Thêm vào Màn hình chính (Add to Home Screen)**.

---

## PHẦN 6: CHECKLIST KIỂM THỬ TRƯỚC KHI DEPLOY (DÀNH CHO AI & DEV)

1. [ ] Thẻ `<meta name="viewport">` có chứa `viewport-fit=cover` chưa?
2. [ ] Thẻ `<meta name="apple-mobile-web-app-capable" content="yes">` và `<link rel="apple-touch-icon">` (nền đặc, 180x180) đã có trong `<head>` chưa?
3. [ ] File `manifest.json` đã khai báo đúng `display: "standalone"` và `scope: "/"` chưa?
4. [ ] Luồng đăng nhập Google có tự động chuyển sang **Redirect** khi mở trên iPhone hoặc trong PWA không?
5. [ ] Nếu dùng Firebase Auth, đã cấu hình Reverse Proxy `/__/auth/*` và trỏ `authDomain` về domain chính để vượt qua ITP của Safari iOS chưa?
6. [ ] Giao diện Header và Bottom Bar đã sử dụng `env(safe-area-inset-top)` và `env(safe-area-inset-bottom)` để tránh bị tai thỏ/thanh Home che khuất chưa?
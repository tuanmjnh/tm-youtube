# CHUẨN KỸ THUẬT TRIỂN KHAI: FIREBASE GOOGLE OAUTH & PWA ĐA NỀN TẢNG

> **Chỉ thị bắt buộc dành cho AI Coding Assistant:** Tài liệu này là chuẩn kỹ thuật duy nhất (Single Source of Truth) cho dự án. **KHÔNG** hỏi lại người dùng về việc lựa chọn nhà cung cấp Auth. Hãy tự động kiểm tra mã nguồn hiện tại, lấy `projectId` từ cấu hình Firebase sẵn có và triển khai đầy đủ theo kiến trúc **Firebase Auth + Reverse Proxy `/__/auth/*`** kết hợp tối ưu PWA đa nền tảng dưới đây.

---

## PHẦN 1: CẤU HÌNH HTML META TAGS CHUẨN ĐA NỀN TẢNG

Chèn toàn bộ khối thẻ sau vào thẻ `<head>` của file HTML gốc (`index.html`, `app/layout.tsx`, hoặc `pages/_document.tsx`) để đảm bảo PWA hiển thị tràn viền, đúng icon và tương thích với tai thỏ/Dynamic Island trên iOS:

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

Tạo hoặc cập nhật file `public/manifest.json` với cấu trúc bắt buộc sau để khóa phạm vi ứng dụng (`scope: "/"`), ngăn chặn iOS mở văng liên kết OAuth ra trình duyệt Safari bên ngoài:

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
1. Nếu thư mục `public/icons/` chưa có đủ file ảnh, hãy tự động tạo các file placeholder SVG/PNG hợp lệ hoặc dùng script tạo icon có nền màu đặc để không bị lỗi 404.
2. `apple-touch-icon-180x180.png`: Bắt buộc dùng nền màu đặc (Solid background), không dùng nền trong suốt.

---

## PHẦN 3: CSS SAFE AREA & GIAO DIỆN NATIVE CHO PWA

Bổ sung các quy tắc CSS sau vào file stylesheet toàn cục (`globals.css` / `index.css`) để nội dung không bị tai thỏ, Dynamic Island hoặc thanh vuốt Home che khuất:

```css
:root {
  --sat: env(safe-area-inset-top, 0px);
  --sar: env(safe-area-inset-right, 0px);
  --sab: env(safe-area-inset-bottom, 0px);
  --sal: env(safe-area-inset-left, 0px);
}

/* Ngăn hiệu ứng kéo nảy trang (overscroll bounce) */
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

## PHẦN 4: KIẾN TRÚC FIREBASE GOOGLE AUTH VƯỢT CHẶN COOKIE IOS (ITP)

### 1. Nguyên lý hoạt động
* Trên **Desktop Browser**: Sử dụng `signInWithPopup` để trải nghiệm mượt mà, không tải lại trang.
* Trên **iOS / iPadOS / Android / PWA Standalone**: Bắt buộc sử dụng `signInWithRedirect` + `getRedirectResult` (vì WebKit chặn `window.open` trong PWA và Google chặn `iframe`/`popover`).
* **Xử lý lỗi ITP của Safari iOS 16.1+**: Safari chặn cookie bên thứ ba từ `<project-id>.firebaseapp.com`. Do đó, ứng dụng **BẮT BUỘC** phải thiết lập Reverse Proxy `/__/auth/*` trên hosting và trỏ `authDomain` của Firebase SDK về chính tên miền đang chạy ứng dụng (`window.location.host`).

### 2. Bước 1: Tự động cấu hình Reverse Proxy (Tìm `projectId` trong code)
AI hãy tự tìm giá trị `projectId` trong cấu hình Firebase hiện tại của dự án và tạo/cập nhật file cấu hình tương ứng với nền tảng hosting:

* **Nếu deploy trên Vercel (`vercel.json`):**
  ```json
  {
    "rewrites": [
      {
        "source": "/__/auth/:path*",
        "destination": "https://[FIREBASE_PROJECT_ID].firebaseapp.com/__/auth/:path*"
      }
    ]
  }
  ```
  *(Lưu ý: Nếu dự án dùng SPA như Vite/React Router có rule rewrite `"source": "/(.*)"` về `"/index.html"`, rule `/__/auth/:path*` **BẮT BUỘC phải đặt nằm phía trên** rule fallback của SPA).*

* **Nếu dùng Next.js (`next.config.js` hoặc `next.config.mjs`):**
  ```javascript
  async rewrites() {
    return [
      {
        source: '/__/auth/:path*',
        destination: 'https://[FIREBASE_PROJECT_ID].firebaseapp.com/__/auth/:path*',
      },
    ];
  }
  ```

### 3. Bước 2: Cấu hình `authDomain` động trong Firebase Init (`firebase.ts`)
Thay vì fix cứng `authDomain: "[PROJECT_ID].firebaseapp.com"`, hãy cấu hình để tự động dùng tên miền hiện tại khi chạy trên trình duyệt (trừ `localhost` có thể giữ nguyên hoặc proxy):

```typescript
import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';

const defaultAuthDomain = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN;

// Trên môi trường production (Vercel/Custom Domain), trỏ authDomain về chính domain hiện tại
// để tận dụng Reverse Proxy /__/auth/* và vượt qua cơ chế chặn cookie của iOS Safari
const resolvedAuthDomain =
  typeof window !== 'undefined' && window.location.hostname !== 'localhost'
    ? window.location.host
    : defaultAuthDomain;

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
  authDomain: resolvedAuthDomain,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID || process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
};

const app = !getApps().length ? initializeApp(firebaseConfig) : getApp();
export const auth = getAuth(app);
```

### 4. Bước 3: Hàm nhận diện thiết bị chuẩn (`utils/platform.ts`)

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

### 5. Bước 4: Service xử lý Đăng nhập & Hứng kết quả Redirect (`services/auth.ts`)

```typescript
import { 
  GoogleAuthProvider, 
  signInWithPopup, 
  signInWithRedirect, 
  getRedirectResult,
  User
} from 'firebase/auth';
import { auth } from '../firebase'; // Điều chỉnh đường dẫn phù hợp với dự án
import { getPlatformInfo } from '../utils/platform';

const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });

/**
 * Kích hoạt đăng nhập Google:
 * - Tự động dùng Redirect trên iOS, Mobile và PWA Standalone.
 * - Tự động dùng Popup trên Desktop Browser.
 */
export async function loginWithGoogle(): Promise<User | null> {
  const { shouldUseRedirectAuth } = getPlatformInfo();

  if (shouldUseRedirectAuth) {
    sessionStorage.setItem('google_auth_redirecting', 'true');
    await signInWithRedirect(auth, provider);
    return null;
  } else {
    const result = await signInWithPopup(auth, provider);
    return result.user;
  }
}

/**
 * BẮT BUỘC gọi hàm này 1 lần duy nhất khi App khởi chạy (trong useEffect của App/RootLayout)
 * để nhận thông tin User sau khi Google Redirect quay trở lại ứng dụng.
 */
export async function handleGoogleRedirectResult(): Promise<User | null> {
  try {
    const result = await getRedirectResult(auth);
    sessionStorage.removeItem('google_auth_redirecting');
    return result?.user || null;
  } catch (error) {
    sessionStorage.removeItem('google_auth_redirecting');
    console.error('[Firebase Auth] Lỗi khi xử lý Google Redirect:', error);
    throw error;
  }
}

export function isRedirectingAuth(): boolean {
  if (typeof window === 'undefined') return false;
  return sessionStorage.getItem('google_auth_redirecting') === 'true';
}
```

---

## PHẦN 5: SERVICE WORKER & GỢI Ý CÀI ĐẶT PWA THÔNG MINH

### 1. Quy tắc Service Worker (`sw.js`)
* **TUYỆT ĐỐI KHÔNG** cache các đường dẫn `/__/auth/*` hoặc `accounts.google.com`. Luôn để các request này đi thẳng qua mạng (`NetworkOnly`) để tránh lỗi sai trạng thái phiên OAuth.

### 2. UI Gợi ý cài đặt PWA theo hệ điều hành
* **Android / Desktop:** Lắng nghe sự kiện `beforeinstallprompt` để hiển thị nút **"Cài đặt ứng dụng"**.
* **iOS (Safari / Chrome iOS):** Khi `isIOS === true && isStandalone === false`, hiển thị hướng dẫn 2 bước:
  1. Nhấn biểu tượng **Chia sẻ (Share)** trên thanh công cụ trình duyệt.
  2. Chọn **Thêm vào Màn hình chính (Add to Home Screen)**.

---

## PHẦN 6: HƯỚNG DẪN BƯỚC CUỐI CHO NGƯỜI DÙNG (SAU KHI AI CODE XONG)

Sau khi AI hoàn tất việc cập nhật mã nguồn, AI cần nhắc người dùng thực hiện 2 thao tác cấu hình trên bảng điều khiển để kích hoạt:
1. **Trên Firebase Console:** Vào **Authentication -> Settings -> Authorized domains** -> Nhấn **Add domain** và thêm tên miền Vercel của ứng dụng (ví dụ: `ten-app.vercel.app`).
2. **Trên Google Cloud Console (của project Firebase đó):** Vào **APIs & Services -> Credentials -> OAuth 2.0 Client IDs (Web client)** -> Thêm `https://ten-app.vercel.app/__/auth/handler` vào mục **Authorized redirect URIs**.
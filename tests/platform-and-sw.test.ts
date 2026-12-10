import { describe, expect, it, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { getPlatformInfo } from '@/lib/platform';

describe('getPlatformInfo (Adaptive OAuth & PWA detection)', () => {
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;

  afterEach(() => {
    Object.defineProperty(globalThis, 'window', {
      value: originalWindow,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'document', {
      value: originalDocument,
      configurable: true,
      writable: true,
    });
  });

  function mockBrowserEnv({
    userAgent,
    platform = 'MacIntel',
    maxTouchPoints = 0,
    standaloneMatch = false,
    navigatorStandalone = false,
    referrer = '',
  }: {
    userAgent: string;
    platform?: string;
    maxTouchPoints?: number;
    standaloneMatch?: boolean;
    navigatorStandalone?: boolean;
    referrer?: string;
  }) {
    Object.defineProperty(globalThis, 'window', {
      value: {
        navigator: {
          userAgent,
          platform,
          maxTouchPoints,
          standalone: navigatorStandalone,
        },
        matchMedia: (query: string) => ({
          matches: query.includes('standalone') ? standaloneMatch : false,
        }),
      },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'document', {
      value: { referrer },
      configurable: true,
      writable: true,
    });
  }

  it('uses popup flow on desktop browsers', () => {
    mockBrowserEnv({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130.0',
      platform: 'MacIntel',
      maxTouchPoints: 0,
    });
    const info = getPlatformInfo();
    expect(info.isIOS).toBe(false);
    expect(info.isMobile).toBe(false);
    expect(info.isStandalone).toBe(false);
    expect(info.shouldUseRedirectAuth).toBe(false);
  });

  it('detects iPhone and forces redirect auth flow', () => {
    mockBrowserEnv({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15',
      platform: 'iPhone',
      maxTouchPoints: 5,
    });
    const info = getPlatformInfo();
    expect(info.isIOS).toBe(true);
    expect(info.isMobile).toBe(true);
    expect(info.shouldUseRedirectAuth).toBe(true);
  });

  it('detects iPadOS desktop-class UA via MacIntel + touch points', () => {
    mockBrowserEnv({
      userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15',
      platform: 'MacIntel',
      maxTouchPoints: 5,
    });
    const info = getPlatformInfo();
    expect(info.isIOS).toBe(true);
    expect(info.shouldUseRedirectAuth).toBe(true);
  });

  it('detects desktop PWA standalone mode and forces redirect auth flow', () => {
    mockBrowserEnv({
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      platform: 'Win32',
      standaloneMatch: true,
    });
    const info = getPlatformInfo();
    expect(info.isStandalone).toBe(true);
    expect(info.shouldUseRedirectAuth).toBe(true);
  });

  it('detects Android WebAPK via referrer', () => {
    mockBrowserEnv({
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Mobile',
      platform: 'Linux armv8l',
      referrer: 'android-app://com.google.android.gm',
    });
    const info = getPlatformInfo();
    expect(info.isAndroid).toBe(true);
    expect(info.isStandalone).toBe(true);
    expect(info.shouldUseRedirectAuth).toBe(true);
  });
});

describe('Service Worker OAuth & Auth Bypass', () => {
  it('excludes /__/auth/, /auth/, /api/auth/, and Google OAuth/YouTube API origins from caching', () => {
    const sw = fs.readFileSync(path.join(process.cwd(), 'public', 'sw.js'), 'utf8');
    expect(sw).toContain('isAuthBypassRequest');
    expect(sw).toContain("'/__/auth/'");
    expect(sw).toContain("'/auth/'");
    expect(sw).toContain("'/api/auth/'");
    expect(sw).toContain('https://accounts.google.com');
    expect(sw).toContain('https://youtube.googleapis.com');
  });
});

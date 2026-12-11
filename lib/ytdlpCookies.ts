/**
 * YouTube answers datacenter IPs (Vercel, Netlify, most PaaS) with "Sign in to confirm
 * you're not a bot". A logged-in cookie jar is the only fix that works without a
 * residential proxy, and yt-dlp applies it as `cookiefile`. Empty means "not configured".
 *
 * Base64 exists because some hosting env UIs mangle the tabs and newlines of cookies.txt.
 */
export function readCookiesFromEnv(
  env: Record<string, string | undefined> = process.env
): string {
  const encoded = env.YOUTUBE_COOKIES_B64?.trim();
  if (encoded) return Buffer.from(encoded, 'base64').toString('utf8');
  return env.YOUTUBE_COOKIES ?? '';
}

/** True when a cookies.txt body looks usable, so a stray newline is not sent as cookies. */
export function hasCookies(cookies: string): boolean {
  return cookies.includes('\t') && cookies.includes('.youtube.com');
}

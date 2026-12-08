import dns from 'node:dns/promises';
import net from 'node:net';

function isDisallowedIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/i, '');
  if (net.isIPv4(clean)) {
    const parts = clean.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(clean)) {
    const lower = clean.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80')) return true;
    if (lower.startsWith('ff')) return true;
    return false;
  }
  return true;
}

/**
 * Rejects URLs that could reach the host's own network, so a server-side proxy
 * cannot be turned into an SSRF pivot.
 */
export async function assertSafeRemoteUrl(rawUrl: string): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Only http(s) URLs are allowed.');
  }
  if (
    parsed.hostname === 'localhost' ||
    parsed.hostname.endsWith('.local') ||
    parsed.hostname.endsWith('.internal')
  ) {
    throw new Error('Private hostnames are not permitted.');
  }

  if (net.isIP(parsed.hostname)) {
    if (isDisallowedIp(parsed.hostname)) {
      throw new Error('Private IP addresses are not permitted.');
    }
    return parsed;
  }

  const records = await dns.lookup(parsed.hostname, { all: true });
  if (!records.length || records.some((r) => isDisallowedIp(r.address))) {
    throw new Error('Resolved destination IP is not permitted.');
  }

  return parsed;
}

export function formatDuration(seconds?: number | null): string {
  if (seconds === undefined || seconds === null || !Number.isFinite(seconds) || seconds < 0) {
    return '--:--';
  }
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n: number) => n.toString().padStart(2, '0');
  if (hrs > 0) {
    return `${hrs}:${pad(mins)}:${pad(secs)}`;
  }
  return `${mins}:${pad(secs)}`;
}

export function formatBytes(bytes?: number | null): string {
  if (bytes === undefined || bytes === null || !Number.isFinite(bytes) || bytes < 0) {
    return 'Unknown size';
  }
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, idx);
  return `${value >= 10 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

export function formatSpeed(bytesPerSecond?: number | null): string {
  if (!bytesPerSecond || !Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) {
    return '--';
  }
  return `${formatBytes(bytesPerSecond)}/s`;
}

export function formatRelativeDate(
  timestamp: number,
  locale: 'en' | 'vi' = 'en'
): string {
  const diffMs = Date.now() - timestamp;
  const mins = Math.floor(diffMs / 60000);
  const vi = locale === 'vi';
  if (mins < 1) return vi ? 'Vừa xong' : 'Just now';
  if (mins < 60) return vi ? `${mins} phút trước` : `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return vi ? `${hrs} giờ trước` : `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return vi ? `${days} ngày trước` : `${days}d ago`;
  return new Date(timestamp).toLocaleDateString(vi ? 'vi-VN' : undefined);
}

const DANGEROUS_EXTENSIONS = new Set([
  'exe', 'bat', 'cmd', 'msi', 'sh', 'ps1', 'vbs', 'js', 'jar', 'app', 'dmg', 'scr', 'com',
]);

export function sanitizeFilename(rawName: string, fallback = 'media-file'): string {
  const stripped = rawName
    .replace(/[\x00-\x1f\x7f]/g, '')
    .replace(/(^|[\\/])(\.\.(?:[\\/]|$))+/g, '$1')
    .replace(/[/\\:*?"<>|]+/g, '_')
    .replace(/\.\.+/g, '.')
    .trim();

  const base = stripped.replace(/^[._]+|[._]+$/g, '') || fallback;
  const parts = base.split('.');
  if (parts.length > 1) {
    const ext = parts[parts.length - 1].toLowerCase();
    if (DANGEROUS_EXTENSIONS.has(ext)) {
      parts[parts.length - 1] = `${ext}.txt`;
    }
  }
  return parts.join('.').slice(0, 120);
}

export function hashStringId(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h1 ^= bytes[i];
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= bytes[bytes.length - 1 - i];
    h2 = Math.imul(h2, 0x01000193) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}


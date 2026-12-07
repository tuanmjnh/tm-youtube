import { describe, expect, it } from 'vitest';
import {
  formatBytes,
  formatDuration,
  formatSpeed,
  sanitizeFilename,
} from '@/lib/formatters';

describe('Formatters & Filename Sanitizer', () => {
  it('formats durations across seconds, minutes, hours, and invalid inputs', () => {
    expect(formatDuration(undefined)).toBe('--:--');
    expect(formatDuration(-5)).toBe('--:--');
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(65)).toBe('1:05');
    expect(formatDuration(3661)).toBe('1:01:01');
  });

  it('formats byte sizes and speeds accurately', () => {
    expect(formatBytes(null)).toBe('Unknown size');
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(15 * 1024 * 1024)).toBe('15 MB');
    expect(formatSpeed(0)).toBe('--');
    expect(formatSpeed(2048)).toBe('2.0 KB/s');
  });

  it('neutralizes path traversal, control chars, and dangerous executable extensions', () => {
    expect(sanitizeFilename('../../etc/passwd')).toBe('etc_passwd');
    expect(sanitizeFilename('track\x00:name?.mp3')).toBe('track_name_.mp3');
    expect(sanitizeFilename('installer.exe')).toBe('installer.exe.txt');
    expect(sanitizeFilename('script.ps1')).toBe('script.ps1.txt');
    expect(sanitizeFilename('...', 'fallback-name')).toBe('fallback-name');
  });
});

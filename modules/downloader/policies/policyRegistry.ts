import { isYouTubeHost } from '@/modules/youtube/policies/youtubePolicyGuard';
import type { PolicyEvaluation } from '../domain/types';

const PRIVATE_OR_LOCAL_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^10\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[0-1])\./,
  /^169\.254\./,
  /^0\.0\.0\.0$/,
  /^::1$/,
  /^fc00:/i,
  /^fe80:/i,
  /\.local$/i,
  /\.internal$/i,
];

export function isPrivateOrLoopbackHost(hostname: string): boolean {
  const clean = hostname.replace(/^\[|\]$/g, '').toLowerCase();
  return PRIVATE_OR_LOCAL_PATTERNS.some((re) => re.test(clean));
}

export function evaluateSourcePolicy(rawUrl: string): PolicyEvaluation {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return {
      allowed: false,
      status: 'blocked',
      code: 'INVALID_URL',
      message: 'Enter a media URL to inspect.',
      warnings: [],
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      allowed: false,
      status: 'blocked',
      code: 'INVALID_URL',
      message: 'Please enter a valid http(s) URL.',
      warnings: [],
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      allowed: false,
      status: 'blocked',
      code: 'INVALID_URL',
      message: `Unsupported protocol "${parsed.protocol}". Only https:// and http:// URLs are supported.`,
      warnings: [],
    };
  }

  if (isYouTubeHost(parsed.hostname)) {
    return {
      allowed: false,
      status: 'blocked',
      code: 'YOUTUBE_OFFICIAL_PLAYER_ONLY',
      message:
        'YouTube URLs play exclusively inside the official YouTube Embedded Player and cannot be downloaded or extracted.',
      warnings: [],
      parsedUrl: parsed,
    };
  }

  if (isPrivateOrLoopbackHost(parsed.hostname)) {
    return {
      allowed: false,
      status: 'blocked',
      code: 'SOURCE_DOWNLOAD_NOT_PERMITTED',
      message: 'Private network and loopback addresses are blocked for security.',
      warnings: [],
      parsedUrl: parsed,
    };
  }

  const warnings: string[] = [];
  if (parsed.protocol === 'http:') {
    warnings.push(
      'This URL uses unencrypted HTTP. Prefer HTTPS when available for privacy and PWA reliability.'
    );
  }

  return {
    allowed: true,
    status: 'allowed',
    code: 'ALLOWED',
    message: 'URL passed initial policy validation.',
    warnings,
    parsedUrl: parsed,
  };
}

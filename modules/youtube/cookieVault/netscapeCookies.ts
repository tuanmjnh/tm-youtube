/**
 * Netscape cookies.txt parser used by the Local Cookie Vault.
 *
 * Only YouTube/Google authentication cookies are kept; every other row from a
 * browser export is dropped before anything is encrypted or stored. Errors and
 * warnings never contain cookie names or values.
 */

export const MAX_COOKIE_FILE_BYTES = 1024 * 1024;

const SUPPORTED_DOMAIN_SUFFIXES = ['youtube.com', 'google.com'] as const;

export type CookieFileErrorCode = 'COOKIE_FILE_INVALID' | 'COOKIE_FILE_NO_SUPPORTED_DOMAINS';

export class CookieFileError extends Error {
  readonly code: CookieFileErrorCode;

  constructor(code: CookieFileErrorCode, message: string) {
    super(`${code}: ${message}`);
    this.name = 'CookieFileError';
    this.code = code;
  }
}

export interface CookieFileSummary {
  /** Filtered Netscape jar, safe to hand to yt-dlp. */
  jarText: string;
  rowCount: number;
  relevantDomainCount: number;
  expiredRowCount: number;
  warnings: string[];
}

interface ParsedRow {
  domain: string;
  includeSubdomains: string;
  path: string;
  secure: string;
  expiry: string;
  name: string;
  value: string;
  httpOnly: boolean;
}

function invalid(message: string): CookieFileError {
  return new CookieFileError('COOKIE_FILE_INVALID', message);
}

/** Exact host or a true subdomain, so `youtube.com.attacker.example` is rejected. */
function isSupportedDomain(rawDomain: string): boolean {
  const host = rawDomain.replace(/^\./, '').toLowerCase();
  return SUPPORTED_DOMAIN_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`)
  );
}

function serializeRow(row: ParsedRow): string {
  const prefix = row.httpOnly ? '#HttpOnly_' : '';
  return (
    prefix +
    [
      row.domain,
      row.includeSubdomains,
      row.path,
      row.secure,
      row.expiry,
      row.name,
      row.value,
    ].join('\t')
  );
}

export function parseNetscapeCookieFile(input: string, now = Date.now()): CookieFileSummary {
  if (typeof input !== 'string') throw invalid('The selected file could not be read as text.');

  const text = input.replace(/^\uFEFF/, '');
  if (new TextEncoder().encode(text).byteLength > MAX_COOKIE_FILE_BYTES) {
    throw invalid('The cookie file is larger than 1 MiB.');
  }
  if (text.includes('\u0000')) throw invalid('The cookie file contains binary data.');

  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const firstMeaningful = lines.find((line) => line.trim().length > 0);
  if (
    !firstMeaningful ||
    !/^#\s*(Netscape )?HTTP Cookie File/i.test(firstMeaningful.trim())
  ) {
    throw invalid('Missing the Netscape HTTP Cookie File header.');
  }

  const kept: ParsedRow[] = [];
  const domains = new Set<string>();
  let malformedCount = 0;
  let expiredCount = 0;

  for (const line of lines) {
    if (!line.trim()) continue;

    const httpOnly = line.startsWith('#HttpOnly_');
    if (!httpOnly && line.startsWith('#')) continue;

    const parts = (httpOnly ? line.slice('#HttpOnly_'.length) : line).split('\t');
    if (parts.length !== 7) {
      malformedCount += 1;
      continue;
    }

    const [domain, includeSubdomains, path, secure, expiry, name, value] = parts;
    const normalizedDomain = domain.trim().toLowerCase();
    const expiryText = expiry.trim();
    const expirySeconds = Number(expiryText);

    if (
      !normalizedDomain ||
      !/^-?\d+$/.test(expiryText) ||
      !Number.isFinite(expirySeconds) ||
      !/^(TRUE|FALSE)$/i.test(secure.trim()) ||
      !path.trim().startsWith('/') ||
      !name.trim()
    ) {
      malformedCount += 1;
      continue;
    }

    if (!isSupportedDomain(normalizedDomain)) continue;

    if (expirySeconds > 0 && expirySeconds * 1000 < now) expiredCount += 1;

    domains.add(normalizedDomain);
    kept.push({
      domain: normalizedDomain,
      includeSubdomains: includeSubdomains.trim(),
      path: path.trim(),
      secure: secure.trim(),
      expiry: expiryText,
      name: name.trim(),
      value,
      httpOnly,
    });
  }

  if (kept.length === 0) {
    throw new CookieFileError(
      'COOKIE_FILE_NO_SUPPORTED_DOMAINS',
      'No YouTube or Google cookies were found in this file.'
    );
  }

  const warnings: string[] = [];
  if (malformedCount > 0) {
    warnings.push(`${malformedCount} malformed row(s) were ignored.`);
  }
  if (expiredCount > 0) {
    warnings.push(
      `${expiredCount} cookie(s) are marked expired. Expiry metadata does not prove the session is still valid.`
    );
  }

  return {
    jarText: `# Netscape HTTP Cookie File\n${kept.map(serializeRow).join('\n')}\n`,
    rowCount: kept.length,
    relevantDomainCount: domains.size,
    expiredRowCount: expiredCount,
    warnings,
  };
}

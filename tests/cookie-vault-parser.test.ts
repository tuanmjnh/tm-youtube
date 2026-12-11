import { describe, expect, it } from 'vitest';
import {
  CookieFileError,
  MAX_COOKIE_FILE_BYTES,
  parseNetscapeCookieFile,
} from '@/modules/youtube/cookieVault/netscapeCookies';

const HEADER = '# Netscape HTTP Cookie File';

function row(domain: string, name: string, value: string, expiry = '1893456000') {
  return `${domain}\tTRUE\t/\tTRUE\t${expiry}\t${name}\t${value}`;
}

describe('parseNetscapeCookieFile', () => {
  it('keeps YouTube/Google rows and drops unrelated or lookalike domains', () => {
    const summary = parseNetscapeCookieFile(
      [
        HEADER,
        row('.youtube.com', 'SID', 'secret-a'),
        row('.google.com', 'SAPISID', 'secret-b'),
        row('youtube.com.attacker.example', 'SID', 'secret-c'),
        row('notgoogle.com', 'SAPISID', 'secret-d'),
        row('.example.com', 'TRACKER', 'secret-e'),
      ].join('\n')
    );

    expect(summary.rowCount).toBe(2);
    expect(summary.relevantDomainCount).toBe(2);
    expect(summary.jarText).toContain('.youtube.com');
    expect(summary.jarText).toContain('.google.com');
    expect(summary.jarText).not.toContain('attacker');
    expect(summary.jarText).not.toContain('secret-e');
  });

  it('accepts CRLF line endings and the # HTTP Cookie File header', () => {
    const summary = parseNetscapeCookieFile(
      `# HTTP Cookie File\r\n${row('youtube.com', 'SID', 'v')}\r\n`
    );
    expect(summary.rowCount).toBe(1);
    expect(summary.jarText).not.toContain('\r');
  });

  it('treats #HttpOnly_ rows as data', () => {
    const summary = parseNetscapeCookieFile(
      [HEADER, `#HttpOnly_.youtube.com\tTRUE\t/\tTRUE\t1893456000\tSID\tv`].join('\n')
    );
    expect(summary.rowCount).toBe(1);
    expect(summary.jarText).toContain('#HttpOnly_.youtube.com');
  });

  it('rejects a comment-only file', () => {
    try {
      parseNetscapeCookieFile(`${HEADER}\n# nothing here\n`);
      throw new Error('expected a CookieFileError');
    } catch (err) {
      expect(err).toBeInstanceOf(CookieFileError);
      expect((err as CookieFileError).code).toBe('COOKIE_FILE_NO_SUPPORTED_DOMAINS');
    }
  });

  it('ignores a malformed row but keeps a valid one', () => {
    const summary = parseNetscapeCookieFile(
      [HEADER, 'youtube.com\tTRUE\t/\tTOO_FEW', row('.youtube.com', 'SID', 'v')].join('\n')
    );
    expect(summary.rowCount).toBe(1);
    expect(summary.warnings.join(' ')).toContain('1 malformed');
  });

  it('treats an invalid expiry as a malformed row', () => {
    expect(() =>
      parseNetscapeCookieFile([HEADER, row('.youtube.com', 'SID', 'v', 'not-a-date')].join('\n'))
    ).toThrow(/No YouTube or Google cookies/);
  });

  it('counts expired metadata without rewriting the expiry value', () => {
    const summary = parseNetscapeCookieFile(
      [HEADER, row('.youtube.com', 'SID', 'v', '1000')].join('\n'),
      Date.UTC(2026, 0, 1)
    );
    expect(summary.expiredRowCount).toBe(1);
    expect(summary.warnings.join(' ')).toContain('marked expired');
    expect(summary.jarText).toContain('\t1000\t');
  });

  it('rejects oversized files', () => {
    const oversized = `${HEADER}\n#${'x'.repeat(MAX_COOKIE_FILE_BYTES)}\n`;
    expect(() => parseNetscapeCookieFile(oversized)).toThrow(/larger than 1 MiB/);
  });

  it('rejects a file without the Netscape header', () => {
    expect(() => parseNetscapeCookieFile(row('.youtube.com', 'SID', 'v'))).toThrow(
      /Netscape HTTP Cookie File header/
    );
  });

  it('never puts cookie values in error messages', () => {
    const secret = 'TOP-SECRET-COOKIE-VALUE';
    try {
      parseNetscapeCookieFile(`# wrong header\n${row('.youtube.com', 'SID', secret)}`);
      throw new Error('expected a CookieFileError');
    } catch (err) {
      expect(String((err as Error).message)).not.toContain(secret);
    }
  });
});

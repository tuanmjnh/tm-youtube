/**
 * Gate for /api/ytdlp-proxy. Extracted from the route so the rules are testable without
 * spinning up Next.
 *
 * The route streams arbitrary upstream bodies, so it must not be drivable by scripts on
 * other sites. Browsers always attach Sec-Fetch-Site; a script that omits it is not a
 * victim of CSRF, so a missing header is treated as untrusted here.
 */
export interface ProxyRequestFacts {
  fetchSite: string | null;
  providedKey: string | null;
  /** Set from env when the operator wants a shared secret on this origin. */
  requiredKey?: string | null;
}

export function proxyRequestDenial(facts: ProxyRequestFacts): { status: number; message: string } | null {
  const { fetchSite, providedKey, requiredKey } = facts;

  if (fetchSite === null || !['same-origin', 'same-site', 'none'].includes(fetchSite)) {
    return { status: 403, message: 'Requests must come from this app.' };
  }

  // An empty string is "not configured", not "reject everything".
  if (requiredKey && providedKey !== requiredKey) {
    return { status: 401, message: 'Invalid proxy key.' };
  }

  return null;
}

/** Shared CORS / CSRF origin matching (exact origins or "https://*.example.lk" patterns). */
export function allowedOrigins(env: NodeJS.ProcessEnv = process.env): string[] {
  const list = env.CORS_ORIGINS
    ? env.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean)
    : ['http://localhost:3000', 'http://localhost:5173', 'http://localhost:8080'];
  // A bare wildcard would let any site use credentialed requests.
  return list.filter((o) => o !== '*');
}

// Escapes every regex metacharacter, including "*" (wildcards are re-introduced below).
const escapeRegex = (str: string) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function isOriginAllowed(origin: string, list: string[] = allowedOrigins()): boolean {
  if (list.includes(origin)) return true;
  for (const pattern of list) {
    if (pattern.includes('*')) {
      // A wildcard matches host-name characters only (never "/" or ":"), so
      // "https://*.workers.dev" cannot be satisfied by "https://evil.com/.workers.dev".
      const escaped = escapeRegex(pattern).replace(/\\\*/g, '[A-Za-z0-9.-]+');
      if (new RegExp('^' + escaped + '$').test(origin)) return true;
    }
  }
  return false;
}

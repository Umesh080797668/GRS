// Cloudflare Worker: serves the static dashboard and proxies /v1/* to the GRS API.
//
// Why: the refresh token is an HttpOnly, SameSite=Strict cookie. When the dashboard
// (*.workers.dev) and the API (*.vercel.app) are different sites the browser never
// stores/sends that cookie, so the in-memory access token is lost on every page reload
// and the user is signed out. Proxying /v1/* makes the API same-origin with the
// dashboard, so the cookie is first-party and a reload silently resumes the session.
//
// Build the dashboard with NEXT_PUBLIC_API_BASE_URL= (empty) and set API_ORIGIN below
// (wrangler.jsonc "vars") to the real API host. To pass real user IPs to the API, set the same
// PROXY_SHARED_SECRET here (`wrangler secret put PROXY_SHARED_SECRET`) and on the API.

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname.startsWith('/v1/')) {
      const apiOrigin = (env.API_ORIGIN || '').replace(/\/+$/, '');
      if (!apiOrigin) {
        return new Response('API_ORIGIN is not configured', { status: 500 });
      }

      const target = new URL(url.pathname + url.search, apiOrigin);
      const headers = new Headers(request.headers);
      const clientIp = request.headers.get('cf-connecting-ip');
      if (clientIp) headers.set('x-forwarded-for', clientIp);
      // Vercel overwrites x-forwarded-for, so the IP also travels in headers the API
      // trusts only with the shared secret. Never forward a caller's own copies.
      headers.delete('x-grs-client-ip');
      headers.delete('x-grs-proxy-secret');
      if (clientIp && env.PROXY_SHARED_SECRET) {
        headers.set('x-grs-client-ip', clientIp);
        headers.set('x-grs-proxy-secret', env.PROXY_SHARED_SECRET);
      }
      headers.set('x-forwarded-host', url.host);
      headers.set('x-forwarded-proto', url.protocol.replace(':', ''));

      const upstream = new Request(target.toString(), {
        method: request.method,
        headers,
        body: ['GET', 'HEAD'].includes(request.method) ? undefined : request.body,
        redirect: 'manual',
      });

      // Set-Cookie is passed through untouched. The cookie has no Domain attribute, so the
      // browser stores it for the dashboard host; Path=/v1/auth matches the proxied path.
      return fetch(upstream);
    }

    return env.ASSETS.fetch(request);
  },
};

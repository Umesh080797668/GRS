// Cloudflare Worker: serves the static dashboard and proxies /v1/* to the GRS API.
//
// Why: the refresh token is an HttpOnly, SameSite=Strict cookie. When the dashboard
// (*.workers.dev) and the API (*.vercel.app) are different sites the browser never
// stores/sends that cookie, so the in-memory access token is lost on every page reload
// and the user is signed out. Proxying /v1/* makes the API same-origin with the
// dashboard, so the cookie is first-party and a reload silently resumes the session.
//
// Build the dashboard with NEXT_PUBLIC_API_BASE_URL= (empty) and set API_ORIGIN below
// (wrangler.jsonc "vars") to the real API host.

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

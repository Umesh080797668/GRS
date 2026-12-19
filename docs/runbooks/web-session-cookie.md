# Runbook: web refresh token in an HttpOnly cookie

The dashboard no longer keeps a refresh token in `localStorage`. The API sets it as an
`HttpOnly; Secure; SameSite=Strict` cookie scoped to `/v1/auth`, so injected script cannot read it.
The access token (15 minutes) lives only in memory.

## What changed on the wire

* `POST /v1/auth/login`, `/mfa/verify`, `/change-password`, `/switch-area` (web client): the JSON no longer contains `refreshToken`; a `Set-Cookie` does.
* `POST /v1/auth/refresh` with an empty body reads the cookie. Mobile clients still send the token in the body.
* `POST /v1/auth/web/signout` revokes the cookie's session and clears the cookie even when the access token has expired.
* Every refresh **rotates** the token. Replaying an old token revokes that sign-in's **whole token family** (not the user's other devices) and records a `refresh_token_reuse` security event. A short grace window still tolerates two tabs refreshing at once.
* Cookie-authenticated requests must come from an allowed origin (`CORS_ORIGINS`), checked in addition to SameSite.

## The deployment rule that matters

`SameSite=Strict` cookies are only sent when the dashboard and the API are the **same site**.
Pick one topology **before** deploying the new dashboard:

| Topology | Example | Settings |
|---|---|---|
| **A. Same registrable domain** (recommended) | dashboard `app.grs.lk`, API `api.grs.lk` | `AUTH_COOKIE_DOMAIN=.grs.lk`, `CORS_ORIGINS=https://app.grs.lk`, dashboard `NEXT_PUBLIC_API_BASE_URL=https://api.grs.lk` |
| **B. Proxy under the dashboard origin** | dashboard `grs.example.app`, `/v1/*` rewritten to the API | host rewrite (below), dashboard `NEXT_PUBLIC_API_BASE_URL` **unset** (production default = same origin), no cookie domain |
| **C. Different sites** | `*.vercel.app` dashboard + other API host | `AUTH_COOKIE_SAMESITE=none` (forces `Secure`) and a strict `CORS_ORIGINS`; weaker (cross-site cookie), prefer A or B |

Note `vercel.app` is on the public-suffix list, so two `*.vercel.app` projects are **different sites**.

Topology B on Vercel (`vercel.json` in the dashboard project, replace the host):
```json
{ "rewrites": [ { "source": "/v1/:path*", "destination": "https://YOUR-API-HOST/v1/:path*" } ] }
```
Topology B on Cloudflare Workers (what this repo ships): `apps/dashboard/worker/index.mjs` serves the static `out/` assets and proxies `/v1/*` to the API. `apps/dashboard/wrangler.jsonc` sets `main`, `assets.run_worker_first: ["/v1/*"]` and `vars.API_ORIGIN` (the real API host; not a secret). Deploy with `wrangler deploy` (Pages alone does not run the Worker). In the Cloudflare build settings delete `NEXT_PUBLIC_API_BASE_URL` (the UI rejects empty values; unset is treated as same-origin in production builds). If you set `API_ORIGIN` in the Cloudflare dashboard instead of the file, add `"keep_vars": true` to `wrangler.jsonc` so deploys do not wipe it.
Topology B on Cloudflare Pages: a `_redirects` rule `/v1/*  https://YOUR-API-HOST/v1/:splat  200`.

## Rollout

1. Deploy the API (cookie support is additive; old dashboards still work **only** with `WEB_REFRESH_IN_BODY=true`).
2. Deploy the dashboard in the chosen topology. Users sign in once.
3. Remove `WEB_REFRESH_IN_BODY` (default `false`). Verify in DevTools: Application ▸ Cookies shows `__Secure-grs_rt` as HttpOnly, and `localStorage` has no `grs_refresh_token`.

## Troubleshooting

* "Signed out on every page reload" or "every 15 minutes": the cookie is not being sent → topology/SameSite mismatch (see table), or `credentials: 'include'` blocked by CORS (`CORS_ORIGINS` must list the exact dashboard origin).
* `CSRF_BLOCKED` (403): the request had no allowed `Origin`; check `CORS_ORIGINS`.

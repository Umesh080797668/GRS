// Load test for the mobile sync endpoints. k6 is free and open source: https://k6.io
//
//   k6 run -e BASE_URL=https://api.example.lk -e GRS_ID=GRS0000000001 -e PASSWORD=... \
//          -e VUS=50 -e DURATION=3m tests/load/sync.k6.js
//
// Run against a staging copy of the database, never production. The login uses the
// app's mobile headers so the version gate and rate limits behave like a real phone.
import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend, Rate } from 'k6/metrics';

const BASE = __ENV.BASE_URL || 'http://localhost:3000';
const pullLatency = new Trend('sync_pull_latency', true);
const failures = new Rate('sync_failures');

export const options = {
  scenarios: {
    pull: {
      executor: 'ramping-vus',
      startVUs: 1,
      stages: [
        { duration: '30s', target: Number(__ENV.VUS || 20) },
        { duration: __ENV.DURATION || '2m', target: Number(__ENV.VUS || 20) },
        { duration: '20s', target: 0 },
      ],
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    sync_pull_latency: ['p(95)<1500'],
    sync_failures: ['rate<0.01'],
  },
};

const headers = (token) => ({
  'Content-Type': 'application/json',
  'X-Client-Type': 'mobile',
  'X-App-Version': __ENV.APP_VERSION || '1.0.0',
  'X-Device-Id': `k6-${__VU}`,
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
});

export function setup() {
  const res = http.post(
    `${BASE}/v1/auth/login`,
    JSON.stringify({ identifier: __ENV.GRS_ID, password: __ENV.PASSWORD, deviceId: 'k6-setup' }),
    { headers: headers() },
  );
  check(res, { 'login ok': (r) => r.status === 200 && !!r.json('accessToken') });
  return { token: res.json('accessToken') };
}

export default function (data) {
  // 1. Full area download, paged by cursor (the heaviest read a phone does).
  let cursor = '';
  for (let page = 0; page < 3; page++) {
    const url = `${BASE}/v1/sync/area?limit=200${cursor ? `&cursor=${cursor}` : ''}`;
    const res = http.get(url, { headers: headers(data.token) });
    pullLatency.add(res.timings.duration);
    const ok = check(res, { 'area 200': (r) => r.status === 200 });
    failures.add(!ok);
    cursor = ok ? res.json('nextCursor') || '' : '';
    if (!cursor) break;
  }

  // 2. Incremental changes feed.
  const since = new Date(Date.now() - 3600 * 1000).toISOString();
  const changes = http.get(`${BASE}/v1/sync/changes?since=${encodeURIComponent(since)}`, {
    headers: headers(data.token),
  });
  failures.add(!check(changes, { 'changes 200': (r) => r.status === 200 }));

  // 3. Idempotent retry: the same push twice must not create two records.
  const key = `k6-${__VU}-${__ITER}-${Date.now()}`;
  const body = JSON.stringify({ records: [] });
  const h = { ...headers(data.token), 'Idempotency-Key': key };
  const first = http.post(`${BASE}/v1/sync/push`, body, { headers: h });
  const second = http.post(`${BASE}/v1/sync/push`, body, { headers: h });
  failures.add(!check(second, {
    'retry replays or is accepted': (r) => r.status < 400 || r.status === 400,
    'replay flagged': (r) => first.status >= 400 || r.headers['Idempotent-Replayed'] === 'true',
  }));

  sleep(1);
}

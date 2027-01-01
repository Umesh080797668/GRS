import { httpDuration, httpRequests, syncOutcomes } from './metrics';

/** Records on `finish`, so requests that guards refuse (401, 403, 429) are counted too. */
export function metricsMiddleware(req: any, res: any, next: () => void): void {
  const end = httpDuration.startTimer();
  res.on('finish', () => {
    // Route template (not the raw URL) keeps label cardinality bounded and free of ids.
    const route = String(req.route?.path ?? 'unmatched');
    const method = String(req.method);
    const status: number = res.statusCode;
    httpRequests.inc({ method, route, status: `${Math.floor(status / 100)}xx` });
    end({ method, route });
    if (route.startsWith('/v1/sync') || String(req.baseUrl || '').includes('/sync')) {
      syncOutcomes.inc({
        route,
        outcome: status >= 500 ? 'server_error' : status >= 400 ? 'client_error' : 'ok',
      });
    }
  });
  next();
}

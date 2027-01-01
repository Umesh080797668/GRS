import { timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import type { NextFunction, Request, Response } from 'express';

/** Restores the dashboard user's IP when the request came through our own Worker. */
export function proxyClientIpMiddleware(req: Request, _res: Response, next: NextFunction): void {
  const secret = process.env.PROXY_SHARED_SECRET;
  const sent = req.headers['x-grs-proxy-secret'];
  const ip = req.headers['x-grs-client-ip'];
  delete req.headers['x-grs-proxy-secret'];
  delete req.headers['x-grs-client-ip'];
  if (secret && typeof sent === 'string' && typeof ip === 'string' && isIP(ip)) {
    const a = Buffer.from(sent);
    const b = Buffer.from(secret);
    // With "trust proxy" 1, req.ip is the last x-forwarded-for entry.
    if (a.length === b.length && timingSafeEqual(a, b)) req.headers['x-forwarded-for'] = ip;
  }
  next();
}

import { AsyncLocalStorage } from 'async_hooks';
import * as crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';

interface RequestContext {
  requestId: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

export function getRequestId(): string | undefined {
  return storage.getStore()?.requestId;
}

const SAFE_ID = /^[A-Za-z0-9_\-.:]{8,64}$/;

/**
 * Gives every request an id (a valid incoming X-Request-Id is kept so a call can be
 * followed across the app, a proxy and the API). The id is returned in the response
 * header, stamped on every log line and attached to error reports.
 */
export function requestContextMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.headers['x-request-id'];
  const candidate = Array.isArray(incoming) ? incoming[0] : incoming;
  const requestId = candidate && SAFE_ID.test(candidate) ? candidate : crypto.randomUUID();
  (req as any).requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  storage.run({ requestId }, next);
}

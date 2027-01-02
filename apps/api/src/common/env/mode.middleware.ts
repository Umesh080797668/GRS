import type { NextFunction, Request, Response } from 'express';
import * as jwt from 'jsonwebtoken';
import { readCookie, refreshCookieName } from '../../auth/refresh-cookie';
import {
  DataMode,
  MODE_HEADER,
  runInMode,
  TRAINING_ISSUER,
  TRAINING_TOKEN_PREFIX,
} from './app-env';

const issuedBy = (token: unknown): DataMode | undefined => {
  if (typeof token !== 'string' || !token) return undefined;
  const claims = jwt.decode(token);
  if (!claims || typeof claims !== 'object') return undefined;
  return claims.iss === TRAINING_ISSUER ? 'training' : 'live';
};

/**
 * Which data the request is about. A credential decides when there is one; the header only matters for
 * sign-in. The choice is not trusted by itself: the token or password is then checked in that schema.
 */
export function requestMode(req: Request): DataMode {
  const body = (req.body ?? {}) as {
    refreshToken?: unknown;
    mfaToken?: unknown;
  };
  if (/\/auth\/(refresh|logout)$/.test(req.path)) {
    const refresh = body.refreshToken || readCookie(req, refreshCookieName());
    if (typeof refresh === 'string' && refresh) {
      return refresh.startsWith(TRAINING_TOKEN_PREFIX) ? 'training' : 'live';
    }
  }
  const bearer = req.headers.authorization?.replace(/^Bearer /i, '');
  return (
    issuedBy(bearer) ??
    issuedBy(body.mfaToken) ??
    (req.headers[MODE_HEADER] === 'training' ? 'training' : 'live')
  );
}

export function modeMiddleware(ready: () => Promise<void>) {
  return (
    req: Request & { grsMode?: DataMode },
    res: Response,
    next: NextFunction,
  ): void => {
    const mode = requestMode(req);
    req.grsMode = mode;
    if (mode === 'live') return runInMode(mode, next);
    // Never fall back to live data when training was asked for and is not available.
    ready().then(
      () => runInMode(mode, next),
      (err: Error) => {
        console.error(`Training mode unavailable: ${err.message}`);
        res.status(503).json({
          code: 'TRAINING_UNAVAILABLE',
          message_key: 'errors.training_unavailable',
          message: 'Training mode is not available',
        });
      },
    );
  };
}

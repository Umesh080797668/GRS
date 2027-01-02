import type { NextFunction, Request, Response } from 'express';
import * as jwt from 'jsonwebtoken';
import { readCookie, refreshCookieName } from '../../auth/refresh-cookie';
import {
  DEFAULT_ENVIRONMENT,
  environmentOfIssuer,
  environmentOfRefreshToken,
  MODE_HEADER,
  runInEnvironment,
} from './app-env';

/** Wraps the answer so "a live token" (environment undefined) differs from "no token". */
type Found = { environment: string | undefined } | undefined;

const fromToken = (token: unknown): Found => {
  if (typeof token !== 'string' || !token) return undefined;
  const claims = jwt.decode(token);
  if (!claims || typeof claims !== 'object') return undefined;
  return { environment: environmentOfIssuer(claims.iss) };
};

const fromHeader = (value: unknown): string | undefined => {
  if (value === 'training') return DEFAULT_ENVIRONMENT;
  if (typeof value !== 'string' || !value.startsWith('training:'))
    return undefined;
  // An empty or unknown name stays a training request, and is then refused. It never becomes live.
  return value.slice('training:'.length);
};

/**
 * Which database the request is about: a training environment's name, or undefined for live. A credential decides
 * when there is one; the header only matters for sign-in. The choice is not trusted by itself: the password or
 * token is then checked in that database.
 */
export function requestEnvironment(req: Request): string | undefined {
  const body = (req.body ?? {}) as {
    refreshToken?: unknown;
    mfaToken?: unknown;
  };
  if (/\/auth\/(refresh|logout)$/.test(req.path)) {
    const refresh = body.refreshToken || readCookie(req, refreshCookieName());
    if (typeof refresh === 'string' && refresh)
      return environmentOfRefreshToken(refresh);
  }
  const found =
    fromToken(req.headers.authorization?.replace(/^Bearer /i, '')) ??
    fromToken(body.mfaToken);
  return found ? found.environment : fromHeader(req.headers[MODE_HEADER]);
}

export function modeMiddleware(ready: (environment: string) => Promise<void>) {
  return (
    req: Request & { grsEnvironment?: string },
    res: Response,
    next: NextFunction,
  ): void => {
    const environment = requestEnvironment(req);
    req.grsEnvironment = environment;
    if (environment === undefined) return runInEnvironment(undefined, next);
    // Never fall back to live data when training was asked for and is not available.
    ready(environment).then(
      () => runInEnvironment(environment, next),
      (err: Error) => {
        console.error(`Training mode unavailable: ${err.message}`);
        res.status(503).json({
          code: 'TRAINING_UNAVAILABLE',
          message_key: 'errors.training_unavailable',
          message: 'This training environment is not available',
        });
      },
    );
  };
}

/** Shapes returned by the auth service. Extracted from auth.service.ts. */
import type { MfaChallenge } from './mfa/mfa.service';

/** Request context stored with each refresh token (device list, alerts). */
export interface ClientContext {
  ip?: string;
  userAgent?: string;
}

export type AuthSession = {
  mustChangePassword: false;
  accessToken: string;
  refreshToken: string;
  user: Record<string, any>;
  profile?: Record<string, any>;
  platformLocked?: boolean;
  lockReason?: string;
};

export type LoginResult =
  | {
    mustChangePassword: true;
    accessToken: string;
    user: Record<string, any>;
    profile?: Record<string, any>;
    platformLocked?: boolean;
    lockReason?: string;
  }
  | AuthSession
  | MfaChallenge;

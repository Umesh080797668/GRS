import type { Request, Response } from 'express';
import { ensureDeviceCookie } from './refresh-cookie';
import type { SessionsService } from './sessions.service';

const INSTALL_ID_RE = /^[A-Za-z0-9-]{16,64}$/;

/**
 * Call right after a fresh sign-in is issued (login, MFA, change-password, switch-area)
 * and BEFORE deliverSession strips the refresh token. Never fails the sign-in.
 * Web browsers are told apart by a cookie, the mobile app by its X-Install-Id header.
 */
export async function bindSessionToDevice(
  sessions: SessionsService | undefined,
  req: Request | undefined,
  res: Response | undefined,
  clientType: string | undefined,
  result: unknown,
): Promise<void> {
  try {
    const r = result as {
      refreshToken?: unknown;
      profile?: { id?: unknown };
      user?: { id?: unknown };
    } | null;
    const token = r?.refreshToken;
    const profileId = r?.profile?.id ?? r?.user?.id;
    if (!sessions || typeof token !== 'string' || typeof profileId !== 'string') return;
    let key: string | undefined;
    if (clientType === 'web') {
      key = ensureDeviceCookie(req, res);
    } else if (clientType === 'mobile') {
      const header = req?.headers?.['x-install-id'];
      if (typeof header === 'string' && INSTALL_ID_RE.test(header)) key = header.toLowerCase();
    }
    if (!key) return;
    await sessions.bindToDevice(profileId, token, clientType!, key);
  } catch {
    // A failed bind only leaves the old behaviour (one extra list entry).
  }
}

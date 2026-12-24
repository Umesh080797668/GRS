/** Session lifetime constants. Extracted from auth.service.ts. */

/** Web sessions keep the original 30-day sliding refresh window. */
export const WEB_REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/**
 * Mobile sessions end after 30 days without a refresh (sliding window). A phone
 * that is lost or no longer used cannot stay signed in indefinitely. Unsynced
 * records stay on the device and upload after the next sign-in.
 */
export const MOBILE_REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/**
 * Mobile only: a refresh token that was merely ROTATED (not logged out / revoked for
 * security) may be presented again for this long. Covers a lost refresh response, a slow
 * network that outlived the client timeout, or the foreground app and the background
 * sync worker racing on the same token. Without it those cases look like token theft
 * and every session of the user is revoked ("random logout").
 */
export const MOBILE_ROTATION_REUSE_WINDOW_MS = 24 * 60 * 60 * 1000;

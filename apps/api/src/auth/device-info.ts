/** Human-readable description of a signed-in device, derived from its User-Agent. */
export type DeviceKind = 'mobile' | 'tablet' | 'desktop' | 'unknown';

export interface DeviceInfo {
  /** Short label for lists, e.g. "Samsung SM-A546E" or "Chrome on Windows". */
  name: string;
  kind: DeviceKind;
  os: string | null;
  browser: string | null;
  appVersion: string | null;
}

/**
 * The GRS mobile app identifies itself as
 *   GRS-Mobile/<appVersion> (<OS version>; <device model>)
 * e.g. "GRS-Mobile/1.4.2 (Android 14; samsung SM-A546E)".
 */
const APP_UA = /^GRS-Mobile\/([\w.+-]+)\s*\(([^;)]*)(?:;\s*([^)]*))?\)/i;

function prettyModel(model?: string | null): string | null {
  const m = model?.trim();
  if (!m) return null;
  return m.charAt(0).toUpperCase() + m.slice(1);
}

function parseOs(ua: string): string | null {
  if (/Windows NT 10\.0/i.test(ua)) return 'Windows';
  if (/Windows NT/i.test(ua)) return 'Windows';
  const android = ua.match(/Android\s([\d.]+)/i);
  if (android) return `Android ${android[1]}`;
  if (/Android/i.test(ua)) return 'Android';
  if (/iPhone|iPad|iPod/i.test(ua)) {
    const v = ua.match(/OS\s(\d+)[_.](\d+)/i);
    return v ? `iOS ${v[1]}.${v[2]}` : 'iOS';
  }
  if (/Mac OS X|Macintosh/i.test(ua)) return 'macOS';
  if (/CrOS/i.test(ua)) return 'ChromeOS';
  if (/Linux|X11/i.test(ua)) return 'Linux';
  return null;
}

function parseBrowser(ua: string): string | null {
  if (/Edg(e|A|iOS)?\//i.test(ua)) return 'Edge';
  if (/OPR\/|Opera/i.test(ua)) return 'Opera';
  if (/SamsungBrowser\//i.test(ua)) return 'Samsung Internet';
  if (/Firefox\/|FxiOS\//i.test(ua)) return 'Firefox';
  if (/Chrome\/|CriOS\//i.test(ua)) return 'Chrome';
  if (/Safari\//i.test(ua) && /Version\//i.test(ua)) return 'Safari';
  return null;
}

export function parseDeviceInfo(userAgent?: string | null, clientType?: string | null): DeviceInfo {
  const ua = (userAgent ?? '').trim();

  const app = ua.match(APP_UA);
  if (app) {
    const os = app[2]?.trim() || null;
    const model = prettyModel(app[3]);
    return {
      name: model ?? (os ? `${os} device` : 'GRS mobile app'),
      kind: 'mobile',
      os,
      browser: null,
      appVersion: app[1],
    };
  }

  // Older app builds send the default Dart User-Agent and carry no device details.
  if (clientType === 'mobile' || /^Dart\//i.test(ua)) {
    return { name: 'GRS mobile app', kind: 'mobile', os: null, browser: null, appVersion: null };
  }

  if (!ua) {
    return { name: 'Unknown device', kind: 'unknown', os: null, browser: null, appVersion: null };
  }

  const os = parseOs(ua);
  const browser = parseBrowser(ua);
  const kind: DeviceKind = /iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))
    ? 'tablet'
    : /Mobi|iPhone|iPod|Android/i.test(ua)
      ? 'mobile'
      : 'desktop';

  const name = browser && os ? `${browser} on ${os}` : browser || os || 'Unknown device';
  return { name, kind, os, browser, appVersion: null };
}

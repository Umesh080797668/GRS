import { parseDeviceInfo } from './device-info';

describe('parseDeviceInfo', () => {
  it('reads the GRS mobile app User-Agent', () => {
    const d = parseDeviceInfo('GRS-Mobile/2.0.2 (Android 14; samsung SM-A546E)', 'mobile');
    expect(d).toMatchObject({ name: 'Samsung SM-A546E', kind: 'mobile', os: 'Android 14', appVersion: '2.0.2' });
  });

  it('labels older app builds generically', () => {
    expect(parseDeviceInfo('Dart/3.5 (dart:io)', 'mobile')).toMatchObject({ name: 'GRS mobile app', kind: 'mobile' });
  });

  it('describes a desktop browser', () => {
    const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
    expect(parseDeviceInfo(ua, 'web')).toMatchObject({ name: 'Chrome on Windows', kind: 'desktop' });
  });

  it('tells Edge and Safari on iPhone apart from Chrome', () => {
    expect(parseDeviceInfo('Mozilla/5.0 (Windows NT 10.0) Chrome/124.0 Safari/537.36 Edg/124.0', 'web').browser).toBe('Edge');
    const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1';
    expect(parseDeviceInfo(iphone, 'web')).toMatchObject({ name: 'Safari on iOS 17.4', kind: 'mobile' });
  });

  it('handles a missing User-Agent', () => {
    expect(parseDeviceInfo(undefined, 'web').name).toBe('Unknown device');
  });
});

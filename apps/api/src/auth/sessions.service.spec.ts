import { deviceFamilyId } from './sessions.service';

describe('deviceFamilyId', () => {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/;

  it('is a valid, stable uuid for the same user and device', () => {
    const a = deviceFamilyId('user-1', 'web', 'browser-a');
    expect(a).toMatch(uuid);
    expect(deviceFamilyId('user-1', 'web', 'browser-a')).toBe(a);
  });

  it('differs per device and per user', () => {
    const a = deviceFamilyId('user-1', 'web', 'browser-a');
    expect(deviceFamilyId('user-1', 'web', 'browser-b')).not.toBe(a);
    expect(deviceFamilyId('user-2', 'web', 'browser-a')).not.toBe(a);
  });
});

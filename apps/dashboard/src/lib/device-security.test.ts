import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  canConfirmWipe,
  canSubmitCommand,
  eventDetail,
  eventTitleKey,
  shortId,
  targetDeviceId,
  type AccountDevice,
} from './device-security.ts';
import { TRANSLATIONS } from './translations.ts';

const device = (over: Partial<AccountDevice>): AccountDevice => ({
  session_device_id: 'mobile-aaaaaaaa-1111',
  install_id: 'aaaaaaaa-1111',
  last_active_at: '2026-12-19T10:00:00Z',
  active: true,
  sessions: 1,
  ...over,
});

describe('device security helpers', () => {
  it('maps event types to translation keys that exist in every language', () => {
    for (const type of ['device_integrity_flagged', 'device_command_issued', 'device_command_acked', 'unknown']) {
      const key = eventTitleKey(type);
      for (const lang of ['en', 'si', 'ta'] as const) {
        assert.ok(TRANSLATIONS[lang][key]?.trim(), `${key} missing for ${lang}`);
      }
    }
  });

  it('summarises integrity and command events without throwing on odd metadata', () => {
    assert.strictEqual(
      eventDetail({ type: 'device_integrity_flagged', meta: { signals: ['su_binary', 'emulator'], deviceId: 'abcdef123456', appVersion: '2.0.3' } }),
      'su_binary, emulator · #abcdef12 · v2.0.3',
    );
    assert.strictEqual(eventDetail({ type: 'device_command_issued', meta: { command: 'wipe', deviceId: null } }), 'wipe');
    assert.strictEqual(eventDetail({ type: 'device_integrity_flagged', meta: { signals: 'nope' } }), '');
    assert.strictEqual(eventDetail({ type: 'x', meta: undefined as unknown as Record<string, unknown> }), '');
  });

  it('shortId keeps the first 8 characters', () => {
    assert.strictEqual(shortId('0123456789abcdef'), '01234567');
    assert.strictEqual(shortId('abc'), 'abc');
  });

  it('a wipe needs the exact user code (case and spacing tolerant); a lock needs nothing', () => {
    assert.strictEqual(canConfirmWipe(' grs0123456789 ', 'GRS0123456789'), true);
    assert.strictEqual(canConfirmWipe('GRS0123456780', 'GRS0123456789'), false);
    assert.strictEqual(canConfirmWipe('', ''), false);

    const base = { typedConfirmation: '', userCode: 'GRS0123456789', busy: false };
    assert.strictEqual(canSubmitCommand({ ...base, command: 'lock' }), true);
    assert.strictEqual(canSubmitCommand({ ...base, command: 'wipe' }), false);
    assert.strictEqual(canSubmitCommand({ ...base, command: 'wipe', typedConfirmation: 'GRS0123456789' }), true);
    assert.strictEqual(canSubmitCommand({ ...base, command: 'lock', busy: true }), false);
  });

  it('targets the installation id, or the whole account for "all" and legacy devices', () => {
    const devices = [device({}), device({ session_device_id: 'mobile-device', install_id: null })];
    assert.strictEqual(targetDeviceId(devices, 'all'), undefined);
    assert.strictEqual(targetDeviceId(devices, 'mobile-aaaaaaaa-1111'), 'aaaaaaaa-1111');
    assert.strictEqual(targetDeviceId(devices, 'mobile-device'), undefined);
    assert.strictEqual(targetDeviceId(devices, 'does-not-exist'), undefined);
  });
});

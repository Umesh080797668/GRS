import { scrubText } from './scrub-text';

// Keep these cases identical to apps/mobile/test/diagnostics_scrub_test.dart.
describe('scrubText', () => {
  it('removes e-mail addresses and user codes', () => {
    expect(scrubText('failed for nimal.perera@example.com now')).toBe(
      'failed for <email> now',
    );
    expect(scrubText('user GRS0123456789 failed')).toBe(
      'user <user-code> failed',
    );
  });

  it('removes NICs and phone numbers in common formats', () => {
    expect(scrubText('nic 901234567V ok')).toBe('nic <nic> ok');
    expect(scrubText('nic 199012345678 ok')).toBe('nic <number> ok');
    expect(scrubText('call +94 77 123 4567 now')).toBe('call <number> now');
    expect(scrubText('0771234567')).toBe('<number>');
    expect(scrubText('077-123-4567')).toBe('<number>');
  });

  it('removes tokens', () => {
    expect(scrubText('tok eyJhbGciOi.eyJzdWIiOiIx.sig_-x end')).toBe(
      'tok <jwt> end',
    );
    expect(scrubText('Authorization: Bearer abc.DEF-123')).toBe(
      'Authorization: Bearer <token>',
    );
  });

  it('keeps harmless numbers, stack frames and UUIDs', () => {
    expect(scrubText('line 123 col 45 http 500')).toBe(
      'line 123 col 45 http 500',
    );
    expect(scrubText('#0 main (package:mobile/main.dart:120:15)')).toBe(
      '#0 main (package:mobile/main.dart:120:15)',
    );
    expect(
      scrubText('house 11111111-1111-4111-8111-111111111111 nic 199012345678'),
    ).toBe('house 11111111-1111-4111-8111-111111111111 nic <number>');
  });

  it('is idempotent', () => {
    const once = scrubText('a@b.co 0771234567 GRS0123456789');
    expect(scrubText(once)).toBe(once);
  });
});

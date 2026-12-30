import { collectionTime } from './sync-push-sql';

describe('collectionTime', () => {
  const now = new Date('2026-06-10T12:00:00Z');
  const at = (iso: string) => new Date(iso);

  it('uses the earlier phone time for work collected offline', () => {
    expect(collectionTime(now, at('2026-06-01T08:00:00Z'), at('2026-06-03T08:00:00Z'))).toEqual(at('2026-06-01T08:00:00Z'));
  });

  it('falls back to server time for a wrong phone clock', () => {
    expect(collectionTime(now, at('2030-01-01T00:00:00Z'), at('2030-01-01T00:00:00Z'))).toEqual(now);
    expect(collectionTime(now, at('2001-01-01T00:00:00Z'), now)).toEqual(now);
  });
});

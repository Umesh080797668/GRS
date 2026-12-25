import { parseGpsFix } from './gps-fix';
import { Candidate, Fix, findReasons, selectBackChecks } from './selection';

const cand = (id: string, house = id, collector = 'a'): Candidate => ({
  clientId: id,
  householdId: house,
  collector,
});
const fix = (id: string, over: Partial<Fix> = {}): Fix => ({
  clientId: id,
  householdId: id,
  status: 'ok',
  latitude: 6.9,
  longitude: 79.8,
  accuracyM: 10,
  isMock: false,
  ...over,
});
const seeded = () => {
  let s = 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
};

describe('GPS back-check selection', () => {
  it('does not flag records that have no location row (web entry, old app)', () => {
    expect(findReasons([cand('1')], []).size).toBe(0);
  });

  it('flags missing, imprecise and mock fixes', () => {
    const r = findReasons(
      [cand('1'), cand('2'), cand('3')],
      [
        fix('1', { status: 'denied', latitude: null, longitude: null }),
        fix('2', { accuracyM: 500 }),
        fix('3', { isMock: true }),
      ],
    );
    expect(r.get('1')).toEqual(['no_location']);
    expect(r.get('2')).toEqual(['low_accuracy']);
    expect(r.get('3')).toEqual(['mock_location']);
  });

  it('flags a fix far from the rest of its household', () => {
    const r = findReasons(
      [cand('1', 'h')],
      [
        fix('1', { householdId: 'h' }),
        fix('2', { householdId: 'h', latitude: 6.95 }),
      ],
    );
    expect(r.get('1')).toEqual(['far_from_household']);
  });

  it('flags five households at one spot, but not four', () => {
    const ids = ['1', '2', '3', '4', '5'];
    expect(
      findReasons(
        ids.map((i) => cand(i)),
        ids.map((i) => fix(i)),
      ).size,
    ).toBe(5);
    const four = ids.slice(0, 4);
    expect(
      findReasons(
        four.map((i) => cand(i)),
        four.map((i) => fix(i)),
      ).size,
    ).toBe(0);
  });

  it('keeps a random share and spreads flagged picks across collectors', () => {
    const many = Array.from({ length: 40 }, (_, i) =>
      cand(`a${i}`, `a${i}`, 'a'),
    );
    const few = [cand('b1', 'b1', 'b'), cand('b2', 'b2', 'b')];
    const all = [...many, ...few];
    const denied = all.map((c) => fix(c.clientId, { status: 'denied' }));
    const picks = selectBackChecks(all, denied, 10, seeded());
    expect(picks).toHaveLength(10);
    expect(new Set(picks.map((p) => p.clientId)).size).toBe(10);
    expect(picks.filter((p) => p.reasons.includes('random'))).toHaveLength(3);
    expect(picks.filter((p) => p.clientId.startsWith('b')).length).toBe(2);
  });

  it('fills with random records when nothing is flagged', () => {
    const picks = selectBackChecks([cand('1'), cand('2')], [], 5);
    expect(picks.map((p) => p.reasons)).toEqual([['random'], ['random']]);
  });

  it('drops invalid GPS input without failing', () => {
    expect(parseGpsFix(undefined)).toBeNull();
    expect(
      parseGpsFix({ status: 'ok', latitude: 999, longitude: 1 }),
    ).toBeNull();
    expect(parseGpsFix({ status: 'denied', latitude: 6 })?.latitude).toBeNull();
    expect(
      parseGpsFix({ status: 'ok', latitude: 6, longitude: 80, accuracy_m: 5 })
        ?.accuracyM,
    ).toBe(5);
  });
});

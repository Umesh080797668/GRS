import { RiskRecord, rankByRisk } from './risk';

const rec = (id: string, over: Partial<RiskRecord> = {}): RiskRecord => ({
  clientId: id,
  householdId: id,
  collector: 'a',
  age: 30,
  phoneE164: null,
  deviceId: 'd',
  consentAt: null,
  highestEducation: 'EDU_OL_PASSED',
  highestVocational: null,
  interestedVocationalStream: null,
  interestedJob: null,
  futureHopes: [],
  flags: [],
  ...over,
});
const ids = ['1', '2', '3', '4', '5'];
const run = (records: RiskRecord[]) => rankByRisk(records, [], new Map());

describe('record risk ranking', () => {
  it('leaves ordinary records off the list', () => {
    expect(run([rec('1'), rec('2')])).toEqual([]);
  });

  it('ranks by score and lists the strongest reason first', () => {
    const out = rankByRisk(
      [
        rec('1', { highestEducation: null }),
        rec('2', { highestEducation: null }),
      ],
      [],
      new Map([['2', 'probable']]),
    );
    expect(out.map((r) => [r.clientId, r.score])).toEqual([
      ['2', 50],
      ['1', 10],
    ]);
    expect(out[0].reasons).toEqual(['duplicate_probable', 'missing_answers']);
  });

  it('flags two households saved within a minute, only for phone entries', () => {
    const at = (s: number) => new Date(1_800_000_000_000 + s * 1000);
    const pair = [
      rec('1', { consentAt: at(0) }),
      rec('2', { consentAt: at(30) }),
    ];
    expect(run(pair).map((r) => r.reasons)).toEqual([
      ['rapid_entry'],
      ['rapid_entry'],
    ]);
    expect(run(pair.map((r) => ({ ...r, deviceId: null })))).toEqual([]);
    expect(run([pair[0], rec('2', { consentAt: at(90) })])).toEqual([]);
    expect(run([pair[0], { ...pair[1], householdId: '1' }])).toEqual([]);
  });

  it('flags identical answers across five households, not four', () => {
    const same = ids.map((i) => rec(i, { interestedJob: 'JOB_X' }));
    expect(run(same)).toHaveLength(5);
    expect(run(same.slice(0, 4))).toEqual([]);
  });

  it('flags a phone number used in three households', () => {
    const out = run(
      ['1', '2', '3'].map((i) => rec(i, { phoneE164: '+94771234567' })),
    );
    expect(out.map((r) => r.reasons)).toEqual(Array(3).fill(['shared_phone']));
  });

  it('flags a degree at an unlikely age', () => {
    expect(
      run([rec('1', { age: 17, highestEducation: 'EDU_BACHELORS' })])[0]
        .reasons,
    ).toEqual(['age_education']);
  });
});

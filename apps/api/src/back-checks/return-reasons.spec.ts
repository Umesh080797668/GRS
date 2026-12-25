import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { CompleteBackCheckDto } from './back-check.dto';
import { summariseReturns } from './return-reasons';

const since = new Date('2026-10-01');
const row = (returnReason: string | null, date = '2026-11-01') => ({
  returnReason,
  checkedAt: new Date(date),
});

describe('return reasons', () => {
  it('ranks this period and compares it with the one before', () => {
    const out = summariseReturns(
      [
        row('wrong_age'),
        row('wrong_phone'),
        row('wrong_phone'),
        row('wrong_phone'),
        row('wrong_age', '2026-09-01'),
        row(null),
      ],
      since,
    );
    expect(out.total).toBe(4);
    expect(out.unrecorded).toBe(1);
    expect(out.reasons.map((r) => r.reason)).toEqual([
      'wrong_phone',
      'wrong_age',
    ]);
    expect(out.reasons[1]).toMatchObject({
      count: 1,
      previous: 1,
      share: 0.25,
    });
  });

  it('requires a listed reason only when a record needs correction', () => {
    const errors = (body: object) =>
      validateSync(plainToInstance(CompleteBackCheckDto, body));
    expect(errors({ outcome: 'needs_correction' })).toHaveLength(1);
    expect(
      errors({ outcome: 'needs_correction', returnReason: 'nonsense' }),
    ).toHaveLength(1);
    expect(
      errors({ outcome: 'needs_correction', returnReason: 'wrong_age' }),
    ).toHaveLength(0);
    expect(errors({ outcome: 'confirmed' })).toHaveLength(0);
  });
});

import { validatePushRecord } from './sync-push-validation';
import { formatDuplicateTierLabel } from '../jobs/export-formatters';

const ctx = { activeLookups: new Map(), currentConsentVersion: 'v1' };
const push = (extra: Record<string, unknown>) =>
  validatePushRecord(
    {
      id: '11111111-1111-4111-8111-111111111111',
      data: {
        household_id: '22222222-2222-4222-8222-222222222222',
        name: 'Nimal Perera',
        age: 22,
        gender: 'M',
        consent_given: true,
        consent_version: 'v1',
        ...extra,
      },
    },
    ctx,
  );

describe('badly formed push records are rejected one by one', () => {
  it.each([
    [{ name: 42 }, 'INVALID_NAME'],
    [{ gender: 1 }, 'INVALID_GENDER'],
    [{ future_hopes: '[oops' }, 'INVALID_FUTURE_HOPES'],
    [{ consent_at: 'yesterday' }, 'INVALID_TIMESTAMP'],
    [{ info_provided_by_other: 'x'.repeat(256) }, 'INVALID_INFO_PROVIDED_BY'],
  ])('%j -> %s', (extra, code) => {
    expect(push(extra)).toMatchObject({ rejected: { code } });
  });

  it('accepts a numeric address without throwing', () => {
    expect(push({ address: 12 })).toMatchObject({ normalized: { address: '12' } });
  });
});

it('labels a score of 70 as a probable duplicate', () => {
  expect(formatDuplicateTierLabel(70, 'en')).toBe('Probable Duplicate');
  expect(formatDuplicateTierLabel(69, 'en')).toBe('Possible Duplicate');
});

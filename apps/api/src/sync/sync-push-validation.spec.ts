import { computeClientContentHash } from './sync-content-hash';
import {
  PushValidationContext,
  UUID_REGEX,
  validatePushRecord,
} from './sync-push-validation';
import type { SyncRecordPayloadDto } from './dto/sync-push.dto';

const HOUSE = '11111111-1111-4111-8111-111111111111';
const CLIENT = '22222222-2222-4222-8222-222222222222';

const ctx: PushValidationContext = {
  activeLookups: new Map([
    ['education', new Set(['ol', 'al'])],
    ['vocational_qualification', new Set(['nvq3'])],
    ['vocational_stream', new Set(['ict'])],
    ['job', new Set(['dev'])],
  ]),
  currentConsentVersion: 'consent.v1',
};

const base = (over: Record<string, unknown> = {}): SyncRecordPayloadDto => ({
  id: CLIENT,
  base_version: 0,
  data: {
    household_id: HOUSE,
    name: 'Nimal Perera',
    age: 35,
    gender: 'M',
    consent_given: true,
    consent_version: 'consent.v1',
    ...over,
  },
});

const rejection = (r: ReturnType<typeof validatePushRecord>) =>
  'rejected' in r ? r.rejected : undefined;

describe('validatePushRecord', () => {
  it('UUID_REGEX accepts v4-style ids and rejects junk', () => {
    expect(UUID_REGEX.test(CLIENT)).toBe(true);
    expect(UUID_REGEX.test('not-a-uuid')).toBe(false);
  });

  it('accepts a minimal valid record and normalises it', () => {
    const out = validatePushRecord(base(), ctx);
    expect('normalized' in out).toBe(true);
    if (!('normalized' in out)) return;
    const n = out.normalized;
    expect(n.householdId).toBe(HOUSE);
    expect(n.name).toBe('Nimal Perera');
    expect(n.age).toBe(35);
    expect(n.consentGiven).toBe(true);
    expect(n.consentVersion).toBe('consent.v1');
    expect(n.infoProvidedBy).toBe('self');
    expect(n.futureHopes).toEqual([]);
    expect(n.phoneE164).toBeNull();
    expect(n.contentHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('accepts camelCase aliases as well as snake_case', () => {
    const rec = {
      id: CLIENT,
      base_version: 0,
      data: {
        householdId: HOUSE,
        name: 'Nimal Perera',
        age: 35,
        gender: 'M',
        consentGiven: true,
        consentVersion: 'consent.v1',
        isEpf: true,
        highestEducation: 'ol',
      },
    } as SyncRecordPayloadDto;
    const out = validatePushRecord(rec, ctx);
    expect('normalized' in out && out.normalized.isEpf).toBe(true);
    expect('normalized' in out && out.normalized.highestEducation).toBe('ol');
  });

  it('normalises a phone number (the blind index is computed when the record is sealed for storage)', () => {
    const out = validatePushRecord(base({ phone_raw: '0771234567' }), ctx);
    expect('normalized' in out).toBe(true);
    if (!('normalized' in out)) return;
    expect(out.normalized.phoneE164).toBe('+94771234567');
  });

  it('contentHash equals the pinned hash function over the normalised fields', () => {
    const out = validatePushRecord(base({ address: ' 1 Main St ' }), ctx);
    if (!('normalized' in out)) throw new Error('expected valid');
    const n = out.normalized;
    expect(n.contentHash).toBe(
      computeClientContentHash({
        householdId: HOUSE,
        name: 'Nimal Perera',
        age: 35,
        gender: n.gender,
        address: ' 1 Main St ',
        phoneE164: null,
        whatsappE164: null,
        highestEducation: undefined,
        highestVocational: undefined,
        interestedVocationalStream: undefined,
        interestedJob: undefined,
        isEpf: false,
        isEtf: false,
        isAswesuma: false,
        isSamurdhi: false,
        hasSpecialNeeds: false,
        futureHopes: [],
        infoProvidedBy: 'self',
        infoProvidedByOther: undefined,
        consentGiven: true,
      }),
    );
  });

  describe('rejections', () => {
    const cases: Array<[string, Record<string, unknown>, string]> = [
      [
        'missing household',
        { household_id: undefined },
        'INVALID_HOUSEHOLD_ID',
      ],
      ['bad household uuid', { household_id: 'nope' }, 'INVALID_HOUSEHOLD_ID'],
      ['empty name', { name: '' }, 'INVALID_NAME'],
      ['negative age', { age: -1 }, 'INVALID_AGE'],
      ['absurd age', { age: 400 }, 'INVALID_AGE'],
      ['bad gender', { gender: 'X' }, 'INVALID_GENDER'],
      ['no consent', { consent_given: false }, 'CONSENT_REQUIRED'],
      ['missing consent version', { consent_version: '' }, 'CONSENT_REQUIRED'],
      [
        'stale consent version',
        { consent_version: 'consent.v0' },
        'CONSENT_REQUIRED',
      ],
      ['bad phone', { phone_raw: '12' }, 'INVALID_PHONE'],
      ['bad whatsapp', { whatsapp_raw: '12' }, 'INVALID_WHATSAPP'],
      [
        'bad info provider',
        { info_provided_by: 'cousin' },
        'INVALID_INFO_PROVIDED_BY',
      ],
      ['unknown education', { highest_education: 'phd' }, 'INVALID_LOOKUP'],
      ['unknown vocational', { highest_vocational: 'nvq9' }, 'INVALID_LOOKUP'],
      [
        'unknown stream',
        { interested_vocational_stream: 'art' },
        'INVALID_LOOKUP',
      ],
      ['unknown job', { interested_job: 'astronaut' }, 'INVALID_LOOKUP'],
    ];

    it.each(cases)('%s -> %s', (_label, over, code) => {
      const r = rejection(validatePushRecord(base(over), ctx));
      expect(r?.status).toBe('rejected');
      expect(r?.code).toBe(code);
      expect(r?.id).toBe(CLIENT);
    });

    it('accepts a record consented under an earlier version', () => {
      const r = validatePushRecord(base({ consent_version: 'consent.v1' }), {
        ...ctx,
        currentConsentVersion: 'consent.v2',
      });
      expect(rejection(r)).toBeFalsy();
    });

    it('requires consent_given === true (truthy strings are not enough)', () => {
      const r = rejection(
        validatePushRecord(base({ consent_given: 'true' }), ctx),
      );
      expect(r?.code).toBe('CONSENT_REQUIRED');
    });

    it('checks consent before optional fields (consent error wins over a bad phone)', () => {
      const r = rejection(
        validatePushRecord(
          base({ consent_given: false, phone_raw: '12' }),
          ctx,
        ),
      );
      expect(r?.code).toBe('CONSENT_REQUIRED');
    });
  });
});

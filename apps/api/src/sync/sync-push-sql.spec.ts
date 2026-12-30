import { buildBulkUpsertStatement } from './sync-push-sql';
import type {
  NormalizedClientRecord,
  UpsertCandidate,
} from './sync-push.types';

const norm = (
  over: Partial<NormalizedClientRecord> = {},
): NormalizedClientRecord => ({
  householdId: 'h',
  name: 'Nimal',
  nameNorm: 'nimal',
  age: 30,
  gender: 'M',
  address: null,
  phoneRaw: null,
  phoneE164: null,
  whatsappRaw: null,
  whatsappE164: null,
  highestEducation: null,
  highestVocational: null,
  interestedVocationalStream: null,
  interestedJob: null,
  isEpf: false,
  isEtf: false,
  isAswesuma: false,
  isSamurdhi: false,
  hasSpecialNeeds: false,
  futureHopes: [],
  infoProvidedBy: 'self',
  infoProvidedByOther: null,
  consentGiven: true,
  consentAt: new Date('2026-01-01T00:00:00Z'),
  consentVersion: 'consent.v1',
  clientUpdatedAt: new Date('2026-01-01T00:00:00Z'),
  contentHash: 'abc',
  ...over,
});

const cand = (
  id: string,
  over: Partial<UpsertCandidate> = {},
): UpsertCandidate => ({
  index: 0,
  id,
  householdId: 'h',
  districtId: 'd',
  dsId: 'ds',
  gnId: 'gn',
  teamId: 't',
  norm: norm(),
  isUpdate: false,
  currentServerVersion: 0,
  ...over,
});

const ctx = {
  sealPhones: (n: NormalizedClientRecord) => ({
    phoneRaw: n.phoneRaw,
    phoneE164: n.phoneE164,
    whatsappRaw: n.whatsappRaw,
    whatsappE164: n.whatsappE164,
  }),
  userId: 'u1',
  deviceId: 'dev',
  appVersion: '2.0.2',
  schemaVersion: 2,
  now: new Date('2026-02-02T00:00:00Z'),
};

/** Highest $n placeholder appearing in the SQL. */
const maxPlaceholder = (sql: string) =>
  Math.max(...[...sql.matchAll(/\$(\d+)/g)].map((m) => Number(m[1])));

describe('buildBulkUpsertStatement', () => {
  it('keeps the original consent date and version when a record is edited', () => {
    const { sql } = buildBulkUpsertStatement([cand('c1')], ctx);
    expect(sql).toContain('consent_at = COALESCE(clients.consent_at, EXCLUDED.consent_at)');
    expect(sql).toContain("consent_version = COALESCE(NULLIF(clients.consent_version, ''), EXCLUDED.consent_version)");
  });

  it('keeps placeholders and parameters aligned for one row with a team', () => {
    const { sql, params } = buildBulkUpsertStatement([cand('c1')], ctx);
    expect(maxPlaceholder(sql)).toBe(params.length);
  });

  it('keeps alignment when a row has no team (NULL::uuid takes no parameter)', () => {
    const withTeam = buildBulkUpsertStatement([cand('c1')], ctx);
    const noTeam = buildBulkUpsertStatement(
      [cand('c1', { teamId: null })],
      ctx,
    );
    expect(maxPlaceholder(noTeam.sql)).toBe(noTeam.params.length);
    expect(noTeam.params.length).toBe(withTeam.params.length - 1);
    expect(noTeam.sql).toContain('NULL::uuid');
  });

  it('keeps alignment across many mixed rows', () => {
    const rows = [
      cand('a'),
      cand('b', { teamId: null }),
      cand('c', { isUpdate: true, currentServerVersion: 4 }),
    ];
    const { sql, params } = buildBulkUpsertStatement(rows, ctx);
    expect(maxPlaceholder(sql)).toBe(params.length);
  });

  it('first parameters are id, household, district, ds, gn, team', () => {
    const { params } = buildBulkUpsertStatement([cand('c1')], ctx);
    expect(params.slice(0, 6)).toEqual(['c1', 'h', 'd', 'ds', 'gn', 't']);
  });

  it('increments server_version only for updates', () => {
    const insert = buildBulkUpsertStatement([cand('c1')], ctx).params;
    const update = buildBulkUpsertStatement(
      [cand('c1', { isUpdate: true, currentServerVersion: 4 })],
      ctx,
    ).params;
    expect(insert).toContain(1);
    expect(update).toContain(5);
  });

  it('stamps caller, device, app and schema version', () => {
    const { params } = buildBulkUpsertStatement([cand('c1')], ctx);
    expect(params).toEqual(expect.arrayContaining(['u1', 'dev', '2.0.2', '2']));
    expect(params.filter((p) => p === 'u1').length).toBeGreaterThanOrEqual(3); // collected_by, created_by, updated_by
  });

  it('defaults schema_version to 1 when absent', () => {
    const { params } = buildBulkUpsertStatement([cand('c1')], {
      ...ctx,
      schemaVersion: undefined,
    });
    expect(params).toContain('1');
  });

  it('never overwrites another collector and dirties team stats', () => {
    const { sql } = buildBulkUpsertStatement([cand('c1')], ctx);
    expect(sql).toContain('WHERE clients.collected_by = EXCLUDED.collected_by');
    expect(sql).toContain('SET stats_dirty_at = NOW()');
    expect(sql).toContain('ON CONFLICT (id) DO UPDATE');
  });

  it('writes the blind indexes and last-4 produced by the sealing function, in column order', () => {
    const sealed = {
      sealPhones: (n: NormalizedClientRecord) => ({
        phoneRaw: `enc(${n.phoneRaw})`,
        phoneE164: `enc(${n.phoneE164})`,
        whatsappRaw: null,
        whatsappE164: null,
        phoneE164Bidx: 'bidx-phone',
        whatsappE164Bidx: 'bidx-wa',
        phoneLast4: '4567',
      }),
    };
    const { sql, params } = buildBulkUpsertStatement(
      [
        cand('c1', {
          norm: norm({ phoneRaw: '0771234567', phoneE164: '+94771234567' }),
        }),
      ],
      { ...ctx, ...sealed },
    );
    expect(maxPlaceholder(sql)).toBe(params.length);
    expect(params.slice(-3)).toEqual(['bidx-phone', 'bidx-wa', '4567']);
    expect(params).toEqual(
      expect.arrayContaining(['enc(0771234567)', 'enc(+94771234567)']),
    );
    expect(sql).toContain('phone_e164_bidx, whatsapp_e164_bidx, phone_last4');
    expect(sql).toContain('whatsapp_e164_bidx = EXCLUDED.whatsapp_e164_bidx');
    expect(sql).toContain('phone_last4 = EXCLUDED.phone_last4');
  });

  it('plain phones (encryption off) leave the index columns NULL', () => {
    const { params } = buildBulkUpsertStatement([cand('c1')], ctx);
    expect(params.slice(-3)).toEqual([null, null, null]);
  });
});

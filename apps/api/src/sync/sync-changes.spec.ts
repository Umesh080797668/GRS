import {
  buildKeysetFilter,
  encodeSyncCursor,
  mergeDeletedHouseholds,
  parseSyncCursor,
} from './sync-changes';

const decode = (c: string) =>
  JSON.parse(Buffer.from(c, 'base64url').toString('utf8')) as Record<
    string,
    unknown
  >;

describe('parseSyncCursor', () => {
  it('no cursor -> empty position', () => {
    expect(parseSyncCursor(undefined)).toEqual({});
    expect(parseSyncCursor('')).toEqual({});
  });

  it('reads a composite cursor in base64url form', () => {
    const composite = {
      h: { t: '2026-01-01T00:00:00.000Z', id: 'h1' },
      x: { t: '2026-01-02T00:00:00.000Z', id: 'x1' },
    };
    const encoded = Buffer.from(JSON.stringify(composite)).toString(
      'base64url',
    );
    expect(parseSyncCursor(encoded)).toEqual(composite);
  });

  it('reads a raw JSON cursor', () => {
    expect(
      parseSyncCursor('{"c":{"t":"2026-01-01T00:00:00.000Z","id":"c1"}}'),
    ).toEqual({
      c: { t: '2026-01-01T00:00:00.000Z', id: 'c1' },
    });
  });

  it('reads the older "<timestamp>_<id>" form as a household position', () => {
    expect(parseSyncCursor('2026-01-01T00:00:00.000Z_abc')).toEqual({
      h: { t: '2026-01-01T00:00:00.000Z', id: 'abc' },
    });
  });

  it('treats anything else (a bare id, garbage, broken JSON) as a legacy cursor', () => {
    expect(parseSyncCursor('11111111-1111-4111-8111-111111111111')).toEqual({
      isLegacy: true,
    });
    expect(parseSyncCursor('{not json')).toEqual({ isLegacy: true });
    expect(parseSyncCursor('@@@')).toEqual({ isLegacy: true });
  });
});

describe('buildKeysetFilter', () => {
  const since = new Date('2026-01-01T00:00:00Z');

  it('without a cursor point filters by the since date', () => {
    expect(
      buildKeysetFilter({ gnId: 'g' }, 'updatedAt', undefined, since),
    ).toEqual({
      gnId: 'g',
      updatedAt: { gt: since },
    });
    // an incomplete point is ignored
    expect(
      buildKeysetFilter({ gnId: 'g' }, 'updatedAt', { t: '', id: 'x' }, since),
    ).toEqual({
      gnId: 'g',
      updatedAt: { gt: since },
    });
  });

  it('with a cursor point pages strictly after (timestamp, id)', () => {
    const t = '2026-02-02T00:00:00.000Z';
    expect(
      buildKeysetFilter({ gnId: 'g' }, 'deletedAt', { t, id: 'abc' }, since),
    ).toEqual({
      AND: [
        { gnId: 'g' },
        {
          OR: [
            { deletedAt: { gt: new Date(t) } },
            { deletedAt: new Date(t), id: { gt: 'abc' } },
          ],
        },
      ],
    });
  });
});

describe('encodeSyncCursor', () => {
  const at = new Date('2026-03-03T03:03:03.000Z');

  it('round-trips through parseSyncCursor', () => {
    const encoded = encodeSyncCursor(
      {},
      {
        h: { id: 'h1', updatedAt: at },
        d: { id: 'd1', deletedAt: at },
        u: { id: 'u1', unassignedAt: at },
        c: { id: 'c1', updatedAt: at },
        x: { id: 'x1', deletedAt: at },
      },
    );
    const iso = at.toISOString();
    expect(parseSyncCursor(encoded)).toEqual({
      h: { t: iso, id: 'h1' },
      d: { t: iso, id: 'd1' },
      u: { t: iso, id: 'u1' },
      c: { t: iso, id: 'c1' },
      x: { t: iso, id: 'x1' },
    });
  });

  it('keeps the previous position for a feed that returned nothing this page', () => {
    const previous = {
      h: { t: '2026-01-01T00:00:00.000Z', id: 'old-h' },
      x: { t: '2026-01-01T00:00:00.000Z', id: 'old-x' },
    };
    const encoded = encodeSyncCursor(previous, {
      c: { id: 'c9', updatedAt: at },
    });
    expect(decode(encoded)).toEqual({
      h: previous.h,
      x: previous.x,
      c: { t: at.toISOString(), id: 'c9' },
    });
  });

  it('a feed with rows this page advances past its previous position', () => {
    const previous = { h: { t: '2026-01-01T00:00:00.000Z', id: 'old' } };
    expect(
      decode(encodeSyncCursor(previous, { h: { id: 'new', updatedAt: at } })).h,
    ).toEqual({
      t: at.toISOString(),
      id: 'new',
    });
  });
});

describe('mergeDeletedHouseholds', () => {
  const t1 = new Date('2026-01-01T00:00:00Z');
  const t2 = new Date('2026-01-02T00:00:00Z');

  it('reports real deletions and unassignments with their reasons', () => {
    const m = mergeDeletedHouseholds(
      [{ id: 'gone', deletedAt: t1 }],
      [{ householdId: 'moved', unassignedAt: t2 }],
      new Set(),
      [],
    );
    expect(m.get('gone')).toEqual({
      id: 'gone',
      deletedAt: t1.toISOString(),
      deletedReason: 'deleted',
    });
    expect(m.get('moved')).toEqual({
      id: 'moved',
      deletedAt: t2.toISOString(),
      deletedReason: 'unassigned_from_team',
    });
  });

  it('a real deletion wins over an unassignment of the same house', () => {
    const m = mergeDeletedHouseholds(
      [{ id: 'h', deletedAt: t1 }],
      [{ householdId: 'h', unassignedAt: t2 }],
      new Set(),
      [],
    );
    expect(m.get('h')?.deletedReason).toBe('deleted');
  });

  it('ignores unassignments for houses the team has since re-claimed', () => {
    const m = mergeDeletedHouseholds(
      [],
      [{ householdId: 'back', unassignedAt: t1 }],
      new Set(['back']),
      [],
    );
    expect(m.size).toBe(0);
  });

  it('never reports a house as deleted when it is also in the updated list', () => {
    const m = mergeDeletedHouseholds(
      [{ id: 'h', deletedAt: t1 }],
      [{ householdId: 'h2', unassignedAt: t2 }],
      new Set(),
      [{ id: 'h' }, { id: 'h2' }],
    );
    expect(m.size).toBe(0);
  });
});

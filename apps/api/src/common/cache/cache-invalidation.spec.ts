import { WriteInvalidator, tagsForWrite } from './cache-invalidation';
import { CacheTags } from './cache.policies';

const ev = (
  model: string,
  operation: string,
  args: any = {},
  result: any = {},
) => ({ model, operation, args, result });

describe('tagsForWrite', () => {
  it('profile security fields invalidate that profile only', () => {
    expect(
      tagsForWrite(
        ev(
          'Profile',
          'update',
          { data: { tokenVersion: { increment: 1 } } },
          { id: 'u1' },
        ),
      ),
    ).toEqual([CacheTags.profile('u1')]);
    expect(
      tagsForWrite(
        ev('Profile', 'update', { data: { isActive: false } }, { id: 'u1' }),
      ),
    ).toEqual([CacheTags.profile('u1')]);
    expect(
      tagsForWrite(
        ev('Profile', 'update', { data: { role: 'dc' } }, { id: 'u2' }),
      ),
    ).toEqual([CacheTags.profile('u2')]);
  });

  it('noisy profile updates (last seen, display name...) do not invalidate', () => {
    expect(
      tagsForWrite(
        ev(
          'Profile',
          'update',
          { data: { lastSeenAt: new Date() } },
          { id: 'u1' },
        ),
      ),
    ).toEqual([]);
    expect(
      tagsForWrite(ev('Profile', 'updateMany', { data: { fullName: 'x' } })),
    ).toEqual([]);
  });

  it('bulk writes with unknown ids invalidate every profile', () => {
    expect(
      tagsForWrite(
        ev(
          'Profile',
          'updateMany',
          { where: {}, data: { isActive: false } },
          { count: 5 },
        ),
      ),
    ).toEqual([CacheTags.allProfiles]);
  });

  it('falls back to args.where.id when the result has none', () => {
    expect(
      tagsForWrite(
        ev(
          'Profile',
          'update',
          { where: { id: 'u9' }, data: { dsId: 'd' } },
          null,
        ),
      ),
    ).toEqual([CacheTags.profile('u9')]);
  });

  it('delete always invalidates; create never does', () => {
    expect(
      tagsForWrite(
        ev('Profile', 'delete', { where: { id: 'u1' } }, { id: 'u1' }),
      ),
    ).toEqual([CacheTags.profile('u1')]);
    expect(
      tagsForWrite(
        ev('Profile', 'create', { data: { role: 'dc' } }, { id: 'n' }),
      ),
    ).toEqual([]);
  });

  it('upsert looks at the update branch', () => {
    expect(
      tagsForWrite(
        ev(
          'Profile',
          'upsert',
          { update: { lastSeenAt: 1 }, create: { role: 'dc' } },
          { id: 'u1' },
        ),
      ),
    ).toEqual([]);
    expect(
      tagsForWrite(
        ev('Profile', 'upsert', { update: { teamId: 't' } }, { id: 'u1' }),
      ),
    ).toEqual([CacheTags.profile('u1')]);
  });

  it('area models invalidate areas+stats, except the constant statsDirtyAt touch', () => {
    expect(
      tagsForWrite(ev('GnDivision', 'update', { data: { gnName: 'x' } })),
    ).toEqual([CacheTags.areas, CacheTags.stats]);
    expect(tagsForWrite(ev('District', 'create', { data: {} }))).toEqual([
      CacheTags.areas,
      CacheTags.stats,
    ]);
    expect(
      tagsForWrite(
        ev('Team', 'update', { data: { statsDirtyAt: new Date() } }),
      ),
    ).toEqual([]);
    expect(
      tagsForWrite(
        ev('Team', 'update', {
          data: { statsDirtyAt: new Date(), maxMembers: 4 },
        }),
      ),
    ).toEqual([CacheTags.areas, CacheTags.stats]);
  });

  it('lookups and settings', () => {
    expect(tagsForWrite(ev('LookupValue', 'upsert', {}))).toEqual([
      CacheTags.lookups,
    ]);
    expect(tagsForWrite(ev('AppSetting', 'upsert', {}))).toEqual([
      CacheTags.config,
    ]);
  });

  it('reads and unrelated models do nothing', () => {
    expect(tagsForWrite(ev('Profile', 'findUnique'))).toEqual([]);
    expect(
      tagsForWrite(ev('Household', 'update', { data: { visitStatus: 'x' } })),
    ).toEqual([]);
  });
});

describe('WriteInvalidator', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('invalidates immediately on the first write', async () => {
    const inv = jest.fn().mockResolvedValue(true);
    const w = new WriteInvalidator(inv, 250, 1500);
    await w.notify(['a']);
    expect(inv).toHaveBeenCalledWith(['a']);
    w.dispose();
  });

  it('coalesces a burst into leading + cooldown flushes + one trailing', async () => {
    const inv = jest.fn().mockResolvedValue(true);
    const w = new WriteInvalidator(inv, 250, 1500);
    for (let i = 0; i < 100; i++) await w.notify(['lookups']);
    expect(inv).toHaveBeenCalledTimes(1); // leading edge only
    jest.advanceTimersByTime(250);
    expect(inv).toHaveBeenCalledTimes(2); // dirty flush when the cooldown ends
    jest.advanceTimersByTime(250);
    expect(inv).toHaveBeenCalledTimes(2); // nothing new happened
    jest.advanceTimersByTime(1500);
    expect(inv).toHaveBeenCalledTimes(3); // trailing re-invalidation after the last write
    jest.advanceTimersByTime(10_000);
    expect(inv).toHaveBeenCalledTimes(3);
    w.dispose();
  });

  it('a later write after the burst starts over', async () => {
    const inv = jest.fn().mockResolvedValue(true);
    const w = new WriteInvalidator(inv, 250, 1500);
    await w.notify(['a']);
    jest.advanceTimersByTime(5000);
    const n = inv.mock.calls.length;
    await w.notify(['a']);
    expect(inv.mock.calls.length).toBe(n + 1);
    w.dispose();
  });

  it('swallows invalidation failures on the timer paths', async () => {
    const inv = jest
      .fn()
      .mockResolvedValueOnce(true)
      .mockRejectedValue(new Error('x'));
    const w = new WriteInvalidator(inv, 250, 1500);
    await w.notify(['a']);
    await w.notify(['a']);
    expect(() => jest.advanceTimersByTime(5000)).not.toThrow();
    w.dispose();
  });
});

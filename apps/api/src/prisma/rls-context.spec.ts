import { scopedRead, withUserScope } from './rls-context';

describe('withUserScope', () => {
  const makePrisma = () => {
    const calls: string[] = [];
    const tx: any = {
      $executeRaw: jest.fn(async (strings: TemplateStringsArray, ...values: unknown[]) => {
        calls.push(`raw:${strings.join('?')}:${values.join(',')}`);
      }),
      $executeRawUnsafe: jest.fn(async (sql: string) => {
        calls.push(`unsafe:${sql}`);
      }),
    };
    const prisma: any = { $transaction: jest.fn(async (cb: any) => cb(tx)) };
    return { prisma, tx, calls };
  };
  const id = '00000000-0000-0000-0000-0000000000d1';

  it('sets the caller id and drops to the authenticated role before running the callback', async () => {
    const { prisma, calls } = makePrisma();
    const out = await withUserScope(prisma, id, async () => {
      calls.push('callback');
      return 42;
    });
    expect(out).toBe(42);
    expect(calls).toEqual([
      `raw:SELECT set_config('request.jwt.claim.sub', ?, true):${id}`,
      'unsafe:SET LOCAL ROLE authenticated',
      'callback',
    ]);
  });

  it('refuses anything that is not a UUID (no injection into the session setting)', async () => {
    const { prisma } = makePrisma();
    await expect(withUserScope(prisma, "x'; DROP TABLE clients;--", async () => 1)).rejects.toThrow(/valid user id/);
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  describe('scopedRead', () => {
    const OLD = process.env.RLS_SCOPE_ENABLED;
    afterEach(() => {
      if (OLD === undefined) delete process.env.RLS_SCOPE_ENABLED;
      else process.env.RLS_SCOPE_ENABLED = OLD;
    });

    it('runs on the normal client when the flag is off', async () => {
      delete process.env.RLS_SCOPE_ENABLED;
      const { prisma } = makePrisma();
      const out = await scopedRead(prisma, id, async (db) => db === prisma);
      expect(out).toBe(true);
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });

    it('runs inside the RLS transaction when RLS_SCOPE_ENABLED=true', async () => {
      process.env.RLS_SCOPE_ENABLED = 'true';
      const { prisma, tx, calls } = makePrisma();
      const out = await scopedRead(prisma, id, async (db) => db === tx);
      expect(out).toBe(true);
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
      expect(calls).toContain('unsafe:SET LOCAL ROLE authenticated');
    });
  });
});

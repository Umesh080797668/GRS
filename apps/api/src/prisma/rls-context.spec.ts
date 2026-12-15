import { withUserScope } from './rls-context';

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
});

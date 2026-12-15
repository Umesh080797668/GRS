import { lastValueFrom, of, throwError } from 'rxjs';
import { IdempotencyInterceptor } from './idempotency.interceptor';

function setup() {
  const rows = new Map<string, any>();
  const k = (p: string, key: string) => `${p}|${key}`;
  const prisma: any = {
    idempotencyKey: {
      create: jest.fn(async ({ data }: any) => {
        const id = k(data.profileId, data.key);
        if (rows.has(id)) throw Object.assign(new Error('dup'), { code: 'P2002' });
        rows.set(id, { statusCode: null, responseBody: null, ...data });
      }),
      findUnique: jest.fn(async ({ where }: any) => rows.get(k(where.profileId_key.profileId, where.profileId_key.key)) ?? null),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const row = rows.get(k(where.profileId, where.key));
        if (!row) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      }),
      deleteMany: jest.fn(async ({ where }: any) => {
        rows.delete(k(where.profileId, where.key));
        return { count: 1 };
      }),
    },
  };
  const events = { record: jest.fn() };
  const interceptor = new IdempotencyInterceptor(prisma, events as any);
  const make = (body: any, key = 'abcdef123456', method = 'POST') => {
    const headers: Record<string, string> = {};
    let status = 0;
    const req = {
      method,
      originalUrl: '/v1/sda/activities?x=1',
      headers: { 'idempotency-key': key, 'content-type': 'application/json' } as Record<string, string>,
      body,
      user: { userId: 'user-1' },
    };
    const context: any = {
      getType: () => 'http',
      getHandler: () => function handler() { },
      switchToHttp: () => ({
        getRequest: () => req,
        getResponse: () => ({
          setHeader: (a: string, b: string) => (headers[a] = b),
          status: (s: number) => (status = s),
        }),
      }),
    };
    return { context, headers, req, getStatus: () => status };
  };
  return { interceptor, make, rows, events };
}

describe('IdempotencyInterceptor', () => {
  it('runs once and replays the stored response for a retry', async () => {
    const { interceptor, make } = setup();
    const handler = jest.fn(() => of({ id: 'rec-1' }));

    const a = make({ name: 'x' });
    const first = await lastValueFrom(await interceptor.intercept(a.context, { handle: handler }));
    expect(first).toEqual({ id: 'rec-1' });

    const b = make({ name: 'x' });
    const second = await lastValueFrom(await interceptor.intercept(b.context, { handle: handler }));
    expect(second).toEqual({ id: 'rec-1' });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(b.headers['Idempotent-Replayed']).toBe('true');
    expect(b.getStatus()).toBe(201);
  });

  it('rejects the same key with a different body', async () => {
    const { interceptor, make, events } = setup();
    await lastValueFrom(await interceptor.intercept(make({ a: 1 }).context, { handle: () => of({ ok: true }) }));
    await expect(
      lastValueFrom(await interceptor.intercept(make({ a: 2 }).context, { handle: () => of({ ok: true }) })),
    ).rejects.toMatchObject({ response: { code: 'IDEMPOTENCY_KEY_REUSED' } });
    expect(events.record).toHaveBeenCalled();
  });

  it('answers 409 while the first request is still running', async () => {
    const { interceptor, make, rows } = setup();
    rows.set('user-1|abcdef123456', {
      requestHash: require('crypto')
        .createHash('sha256')
        .update('POST\n/v1/sda/activities\n{"a":1}')
        .digest('hex'),
      statusCode: null,
      lockedUntil: new Date(Date.now() + 30000),
      expiresAt: new Date(Date.now() + 100000),
    });
    await expect(
      lastValueFrom(await interceptor.intercept(make({ a: 1 }).context, { handle: () => of(1) })),
    ).rejects.toMatchObject({ response: { code: 'IDEMPOTENCY_IN_PROGRESS' } });
  });

  it('forgets the key when the handler fails so the retry runs again', async () => {
    const { interceptor, make, rows } = setup();
    await expect(
      lastValueFrom(await interceptor.intercept(make({ a: 1 }).context, { handle: () => throwError(() => new Error('boom')) })),
    ).rejects.toThrow('boom');
    expect(rows.size).toBe(0);
    const ok = await lastValueFrom(await interceptor.intercept(make({ a: 1 }).context, { handle: () => of({ done: true }) }));
    expect(ok).toEqual({ done: true });
  });

  it('ignores requests without a key and non-write methods', async () => {
    const { interceptor, make } = setup();
    const noKey = make({ a: 1 });
    noKey.req.headers = {};
    const h = jest.fn(() => of('plain'));
    expect(await lastValueFrom(await interceptor.intercept(noKey.context, { handle: h }))).toBe('plain');
    const get = make({}, 'abcdef123456', 'GET');
    expect(await lastValueFrom(await interceptor.intercept(get.context, { handle: h }))).toBe('plain');
  });
});

jest.mock('../prisma/prisma.service', () => ({ PrismaService: class PrismaService { } }));
import { ForbiddenException } from '@nestjs/common';
import { lastValueFrom, of, throwError } from 'rxjs';
import {
  ActionLogInterceptor,
  entityFromRoute,
  entityIdFromParams,
  shouldLogRequest,
} from './action-log.interceptor';

const ID = '3f2b1c9e-5a7d-4e1f-9b8a-0c1d2e3f4a5b';

function ctx(req: any, handler: any = function h() { }) {
  return {
    getType: () => 'http',
    getHandler: () => handler,
    switchToHttp: () => ({ getRequest: () => req }),
  } as any;
}
const baseReq = (over: any = {}) => ({
  method: 'PATCH',
  path: `/v1/clients/${ID}`,
  route: { path: '/v1/clients/:id' },
  params: { id: ID },
  user: { userId: 'u1', role: 'dc' },
  headers: { 'user-agent': 'jest' },
  ip: '10.0.0.1',
  requestId: 'req-1',
  body: { fullName: 'Secret Person', nic: '123' },
  query: { search: 'secret' },
  ...over,
});

describe('ActionLogInterceptor', () => {
  let prisma: any;
  let interceptor: ActionLogInterceptor;
  beforeEach(() => {
    delete process.env.ACTION_LOG_READS;
    delete process.env.ACTION_LOG_ENABLED;
    prisma = { userActionLog: { create: jest.fn().mockResolvedValue({}) } };
    interceptor = new ActionLogInterceptor(prisma);
  });

  it('records a successful mutation with route template, record id and no personal data', async () => {
    const out = await lastValueFrom(interceptor.intercept(ctx(baseReq()), { handle: () => of({ ok: true }) }));
    expect(out).toEqual({ ok: true });
    expect(prisma.userActionLog.create).toHaveBeenCalledTimes(1);
    const data = prisma.userActionLog.create.mock.calls[0][0].data;
    expect(data).toMatchObject({
      actorId: 'u1',
      role: 'dc',
      method: 'PATCH',
      route: '/v1/clients/:id',
      entity: 'clients',
      entityId: ID,
      status: 200,
      outcome: 'success',
      ip: '10.0.0.1',
      requestId: 'req-1',
    });
    const dump = JSON.stringify(data);
    expect(dump).not.toContain('Secret');
    expect(dump).not.toContain('123');
  });

  it('records a refused attempt as a failure and re-throws the original error', async () => {
    const err = new ForbiddenException('nope');
    await expect(
      lastValueFrom(interceptor.intercept(ctx(baseReq()), { handle: () => throwError(() => err) })),
    ).rejects.toBe(err);
    const data = prisma.userActionLog.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ status: 403, outcome: 'failure' });
  });

  it('unknown errors are recorded as 500', async () => {
    await expect(
      lastValueFrom(interceptor.intercept(ctx(baseReq()), { handle: () => throwError(() => new Error('boom')) })),
    ).rejects.toThrow('boom');
    expect(prisma.userActionLog.create.mock.calls[0][0].data.status).toBe(500);
  });

  it('a logging failure never breaks the request', async () => {
    prisma.userActionLog.create.mockRejectedValue(new Error('db down'));
    await expect(
      lastValueFrom(interceptor.intercept(ctx(baseReq()), { handle: () => of('fine') })),
    ).resolves.toBe('fine');
  });

  it('ignores unauthenticated requests and reads (unless enabled or auditing the audit)', async () => {
    await lastValueFrom(interceptor.intercept(ctx(baseReq({ user: undefined })), { handle: () => of(1) }));
    await lastValueFrom(interceptor.intercept(ctx(baseReq({ method: 'GET', path: '/v1/clients' })), { handle: () => of(1) }));
    expect(prisma.userActionLog.create).not.toHaveBeenCalled();

    await lastValueFrom(
      interceptor.intercept(ctx(baseReq({ method: 'GET', path: '/v1/admin/audit/actions', route: { path: '/v1/admin/audit/actions' }, params: {} })), {
        handle: () => of(1),
      }),
    );
    expect(prisma.userActionLog.create).toHaveBeenCalledTimes(1);

    process.env.ACTION_LOG_READS = 'true';
    await lastValueFrom(interceptor.intercept(ctx(baseReq({ method: 'GET', path: '/v1/clients' })), { handle: () => of(1) }));
    expect(prisma.userActionLog.create).toHaveBeenCalledTimes(2);
  });

  it('can be switched off, and skips heartbeats', async () => {
    await lastValueFrom(interceptor.intercept(ctx(baseReq({ method: 'POST', path: '/v1/auth/heartbeat' })), { handle: () => of(1) }));
    process.env.ACTION_LOG_ENABLED = 'false';
    await lastValueFrom(interceptor.intercept(ctx(baseReq()), { handle: () => of(1) }));
    expect(prisma.userActionLog.create).not.toHaveBeenCalled();
  });

  it('POST defaults to 201 and honours @HttpCode', async () => {
    await lastValueFrom(interceptor.intercept(ctx(baseReq({ method: 'POST' })), { handle: () => of(1) }));
    expect(prisma.userActionLog.create.mock.calls[0][0].data.status).toBe(201);
    const h = function h() { };
    Reflect.defineMetadata('__httpCode__', 200, h);
    await lastValueFrom(interceptor.intercept(ctx(baseReq({ method: 'POST' }), h), { handle: () => of(1) }));
    expect(prisma.userActionLog.create.mock.calls[1][0].data.status).toBe(200);
  });
});

describe('helpers', () => {
  it('entityFromRoute uses only the route template', () => {
    expect(entityFromRoute('/v1/clients/:id')).toBe('clients');
    expect(entityFromRoute('/v1/:thing')).toBeNull();
    expect(entityFromRoute('')).toBeNull();
  });
  it('entityIdFromParams keeps UUIDs only (never free text)', () => {
    expect(entityIdFromParams({ id: ID.toUpperCase() })).toBe(ID);
    expect(entityIdFromParams({ code: 'john-smith', teamId: ID })).toBe(ID);
    expect(entityIdFromParams({ code: 'john-smith' })).toBeNull();
    expect(entityIdFromParams(undefined)).toBeNull();
  });
  it('shouldLogRequest', () => {
    expect(shouldLogRequest('DELETE', '/v1/x', false)).toBe(true);
    expect(shouldLogRequest('GET', '/v1/x', false)).toBe(false);
    expect(shouldLogRequest('GET', '/v1/x', true)).toBe(true);
    expect(shouldLogRequest('POST', '/metrics', true)).toBe(false);
  });
});

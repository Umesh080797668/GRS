import { lastValueFrom, of } from 'rxjs';
import { AccessLogInterceptor } from './access-log.interceptor';

const context = (req: any) =>
  ({ switchToHttp: () => ({ getRequest: () => req }) }) as any;

const request = {
  user: { userId: 'u1', role: 'sda' },
  route: { path: '/v1/clients' },
  query: { gnId: 'g1', search: 'Nimal', cursor: '' },
  params: {},
};

describe('AccessLogInterceptor', () => {
  it('logs who read how many records, without the search text', async () => {
    const create = jest.fn().mockResolvedValue({});
    const interceptor = new AccessLogInterceptor({
      accessLog: { create },
    } as any);
    const body = { clients: [{}, {}], nextCursor: 'x' };

    const result = await lastValueFrom(
      interceptor.intercept(context(request), { handle: () => of(body) }),
    );

    expect(result).toBe(body);
    expect(create).toHaveBeenCalledWith({
      data: {
        userId: 'u1',
        role: 'sda',
        route: '/v1/clients',
        filters: { gnId: 'g1', search: '[set]' },
        counts: { clients: 2 },
      },
    });
  });

  it('still returns the records when the log write fails', async () => {
    const interceptor = new AccessLogInterceptor({
      accessLog: { create: jest.fn().mockRejectedValue(new Error('no table')) },
    } as any);

    const result = await lastValueFrom(
      interceptor.intercept(context(request), { handle: () => of([1]) }),
    );

    expect(result).toEqual([1]);
  });
});

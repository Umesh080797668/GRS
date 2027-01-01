import { Reflector } from '@nestjs/core';
import { FeatureGuard } from './feature.guard';

const context = {
  getHandler: () => null,
  getClass: () => null,
} as never;
const guard = (feature: string | undefined, enabled: boolean) =>
  new FeatureGuard(
    { getAllAndOverride: () => feature } as unknown as Reflector,
    { isFeatureEnabled: () => Promise.resolve(enabled) } as never,
  );

describe('FeatureGuard', () => {
  it('allows unmarked routes', async () =>
    expect(await guard(undefined, false).canActivate(context)).toBe(true));
  it('allows an enabled feature', async () =>
    expect(await guard('export', true).canActivate(context)).toBe(true));
  it('refuses a disabled feature', async () =>
    await expect(
      guard('export', false).canActivate(context),
    ).rejects.toMatchObject({ response: { code: 'FEATURE_DISABLED' } }));
});

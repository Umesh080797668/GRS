import { Test } from '@nestjs/testing';
import { CacheModule } from './cache.module';
import { CacheService } from './cache.service';
import { emitDataWrite } from './cache-invalidation';
import { CacheTags } from './cache.policies';

describe('CacheModule wiring', () => {
  it('provides CacheService globally and turns ORM write events into invalidations', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [CacheModule],
    }).compile();
    await moduleRef.init();
    const cache = moduleRef.get(CacheService);
    const spy = jest.spyOn(cache, 'invalidateTags');

    await emitDataWrite({
      model: 'Profile',
      operation: 'update',
      args: { data: { isActive: false } },
      result: { id: 'u1' },
    });
    expect(spy).toHaveBeenCalledWith([CacheTags.profile('u1')]);

    spy.mockClear();
    await emitDataWrite({
      model: 'Profile',
      operation: 'update',
      args: { data: { lastSeenAt: 1 } },
      result: { id: 'u1' },
    });
    expect(spy).not.toHaveBeenCalled();

    await moduleRef.close();
    // after shutdown the listener is gone
    await emitDataWrite({
      model: 'AppSetting',
      operation: 'upsert',
      args: {},
      result: {},
    });
    expect(spy).not.toHaveBeenCalled();
  });
});

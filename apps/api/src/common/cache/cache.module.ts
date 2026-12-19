import { Global, Module, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { CacheService } from './cache.service';
import {
  WriteInvalidator,
  onDataWrite,
  tagsForWrite,
} from './cache-invalidation';

@Global()
@Module({
  providers: [CacheService],
  exports: [CacheService],
})
export class CacheModule implements OnModuleInit, OnModuleDestroy {
  private unsubscribe: (() => void) | null = null;
  private invalidator: WriteInvalidator | null = null;

  constructor(private readonly cache: CacheService) { }

  onModuleInit(): void {
    this.invalidator = new WriteInvalidator((tags) =>
      this.cache.invalidateTags(tags),
    );
    this.unsubscribe = onDataWrite(async (event) => {
      const tags = tagsForWrite(event);
      if (tags.length > 0) await this.invalidator?.notify(tags);
    });
  }

  onModuleDestroy(): void {
    this.unsubscribe?.();
    this.invalidator?.dispose();
  }
}

import { Prisma } from '@prisma/client';
import { WRITE_OPERATIONS, emitDataWrite } from './cache-invalidation';

/**
 * Prisma client extension that emits a DataWriteEvent after every successful write.
 * Reads pass straight through.
 */
export function createCacheInvalidationExtension() {
  return Prisma.defineExtension({
    name: 'grs-cache-invalidation',
    query: {
      $allModels: {
        $allOperations: async ({ model, operation, args, query }: any) => {
          const result = await query(args);
          if (WRITE_OPERATIONS.has(operation)) {
            await emitDataWrite({ model, operation, args, result });
          }
          return result;
        },
      },
    },
  });
}

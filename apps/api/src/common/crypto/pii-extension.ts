import { Prisma } from '@prisma/client';
import { PiiCodec } from './pii-codec';

/** The interception applied to every ORM operation (exported separately so it can be unit-tested). */
export function piiOperationHandler(codec: PiiCodec) {
  return async ({ model, operation, args, query }: { model?: string; operation: string; args: any; query: (a: unknown) => Promise<any> }) => {
    let next: any = args;
    if (codec.hasConfig(model)) {
      next = codec.rewriteArgs(model as string, next);
      next = codec.transformWriteArgs(model as string, operation, next);
    }
    const result = await query(next);
    return codec.decryptDeep(result);
  };
}

/**
 * Prisma client extension: every ORM query on the personal-data models goes through
 * the PiiCodec, and every result (including nested includes) is decrypted.
 * Raw SQL does not pass through here; the few raw statements that touch these
 * columns (sync upsert, duplicate lookup) call the codec explicitly.
 */
export function createPiiExtension(codec: PiiCodec) {
  const handler = piiOperationHandler(codec);
  return Prisma.defineExtension({
    name: 'grs-pii',
    query: { $allModels: { $allOperations: (params) => handler(params as any) } },
  });
}

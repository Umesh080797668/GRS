import { trainingEnvironment } from '../common/env/app-env';
import { assertTrainingDatabase, trainingDatabases } from '../common/env/training-database';
import {
  Injectable,
  OnModuleInit,
  OnModuleDestroy,
  Logger,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { FieldEncryptionService } from '../common/crypto/field-encryption.service';
import { PiiCodec } from '../common/crypto/pii-codec';
import { createPiiExtension } from '../common/crypto/pii-extension';
import { createCacheInvalidationExtension } from '../common/cache/prisma-cache-extension';
import { announceAfterCommit } from '../common/cache/cache-invalidation';
import * as dotenv from 'dotenv';
dotenv.config();
dotenv.config({ path: '.env.local' });

/**
 * Normalizes the runtime Postgres connection string for serverless and Supavisor
 * environments so pooled deployments never exhaust Session-mode connections.
 */
export function normalizeRuntimeDatabaseUrl(
  rawUrl?: string,
  isServerless = Boolean(
    process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME,
  ),
): string | undefined {
  if (!rawUrl || !rawUrl.trim()) {
    return undefined;
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return rawUrl;
  }

  const hostname = parsed.hostname.toLowerCase();
  const isSupabasePooler = hostname.endsWith('.pooler.supabase.com');

  // Supavisor port 5432 uses Session mode (pool_size: 15 globally) and fails
  // with EMAXCONNSESSION under serverless concurrency; port 6543 uses Transaction mode.
  if (
    isSupabasePooler &&
    (!parsed.port || parsed.port === '5432') &&
    process.env.PRISMA_ALLOW_SESSION_POOLER !== 'true'
  ) {
    parsed.port = '6543';
  }

  if (parsed.port === '6543' || isSupabasePooler) {
    parsed.searchParams.set('pgbouncer', 'true');
  }

  if (
    isServerless ||
    isSupabasePooler ||
    !parsed.searchParams.has('connection_limit')
  ) {
    parsed.searchParams.set('connection_limit', '1');
  }

  if (!parsed.searchParams.has('pool_timeout')) {
    parsed.searchParams.set('pool_timeout', '60');
  }

  return parsed.toString();
}

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor() {
    const dbUrl = process.env.DATABASE_URL || process.env.DIRECT_URL;
    const sessionUrl = normalizeRuntimeDatabaseUrl(dbUrl);

    super({
      datasources: sessionUrl ? { db: { url: sessionUrl } } : undefined,
      log: [
        { emit: 'event', level: 'query' },
        { emit: 'stdout', level: 'error' },
        { emit: 'stdout', level: 'warn' },
      ],
    });

    // Personal-data protection (phone numbers): blind index + optional envelope
    // encryption on write, transparent decryption on read, for every ORM query.
    // The extended client shares this client's connection; lifecycle hooks are
    // forwarded so Nest still connects and disconnects it.
    const codec = new PiiCodec(new FieldEncryptionService());
    // Cache invalidation is the outer layer: it fires after a write has succeeded, using the
    // caller's original arguments (see common/cache/cache-invalidation.ts).
    const extended: any = this.$extends(createPiiExtension(codec)).$extends(
      createCacheInvalidationExtension(),
    );
    const transaction = extended.$transaction.bind(extended);
    extended.$transaction = (...args: unknown[]) =>
      announceAfterCommit(() => transaction(...args));
    extended.onModuleInit = () => this.onModuleInit();
    extended.onModuleDestroy = () => this.onModuleDestroy();

    // Training mode: one more client per training environment, each on its own database, with the same
    // extensions. Every service keeps injecting PrismaService; the request picks the client at each call.
    const urls = trainingDatabases();
    const clients = new Map<string, any>();
    const checks = new Map<string, Promise<void>>();
    const trainingClient = (name: string): any => {
      const url = normalizeRuntimeDatabaseUrl(urls.get(name));
      if (!url) throw new Error(`Training environment "${name}" is not configured`);
      let client = clients.get(name);
      if (!client) {
        client = new PrismaClient({ datasources: { db: { url } } })
          .$extends(createPiiExtension(codec))
          .$extends(createCacheInvalidationExtension());
        const run = client.$transaction.bind(client);
        client.$transaction = (...args: unknown[]) => announceAfterCommit(() => run(...args));
        clients.set(name, client);
      }
      return client;
    };
    const ready = (name: string): Promise<void> => {
      let check = checks.get(name);
      if (!check) {
        check = Promise.resolve()
          .then(() => assertTrainingDatabase(trainingClient(name), name))
          .catch((err: unknown) => {
            checks.delete(name);
            throw err;
          });
        checks.set(name, check);
      }
      return check;
    };
    return new Proxy(extended, {
      get(live, prop) {
        if (prop === 'trainingReady') return ready;
        if (prop === 'onModuleDestroy') {
          return async () => {
            await Promise.all([...clients.values()].map((c) => c.$disconnect()));
            await live.onModuleDestroy();
          };
        }
        const name = trainingEnvironment();
        const target = name === undefined ? live : trainingClient(name);
        const value = target[prop];
        return typeof value === 'function' && String(prop).startsWith('$') ? value.bind(target) : value;
      },
    }) as this;
  }

  /** Resolves when that training environment can be served safely; rejects when it must be refused. */
  declare trainingReady: (environment: string) => Promise<void>;

  async onModuleInit() {
    this.logger.log('Initializing Prisma database connection...');
    try {
      await this.$connect();
      this.logger.log('Database connected successfully.');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Deferred database connection: ${msg}`);
    }
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}

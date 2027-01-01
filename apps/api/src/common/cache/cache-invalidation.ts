/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument -- ORM write args are untyped by nature */
import { AsyncLocalStorage } from 'node:async_hooks';
import { CacheTags } from './cache.policies';

/**
 * Data-layer invalidation.
 *
 * Cached data is kept honest by hooking the ORM itself instead of asking every service to
 * remember to call "invalidate": any write that goes through the Prisma client emits an event,
 * and `tagsForWrite` maps it to the cache tags it makes stale. New code paths that write these
 * models are covered automatically.
 *
 * Raw SQL (`$executeRaw*`) and writes made outside the API (pg_cron, SQL editor) do not pass
 * through the ORM; those are bounded by each namespace's TTL.
 */

export interface DataWriteEvent {
  model: string;
  operation: string;
  args: any;
  result: any;
}

type Listener = (event: DataWriteEvent) => void | Promise<void>;

const listeners = new Set<Listener>();

export function onDataWrite(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Writes made inside the current transaction, to be announced again once it ends. */
const pendingWrites = new AsyncLocalStorage<DataWriteEvent[]>();

/**
 * Runs a transaction and then repeats the invalidation for everything it wrote. A write is first
 * announced before the commit, so a reader in that gap can cache the old row again however long
 * the transaction stays open. After a rollback the extra invalidation is harmless.
 */
export async function announceAfterCommit<T>(run: () => Promise<T>): Promise<T> {
  if (pendingWrites.getStore()) return run(); // the outer call announces
  const writes: DataWriteEvent[] = [];
  try {
    return await pendingWrites.run(writes, run);
  } finally {
    for (const event of writes) await emitDataWrite(event);
  }
}

export async function emitDataWrite(event: DataWriteEvent): Promise<void> {
  if (tagsForWrite(event).length > 0) pendingWrites.getStore()?.push(event);
  for (const l of listeners) {
    try {
      await l(event);
    } catch {
      /* invalidation is best effort and must never fail the write that triggered it */
    }
  }
}

export const WRITE_OPERATIONS = new Set([
  'create',
  'createMany',
  'createManyAndReturn',
  'update',
  'updateMany',
  'updateManyAndReturn',
  'upsert',
  'delete',
  'deleteMany',
]);

/** Profile fields the auth cache depends on (see JwtStrategy.validate). */
export const PROFILE_SECURITY_FIELDS = [
  'isActive',
  'tokenVersion',
  'role',
  'districtId',
  'dsId',
  'gnId',
  'teamId',
];

/** Columns that change constantly and never affect cached area data. */
const AREA_NOISE_FIELDS = new Set(['statsDirtyAt', 'updatedAt']);

const AREA_MODELS = new Set([
  'District',
  'DivisionalSecretariat',
  'GnDivision',
  'Team',
]);

function dataKeys(args: any, operation: string): string[] {
  const data = operation === 'upsert' ? args?.update : args?.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return [];
  return Object.keys(data);
}

/** Maps one ORM write to the cache tags it invalidates. Pure, so it is unit-testable. */
export function tagsForWrite(event: DataWriteEvent): string[] {
  const { model, operation, args, result } = event;
  if (!WRITE_OPERATIONS.has(operation)) return [];

  if (model === 'Profile') {
    if (
      operation === 'create' ||
      operation === 'createMany' ||
      operation === 'createManyAndReturn'
    )
      return [];
    const isDelete = operation === 'delete' || operation === 'deleteMany';
    if (!isDelete) {
      const keys = dataKeys(args, operation);
      if (!keys.some((k) => PROFILE_SECURITY_FIELDS.includes(k))) return [];
    }
    const ids = new Set<string>();
    if (typeof result?.id === 'string') ids.add(result.id);
    if (Array.isArray(result))
      for (const r of result) if (typeof r?.id === 'string') ids.add(r.id);
    if (ids.size === 0 && typeof args?.where?.id === 'string')
      ids.add(args.where.id);
    const many =
      operation.endsWith('Many') || operation.endsWith('ManyAndReturn');
    if (ids.size === 0 || (many && !Array.isArray(result)))
      return [CacheTags.allProfiles];
    return [...ids].map((id) => CacheTags.profile(id));
  }

  if (AREA_MODELS.has(model)) {
    if (
      operation === 'update' ||
      operation === 'updateMany' ||
      operation === 'updateManyAndReturn'
    ) {
      const keys = dataKeys(args, operation);
      if (keys.length > 0 && keys.every((k) => AREA_NOISE_FIELDS.has(k)))
        return [];
    }
    return [CacheTags.areas, CacheTags.stats];
  }

  if (model === 'LookupValue') return [CacheTags.lookups];
  if (model === 'AppSetting') return [CacheTags.config];
  return [];
}

/**
 * Turns a burst of writes into a few invalidations instead of one per statement.
 *
 *  - Leading edge: the first write to a tag invalidates immediately (readers must not see stale data).
 *  - During the cooldown further writes only mark the tag dirty; one more invalidation fires when it ends.
 *  - Trailing edge: `trailingMs` after the LAST write the tag is invalidated once more. A write inside an
 *    interactive transaction is announced before it commits, so a reader in that gap could re-cache the
 *    old row under the new tag version; by the trailing invalidation the transaction has normally committed.
 */
export class WriteInvalidator {
  private readonly state = new Map<
    string,
    {
      cooling: boolean;
      dirty: boolean;
      cool?: NodeJS.Timeout;
      trailing?: NodeJS.Timeout;
    }
  >();

  constructor(
    private readonly invalidate: (tags: string[]) => Promise<unknown>,
    private readonly cooldownMs = 250,
    private readonly trailingMs = 1500,
  ) { }

  async notify(tags: string[]): Promise<void> {
    const now: string[] = [];
    for (const tag of tags) {
      let st = this.state.get(tag);
      if (!st) {
        st = { cooling: false, dirty: false };
        this.state.set(tag, st);
      }
      if (st.cooling) {
        st.dirty = true;
      } else {
        st.cooling = true;
        now.push(tag);
        this.startCooldown(tag, st);
      }
      if (st.trailing) clearTimeout(st.trailing);
      st.trailing = setTimeout(() => {
        st.trailing = undefined;
        void this.safe([tag]);
        this.cleanup(tag);
      }, this.trailingMs);
      st.trailing.unref?.();
    }
    if (now.length > 0) await this.invalidate(now);
  }

  /** Cancels pending timers (module shutdown / tests). */
  dispose(): void {
    for (const st of this.state.values()) {
      if (st.cool) clearTimeout(st.cool);
      if (st.trailing) clearTimeout(st.trailing);
    }
    this.state.clear();
  }

  private startCooldown(
    tag: string,
    st: { cooling: boolean; dirty: boolean; cool?: NodeJS.Timeout },
  ): void {
    st.cool = setTimeout(() => {
      st.cool = undefined;
      if (st.dirty) {
        st.dirty = false;
        void this.safe([tag]);
        this.startCooldown(tag, st);
      } else {
        st.cooling = false;
        this.cleanup(tag);
      }
    }, this.cooldownMs);
    st.cool.unref?.();
  }

  private cleanup(tag: string): void {
    const st = this.state.get(tag);
    if (st && !st.cooling && !st.trailing && !st.cool) this.state.delete(tag);
  }

  private async safe(tags: string[]): Promise<void> {
    try {
      await this.invalidate(tags);
    } catch {
      /* best effort */
    }
  }
}

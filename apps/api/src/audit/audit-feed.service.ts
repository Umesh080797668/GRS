import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AUDIT_SOURCES, AuditSource, ListAuditFeedDto } from './audit-feed.dto';

const DAY_MS = 86_400_000;
const DEFAULT_WINDOW_DAYS = 7;
const MAX_WINDOW_DAYS = 92;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AuditFeedItem {
  id: string;
  at: string;
  source: AuditSource;
  actor: { id: string; userCode: string | null; fullName: string | null; role: string | null } | null;
  /** Human-readable action: "PATCH /v1/clients/:id", "account.deactivated", "security.login_failed" ... */
  action: string;
  entity: string | null;
  entityId: string | null;
  outcome: 'success' | 'failure';
  ip: string | null;
  /** Source-specific, personal-data-free details (changed field NAMES, counts, status codes...). */
  detail: Record<string, unknown> | null;
}

export interface AuditFeedPage {
  items: AuditFeedItem[];
  nextCursor: string | null;
  window: { from: string; to: string };
}

interface Cursor {
  t: string;
  i: string;
}

/**
 * Audited timestamps are TIMESTAMPTZ(6) (microseconds) but a JS Date only holds milliseconds. A cursor
 * built from a Date therefore sorts slightly BEFORE the row it points at, and rows that share the
 * cursor row's timestamp (everything written in one transaction, e.g. a bulk account creation) were
 * silently skipped at page boundaries. The cursor now carries the exact timestamp as text, taken
 * from the database (`at_cursor`), and is compared back as `::timestamptz`.
 */
const CURSOR_TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/;

export function encodeCursor(at: Date | string, id: string): string {
  const t = typeof at === 'string' ? at : at.toISOString();
  return Buffer.from(JSON.stringify({ t, i: id } satisfies Cursor)).toString('base64url');
}

export function decodeCursor(raw: string): { at: string; id: string } {
  try {
    const c = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as Partial<Cursor>;
    if (
      typeof c.t !== 'string' ||
      !CURSOR_TS.test(c.t) ||
      Number.isNaN(new Date(c.t).getTime()) ||
      typeof c.i !== 'string' ||
      !UUID.test(c.i)
    ) {
      throw new Error('bad');
    }
    return { at: c.t, id: c.i.toLowerCase() };
  } catch {
    throw new BadRequestException({ code: 'AUDIT_CURSOR_INVALID', message: 'Invalid cursor' });
  }
}

/** Escapes LIKE wildcards so a search for "100%" matches literally. */
export function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/**
 * Read model for the super-admin audit trail: one chronological feed over every place the system
 * records what users did. Nothing here returns personal data from the audited rows: client edits
 * expose only the NAMES of changed fields, never before/after values.
 */
@Injectable()
export class AuditFeedService {
  constructor(private readonly prisma: PrismaService) { }

  resolveWindow(q: Pick<ListAuditFeedDto, 'from' | 'to'>, now = new Date()): { from: Date; to: Date } {
    const to = q.to ? new Date(q.to) : now;
    const from = q.from ? new Date(q.from) : new Date(to.getTime() - DEFAULT_WINDOW_DAYS * DAY_MS);
    if (from > to) {
      throw new BadRequestException({ code: 'AUDIT_RANGE_INVALID', message: '"from" must not be after "to"' });
    }
    if (to.getTime() - from.getTime() > MAX_WINDOW_DAYS * DAY_MS) {
      throw new BadRequestException({
        code: 'AUDIT_RANGE_TOO_LARGE',
        message: `Choose a range of at most ${MAX_WINDOW_DAYS} days`,
      });
    }
    return { from, to };
  }

  async list(query: ListAuditFeedDto): Promise<AuditFeedPage> {
    const { from, to } = this.resolveWindow(query);
    const limit = query.limit ?? 50;
    const sources = query.sources?.length ? query.sources : [...AUDIT_SOURCES];
    const cursor = query.cursor ? decodeCursor(query.cursor) : null;

    const branches = sources.map((s) => this.branch(s, { from, to, limit: limit + 1, cursor, query }));
    const rows = await this.prisma.$queryRaw<RawRow[]>(Prisma.sql`
      SELECT f.id, f.at, f.at_cursor, f.source, f.actor_id, f.action, f.entity, f.entity_id, f.outcome, f.ip, f.detail,
             COALESCE(f.actor_role, p.role::text) AS actor_role, p.user_code, p.full_name
        FROM (${Prisma.join(branches, ' UNION ALL ')}) f
        LEFT JOIN profiles p ON p.id = f.actor_id
       ORDER BY f.at DESC, f.id DESC
       LIMIT ${limit + 1}`);

    const page = rows.slice(0, limit);
    const last = rows.length > limit ? page[page.length - 1] : null;
    return {
      items: page.map(toItem),
      nextCursor: last ? encodeCursor(last.at_cursor, last.id) : null,
      window: { from: from.toISOString(), to: to.toISOString() },
    };
  }

  /** One SELECT per source, each with the same filters, ordering and keyset condition, capped at `limit`. */
  private branch(
    source: AuditSource,
    o: { from: Date; to: Date; limit: number; cursor: { at: string; id: string } | null; query: ListAuditFeedDto },
  ): Prisma.Sql {
    const def = SOURCES[source];
    const at = Prisma.raw(def.at);
    const id = Prisma.raw(def.id);
    const actor = Prisma.raw(def.actor);
    const conds: Prisma.Sql[] = [Prisma.sql`${at} >= ${o.from}`, Prisma.sql`${at} <= ${o.to}`];
    if (o.query.actorId) conds.push(Prisma.sql`${actor} = ${o.query.actorId}::uuid`);
    if (o.query.entityId) conds.push(Prisma.sql`(${Prisma.raw(def.entityId)}) = ${o.query.entityId}`);
    if (o.query.outcome) conds.push(Prisma.sql`(${Prisma.raw(def.outcome)}) = ${o.query.outcome}`);
    if (o.query.q?.trim()) {
      conds.push(Prisma.sql`(${Prisma.raw(def.action)}) ILIKE ${likePattern(o.query.q.trim())} ESCAPE '\\'`);
    }
    if (o.cursor) {
      conds.push(
        Prisma.sql`(${at} < ${o.cursor.at}::timestamptz OR (${at} = ${o.cursor.at}::timestamptz AND ${id} < ${o.cursor.id}::uuid))`,
      );
    }
    return Prisma.sql`(SELECT ${id} AS id, ${at} AS at,
        to_char(${at} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS at_cursor,
        ${Prisma.raw(`'${source}'`)}::text AS source,
        ${actor} AS actor_id, ${Prisma.raw(def.role)}::text AS actor_role, (${Prisma.raw(def.action)})::text AS action,
        (${Prisma.raw(def.entity)})::text AS entity, (${Prisma.raw(def.entityId)})::text AS entity_id,
        (${Prisma.raw(def.outcome)})::text AS outcome, (${Prisma.raw(def.ip)})::text AS ip,
        (${Prisma.raw(def.detail)})::jsonb AS detail
      FROM ${Prisma.raw(def.table)}
      WHERE ${Prisma.join(conds, ' AND ')}
      ORDER BY ${at} DESC, ${id} DESC
      LIMIT ${o.limit})`;
  }

  /** Typeahead for the "filter by user" box. */
  async searchActors(q?: string) {
    const term = q?.trim();
    return this.prisma.profile.findMany({
      where: term
        ? {
          OR: [
            { userCode: { contains: term, mode: 'insensitive' } },
            { fullName: { contains: term, mode: 'insensitive' } },
          ],
        }
        : {},
      select: { id: true, userCode: true, fullName: true, role: true, isActive: true, lastActiveAt: true },
      orderBy: [{ lastActiveAt: { sort: 'desc', nulls: 'last' } }, { userCode: 'asc' }],
      take: 20,
    });
  }

  /** "What has this person been doing": counts per source and their most used routes. */
  async actorSummary(actorId: string, days = 30) {
    const since = new Date(Date.now() - days * DAY_MS);
    const [profile, actions, reads, account, client, security, sessions, topRoutes, last] = await Promise.all([
      this.prisma.profile.findUnique({
        where: { id: actorId },
        select: { id: true, userCode: true, fullName: true, role: true, isActive: true, lastLoginAt: true, lastActiveAt: true },
      }),
      this.prisma.userActionLog.count({ where: { actorId, at: { gte: since } } }),
      this.prisma.accessLog.count({ where: { userId: actorId, at: { gte: since } } }),
      this.prisma.accountAudit.count({ where: { actorId, at: { gte: since } } }),
      this.prisma.clientAudit.count({ where: { changedBy: actorId, changedAt: { gte: since } } }),
      this.prisma.securityEvent.count({ where: { profileId: actorId, at: { gte: since } } }),
      this.prisma.userSession.count({ where: { profileId: actorId, startedAt: { gte: since } } }),
      this.prisma.userActionLog.groupBy({
        by: ['method', 'route'],
        where: { actorId, at: { gte: since } },
        _count: { _all: true },
        orderBy: { _count: { id: 'desc' } },
        take: 10,
      }),
      this.prisma.userActionLog.findFirst({ where: { actorId }, orderBy: { at: 'desc' }, select: { at: true } }),
    ]);
    if (!profile) throw new BadRequestException({ code: 'AUDIT_ACTOR_NOT_FOUND', message: 'Unknown user' });
    return {
      profile,
      days,
      counts: { action: actions, read: reads, account, client, security, session: sessions },
      topRoutes: topRoutes.map((r) => ({ method: r.method, route: r.route, count: r._count._all })),
      lastActionAt: last?.at ?? null,
    };
  }
}

interface RawRow {
  id: string;
  at: Date;
  /** Exact (microsecond) timestamp as UTC text, used only to build the next-page cursor. */
  at_cursor: string;
  source: AuditSource;
  actor_id: string | null;
  actor_role: string | null;
  action: string;
  entity: string | null;
  entity_id: string | null;
  outcome: 'success' | 'failure';
  ip: string | null;
  detail: Record<string, unknown> | null;
  user_code?: string | null;
  full_name?: string | null;
}

function toItem(r: RawRow): AuditFeedItem {
  return {
    id: r.id,
    at: new Date(r.at).toISOString(),
    source: r.source,
    actor: r.actor_id
      ? { id: r.actor_id, userCode: r.user_code ?? null, fullName: r.full_name ?? null, role: r.actor_role }
      : null,
    action: r.action,
    entity: r.entity,
    entityId: r.entity_id,
    outcome: r.outcome,
    ip: r.ip,
    detail: r.detail,
  };
}

interface SourceDef {
  table: string;
  id: string;
  at: string;
  actor: string;
  role: string;
  action: string;
  entity: string;
  entityId: string;
  outcome: string;
  ip: string;
  detail: string;
}

/**
 * Column mapping of each audited table into the common feed shape. These strings are static
 * constants (never user input) and are the only text spliced into the SQL; every value is a bound parameter.
 */
export const SOURCES: Record<AuditSource, SourceDef> = {
  action: {
    table: 'user_action_log',
    id: 'id',
    at: 'at',
    actor: 'actor_id',
    role: 'role',
    action: `method || ' ' || route`,
    entity: 'entity',
    entityId: 'entity_id::text',
    outcome: 'outcome',
    ip: 'ip',
    detail: `jsonb_build_object('status', status, 'durationMs', duration_ms, 'requestId', request_id)`,
  },
  read: {
    table: 'access_log',
    id: 'id',
    at: 'at',
    actor: 'user_id',
    role: 'role',
    action: `'GET ' || route`,
    entity: 'NULL',
    entityId: 'NULL',
    outcome: `'success'`,
    ip: 'NULL',
    detail: `jsonb_build_object('filters', filters, 'counts', counts)`,
  },
  account: {
    table: 'account_audit',
    id: 'id',
    at: 'at',
    actor: 'actor_id',
    role: 'NULL',
    action: `'account.' || action`,
    entity: `'profiles'`,
    entityId: 'target_id::text',
    outcome: `'success'`,
    ip: 'NULL',
    detail: `jsonb_build_object('batchId', batch_id)`,
  },
  client: {
    table: 'client_audit',
    id: 'id',
    at: 'changed_at',
    actor: 'changed_by',
    role: 'NULL',
    action: `'client.update'`,
    entity: `'clients'`,
    entityId: 'client_id::text',
    outcome: `'success'`,
    ip: 'NULL',
    // Field NAMES only. Before/after values are personal data and never leave the database here.
    detail: `jsonb_build_object('reason', reason, 'changedFields', CASE WHEN jsonb_typeof(after) = 'object' THEN (SELECT COALESCE(jsonb_agg(k ORDER BY k), '[]'::jsonb) FROM jsonb_object_keys(after) AS k WHERE before -> k IS DISTINCT FROM after -> k) ELSE '[]'::jsonb END)`,
  },
  security: {
    table: 'security_events',
    id: 'id',
    at: 'at',
    actor: 'profile_id',
    role: 'NULL',
    action: `'security.' || event_type`,
    entity: 'NULL',
    entityId: 'NULL',
    outcome: `CASE WHEN event_type IN ('login_failed','account_locked','mfa_failed','rate_limited','refresh_token_reuse','password_breached_rejected','idempotency_conflict') THEN 'failure' ELSE 'success' END`,
    ip: 'ip',
    detail: 'meta',
  },
  session: {
    table: 'user_sessions',
    id: 'id',
    at: 'started_at',
    actor: 'profile_id',
    role: 'NULL',
    action: `'session.start'`,
    entity: 'NULL',
    entityId: 'NULL',
    outcome: `'success'`,
    ip: 'NULL',
    detail: `jsonb_build_object('clientType', client_type, 'deviceId', device_id, 'lastActiveAt', last_active_at, 'endedAt', ended_at, 'endReason', end_reason)`,
  },
};

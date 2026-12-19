jest.mock('../prisma/prisma.service', () => ({ PrismaService: class PrismaService { } }));
import { BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditFeedService, SOURCES, decodeCursor, encodeCursor, likePattern } from './audit-feed.service';
import { AUDIT_SOURCES } from './audit-feed.dto';

const ID = '3f2b1c9e-5a7d-4e1f-9b8a-0c1d2e3f4a5b';
const NOW = new Date('2026-12-19T10:00:00Z');

describe('AuditFeedService', () => {
  const svc = new AuditFeedService({} as any);

  describe('window', () => {
    it('defaults to the last 7 days', () => {
      const w = svc.resolveWindow({}, NOW);
      expect(w.to).toEqual(NOW);
      expect(NOW.getTime() - w.from.getTime()).toBe(7 * 86_400_000);
    });
    it('rejects inverted and oversized ranges', () => {
      expect(() => svc.resolveWindow({ from: '2026-12-02T00:00:00Z', to: '2026-12-01T00:00:00Z' })).toThrow(BadRequestException);
      expect(() => svc.resolveWindow({ from: '2026-01-01T00:00:00Z', to: '2026-12-01T00:00:00Z' })).toThrow(BadRequestException);
      expect(() => svc.resolveWindow({ from: '2026-11-01T00:00:00Z', to: '2026-12-01T00:00:00Z' })).not.toThrow();
    });
  });

  describe('cursor', () => {
    it('round-trips and rejects tampering', () => {
      expect(decodeCursor(encodeCursor('2026-12-19T09:00:00.123456Z', ID))).toEqual({ at: '2026-12-19T09:00:00.123456Z', id: ID });
      // a Date (old callers / old cursors) still works, at millisecond precision
      expect(decodeCursor(encodeCursor(new Date('2026-12-19T09:00:00.123Z'), ID))).toEqual({ at: '2026-12-19T09:00:00.123Z', id: ID });
      const injected = Buffer.from(JSON.stringify({ t: "2026-01-01T00:00:00Z'; DROP TABLE x;--", i: ID })).toString('base64url');
      expect(() => decodeCursor(injected)).toThrow(BadRequestException);
      expect(() => decodeCursor('not-base64-json')).toThrow(BadRequestException);
      const evil = Buffer.from(JSON.stringify({ t: '2026-01-01T00:00:00Z', i: "x'; DROP TABLE profiles;--" })).toString('base64url');
      expect(() => decodeCursor(evil)).toThrow(BadRequestException);
    });
  });

  it('likePattern escapes wildcards', () => {
    expect(likePattern('100%_a\\b')).toBe('%100\\%\\_a\\\\b%');
  });

  describe('query construction', () => {
    const run = async (query: any) => {
      const calls: any[] = [];
      const s = new AuditFeedService({ $queryRaw: jest.fn(async (q: any) => (calls.push(q), [])) } as any);
      await s.list(query);
      return calls[0] as Prisma.Sql;
    };

    it('every value is a bound parameter, never spliced into the SQL text', async () => {
      const evil = "x'; DROP TABLE profiles;--";
      const q = await run({ actorId: ID, q: evil, entityId: ID, outcome: 'failure' });
      expect(q.sql).not.toContain('DROP TABLE');
      expect(q.sql).not.toContain(ID);
      expect(q.values).toContain(likePattern(evil));
      expect(q.values).toContain(ID);
    });

    it('queries every source by default and only the requested ones when filtered', async () => {
      const all = await run({});
      for (const s of AUDIT_SOURCES) expect(all.sql).toContain(SOURCES[s].table);
      const some = await run({ sources: ['action', 'security'] });
      expect(some.sql).toContain('user_action_log');
      expect(some.sql).toContain('security_events');
      expect(some.sql).not.toContain('client_audit');
    });

    it('keyset cursor keeps microsecond precision and is a bound parameter', async () => {
      const cursor = encodeCursor('2026-12-19T09:00:00.123456Z', ID);
      const q = await run({ cursor, sources: ['account'] });
      expect(q.sql).toContain('::timestamptz');
      expect(q.sql).toContain('at_cursor');
      expect(q.values).toContain('2026-12-19T09:00:00.123456Z');
      expect(q.sql).not.toContain('2026-12-19T09:00:00.123456Z');
    });

    it('never selects raw before/after JSON of client edits', () => {
      expect(SOURCES.client.detail).toContain('jsonb_object_keys');
      expect(SOURCES.client.detail).not.toMatch(/'(before|after)',/);
    });
  });

  it('returns nextCursor only when there is another page', async () => {
    const row = (i: number) => ({
      id: ID.slice(0, -2) + String(10 + i),
      at: new Date(NOW.getTime() - i * 1000),
      at_cursor: new Date(NOW.getTime() - i * 1000).toISOString().replace('Z', '456Z'),
      source: 'action', actor_id: null, actor_role: null, action: 'POST /x', entity: null,
      entity_id: null, outcome: 'success', ip: null, detail: null,
    });
    const s = new AuditFeedService({ $queryRaw: jest.fn().mockResolvedValue([row(0), row(1), row(2)]) } as any);
    const page = await s.list({ limit: 2 } as any);
    expect(page.items).toHaveLength(2);
    expect(page.nextCursor).toBeTruthy();
    expect(decodeCursor(page.nextCursor as string).at).toMatch(/\.\d{6}Z$/);
    const s2 = new AuditFeedService({ $queryRaw: jest.fn().mockResolvedValue([row(0)]) } as any);
    expect((await s2.list({ limit: 2 } as any)).nextCursor).toBeNull();
  });
});

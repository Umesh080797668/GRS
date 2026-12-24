/**
 * Pure helpers behind GET /v1/sync/changes (Build Plan §8.5): cursor parsing/encoding, keyset paging filters and the
 * merge of deleted / unassigned households. No I/O. Extracted from SyncService.getChanges; behaviour is unchanged and
 * pinned by sync-changes.spec.ts.
 */

/** A position in a (timestamp, id) keyset: rows strictly after it come next. */
export interface KeysetPoint {
  t: string;
  id: string;
}

/** Composite cursor: one keyset position per change feed. */
export interface ParsedSyncCursor {
  /** Opaque pre-keyset cursor (a bare household id). */
  isLegacy?: boolean;
  /** households */
  h?: KeysetPoint;
  /** clients */
  c?: KeysetPoint;
  /** deleted households */
  d?: KeysetPoint;
  /** unassigned-from-team */
  u?: KeysetPoint;
  /** deleted clients */
  x?: KeysetPoint;
}

export function parseSyncCursor(cursor: string | undefined): ParsedSyncCursor {
  let parsedCursor: ParsedSyncCursor = {};

  if (cursor) {
    try {
      let jsonStr = cursor;
      if (!cursor.startsWith('{')) {
        try {
          jsonStr = Buffer.from(cursor, 'base64url').toString('utf8');
        } catch {
          jsonStr = cursor;
        }
      }
      if (jsonStr.startsWith('{')) {
        parsedCursor = JSON.parse(jsonStr) as ParsedSyncCursor;
      } else if (cursor.includes('_')) {
        const [t, id] = cursor.split('_');
        parsedCursor = { h: { t, id } };
      } else {
        parsedCursor = { isLegacy: true };
      }
    } catch {
      parsedCursor = { isLegacy: true };
    }
  }
  return parsedCursor;
}

/**
 * Keyset filter: with a cursor point, rows strictly after (timestamp, id); without one, rows newer than `sinceDate`.
 */
export function buildKeysetFilter(
  baseWhere: Record<string, unknown>,
  timestampField: string,
  cursorObj: KeysetPoint | undefined,
  sinceDate: Date,
): Record<string, unknown> {
  if (cursorObj?.t && cursorObj?.id) {
    const cursorTime = new Date(cursorObj.t);
    return {
      AND: [
        baseWhere,
        {
          OR: [
            { [timestampField]: { gt: cursorTime } },
            { [timestampField]: cursorTime, id: { gt: cursorObj.id } },
          ],
        },
      ],
    };
  }
  return {
    ...baseWhere,
    [timestampField]: { gt: sinceDate },
  };
}

export interface LastRows {
  h?: { id: string; updatedAt: Date };
  d?: { id: string; deletedAt: Date };
  u?: { id: string; unassignedAt: Date };
  c?: { id: string; updatedAt: Date };
  x?: { id: string; deletedAt: Date };
}

/**
 * Cursor for the next page: for each feed, the last row returned this page, or (when the feed returned nothing) the
 * position it was already at, so a feed that is exhausted is not re-read from the beginning.
 */
export function encodeSyncCursor(
  previous: ParsedSyncCursor,
  last: LastRows,
): string {
  const compositeObj: ParsedSyncCursor = {};
  if (last.h)
    compositeObj.h = { t: last.h.updatedAt.toISOString(), id: last.h.id };
  else if (previous.h) compositeObj.h = previous.h;

  if (last.d)
    compositeObj.d = { t: last.d.deletedAt.toISOString(), id: last.d.id };
  else if (previous.d) compositeObj.d = previous.d;

  if (last.u)
    compositeObj.u = { t: last.u.unassignedAt.toISOString(), id: last.u.id };
  else if (previous.u) compositeObj.u = previous.u;

  if (last.c)
    compositeObj.c = { t: last.c.updatedAt.toISOString(), id: last.c.id };
  else if (previous.c) compositeObj.c = previous.c;

  if (last.x)
    compositeObj.x = { t: last.x.deletedAt.toISOString(), id: last.x.id };
  else if (previous.x) compositeObj.x = previous.x;

  return Buffer.from(JSON.stringify(compositeObj)).toString('base64url');
}

export interface DeletedHouseholdEntry {
  id: string;
  deletedAt: string;
  deletedReason?: string | null;
}

/**
 * Households the phone must remove: really deleted ones, plus ones unassigned from the caller's team (unless they have
 * since been re-claimed by it). A house that is also in the updated list is never reported as deleted.
 */
export function mergeDeletedHouseholds(
  deletedHouseholds: Array<{ id: string; deletedAt: Date }>,
  unassignedFromTeam: Array<{ householdId: string; unassignedAt: Date }>,
  currentlyOnTeamIds: ReadonlySet<string>,
  updatedHouseholds: Array<{ id: string }>,
): Map<string, DeletedHouseholdEntry> {
  const deletedMap = new Map<string, DeletedHouseholdEntry>();

  for (const d of deletedHouseholds) {
    deletedMap.set(d.id, {
      id: d.id,
      deletedAt: d.deletedAt.toISOString(),
      deletedReason: 'deleted',
    });
  }

  for (const u of unassignedFromTeam) {
    // Drop unassignments for houses currently on the team
    if (currentlyOnTeamIds.has(u.householdId)) {
      continue;
    }
    if (!deletedMap.has(u.householdId)) {
      deletedMap.set(u.householdId, {
        id: u.householdId,
        deletedAt: u.unassignedAt.toISOString(),
        deletedReason: 'unassigned_from_team',
      });
    }
  }

  // Defensive check: A house in updatedHouseholds must never be in deletedHouseholds
  for (const h of updatedHouseholds) {
    deletedMap.delete(h.id);
  }
  return deletedMap;
}

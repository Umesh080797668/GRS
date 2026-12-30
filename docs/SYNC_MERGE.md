# Sync merge rules, worst case: 30 days offline

A phone can hold a month of interviews, edits, visits and house finishes. This is what happens to each when it
reconnects. Server rules are pinned by `apps/api/src/sync/sync-offline-30-day.real-db.spec.ts`.

## Sequence

1. On a cold start more than `OFFLINE_EXPIRY_DAYS` (30) after the last server contact, the app asks for a sign-in.
   The local database and unsent work stay. A different user cannot sign in while records are unsent.
2. Push: visits, house reopens, client records in batches of 50, house finishes (only once their records have
   arrived), then extra answers.
3. Pull: server changes. A record with unsent local work is never overwritten; the server copy is held back.

## The merge

Records merge **whole-record**, not field by field. `server_version` starts at 1 and rises on each accepted change.
The phone sends `base_version`, the version its edit started from (0 if it never received one).

| Server state for the record's id | Result | On the phone |
| --- | --- | --- |
| Not there | insert (`ok`) | synced |
| Deleted or erased | `RECORD_DELETED` | local copy deleted, unsent edits included |
| Owned by another user | `forbidden` | rejected, kept |
| House outside the sender's scope | `HOUSEHOLD_OUT_OF_SCOPE` | rejected, kept |
| Same content | `ok`, current version | synced |
| Different content, Level 5 (unless `agent_can_edit_synced`) | `locked` | rejected, kept |
| `base_version` (0 counts as 1) differs from `server_version` | `STALE_VERSION` | rejected, kept |
| Changed between the server's check and its write | `RACE_CONFLICT` | retried |
| Otherwise | update (`ok`) | synced |

Why 0 counts as 1: a phone with no version only ever saw its own first upload. If the server is past version 1,
someone else has changed the record since.

Interviews keep their own date (`collected_at`, up to 180 days back). A consent version that was current at the time
of the interview is accepted, and lookup codes retired since then are judged by the consent date.

## Other queued work

| Item | Rule |
| --- | --- |
| Supervisor correction of extra answers | three-way: `conflict` if the server changed since the phone's `base` |
| First upload of extra answers | cannot replace answers someone else saved since |
| Visit | idempotent by id; a refused visit is not retried |
| House finish or reopen | dated by time since the tap; the later action wins |

## A house moved to another team while the phone was away

Records never accepted by the server are refused and stay on the phone. If the house returns to the team, they are
queued again. If it never returns, they stay on that phone and never reach the server.

## Known limits (not solved)

1. **No field-level merge.** If an agent's phone and a supervisor changed different fields, the whole phone edit is
   refused.
2. **Saving again after `STALE_VERSION` overwrites the server copy**, and the app does not show that copy first. This
   is the main remaining way to lose a correction. Fixing it needs a compare screen or a field merge.
3. **Permanently moved houses** strand records (above). The server could accept records dated before the move using
   `household_unassignments`, but that trusts a date from the phone. Needs an owner decision.
4. A Level 5 first upload whose response was lost, then corrected by a supervisor, shows as `locked` on the phone.
   The correction is kept.
5. Two lost responses in a row followed by another edit gives a `STALE_VERSION` nobody caused. No data is lost.

## What the tests do not cover

`sync_crash_property_test.dart` uses a fake server that accepts every record, so it shows that nothing is lost or
duplicated across network drops. It cannot find conflicts. There is no end-to-end run of a real phone against a real
server across a 30-day gap.

# Handling data-subject requests (access and erasure)

Admins and super_admins can serve requests through two audited endpoints (rate limited to 10/min):

| Request | Endpoint | Result |
|---|---|---|
| **Access / portability** | `GET /v1/privacy/subjects/:clientId/export` | JSON with the full record and its change history; logged as `dsar_export` |
| **Erasure** | `POST /v1/privacy/subjects/:clientId/erase` `{ "reason": "..." }` | Identifiers replaced (name → `[erased]`, address, phone, WhatsApp, third-party info, device id, hopes removed), record soft-deleted, change-history snapshots scrubbed, duplicate links removed; logged as `dsar_erase` |

Non-identifying survey answers (age, answers used for statistics) are kept so area totals stay correct; that is the
anonymisation trade-off, state it in your privacy notice.

## Procedure

1. Log the request (date, requester, how identity was verified, the `clientId`). Verify identity by a channel you control, not by the details in the request.
2. Find the record(s): dashboard search by name/phone/serial. Households can hold several people; check each member.
3. Access: run the export, review it, deliver it securely (not by plain email) within the statutory period.
4. Erasure: confirm no legal hold applies, run the erase call, check the record in the dashboard.
5. Tell the person that copies in backups age out under the backup schedule (see the retention policy).
6. Keep the request log. The `security_events` entry plus the audit ledger prove it was done and by whom.

## Not covered by the endpoints (handle manually)

* Data already exported to spreadsheets by staff: the access log shows who exported what; follow up with them.
* Encrypted/blind-indexed copies, if field encryption has been activated: the erase call clears the index column too.
* Backups: wait for the retention window or restore-and-purge for urgent cases.

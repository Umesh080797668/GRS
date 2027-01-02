# Export approval

## Flow
A Super Admin's own export skips steps 1 and 2: it still needs a reason, then starts at once. It is logged and
watermarked "no approval required".

1. The requester picks a report, states why (10–500 characters) and sends it. Status: `pending_approval`.
2. An approver opens **Reports → Waiting for my approval**, then approves, or rejects with a note.
3. An approved export of up to `EXPORT_INLINE_ROW_CAP` rows (5,000) runs in the API straight after approval. A larger one stays `queued` until the export worker takes it.
4. The requester downloads it from **Export Jobs** within 24 hours. A Super Admin can also download it. Each click is logged.

A request nobody decides, or an approved job no worker takes, lapses after 7 days.

## Who can approve
Never the requester. The approver needs a higher role and an area that holds everything in the file.

| Requester | Can be approved by |
| --- | --- |
| CDC Secretary | SDA of that DS division, DC of that district, CG, Admin, Super Admin |
| SDA | DC of that district, CG, Admin, Super Admin |
| DC | CG, Admin, Super Admin |
| CG | Admin, Super Admin |
| Admin | Super Admin |
| Super Admin | No approval needed |

A national export can only be approved by CG, Admin or Super Admin.

Approval and download are refused if the requester has since been deactivated, changed role or left the area.

## Downloads that need no approval
| Path | Why |
| --- | --- |
| Progress, beneficiary and interest print views | Totals only, no personal data |
| SDA report Excel | Programme report built in the browser |
| `GET /v1/privacy/subjects/:clientId/export` | Legal access request; Admin and Super Admin only, logged as `dsar_export` |
| Import error file, credential slips, audit trail CSV | Not survey record exports |

Screens that show records (lists, duplicate review) can still be copied or printed by the browser. Approval covers export files, not viewing.

## Deploying
1. Apply `54_export_approval_status.sql` on its own, outside a transaction block.
2. Apply `55_export_approval.sql`. Jobs that were waiting become `pending_approval`.
3. Apply `56_export_super_admin_exempt.sql`.
4. Deploy the API and dashboard straight away. Between step 2 and the deployment the old API cannot create exports. Files made before this change cannot be downloaded.
5. Run the export worker on a host that stays up: `docker compose --profile worker up -d export-worker`. Without it, large exports never finish. Or run `node dist/src/jobs/export-worker.js` from cron.

## Checking
```sql
-- Who downloaded an export
SELECT d.at, p.user_code, p.full_name, d.role, d.ip FROM export_downloads d
JOIN profiles p ON p.id = d.user_id WHERE d.job_id = '<export id>' ORDER BY d.at;

-- Which export a leaked file is (sha256sum of the unchanged file)
SELECT id, requested_by, approver_id FROM export_jobs WHERE file_sha256 = '<hash>';
```

## Limits of the watermark
The cover sheet and headers can be deleted by someone who edits the file. The hash then no longer matches, which shows the copy was changed but not who changed it. Excel shows page headers only in Page Layout view and on printouts.

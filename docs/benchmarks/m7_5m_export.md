# M7 5,000,000-Row Export Benchmark

- **Run:** 2026-12-30
- **Harness:** `scripts/benchmarks/m7_export_scale_bench.cjs`, through `ExportJobService` (queue, claim, stream)
- **Dataset:** 5,000,000 clients, 1,250,000 households, 1 district, 2 DS, 10 GN, 40 teams (seeded in 361 s)
- **Machine:** 2 CPU cores, 8 GB RAM, local PostgreSQL 16, Node 22, `--max-old-space-size=4096`
- **Database client:** Prisma 6.19.3 with `engineType="client"` and `@prisma/adapter-pg`, not the native engine used
  in the app, so timings may differ there
- **Storage:** upload replaced by a local file copy. Supabase was not involved.

## Results

| Metric | CSV | XLSX |
| :--- | ---: | ---: |
| Job status / attempts | done / 1 | done / 1 |
| Export time | 612 s (10.2 min) | 760 s (12.7 min) |
| Rows per second | 8,168 | 6,583 |
| File size | 2,678 MB | 1,240 MB |
| Peak process memory (RSS) | 633 MB | 1,236 MB |
| Oldest job lock seen | 60 s | 60 s |

## What was checked

- CSV: 5,000,001 lines (header plus 5,000,000 rows).
- XLSX: the zip integrity test passed. Rows per worksheet were **not** counted, and the file was not opened in Excel.
  Sheet rollover is covered at small size by `apps/api/src/jobs/export-scale.spec.ts`.
- The job lock was renewed during both runs. Neither run reached the 15-minute stale timeout, so that limit was not
  exercised at full length.

## Not covered

- **Upload.** Both files are far above the 50 MB per-file limit of the Supabase free tier.
- **Hosting.** The export worker must run as its own process; it does not run on Vercel.
- **Load.** One export at a time, with no other traffic on the database.
- **Data.** Seeded rows are uniform and have no extra form answers.

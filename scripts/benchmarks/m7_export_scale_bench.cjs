#!/usr/bin/env node
/**
 * M7 export proof at any size, through the real ExportJobService (claim -> stream -> "upload").
 * Local, EMPTY database only: create one with scripts/local-test-db.sh, then build the API.
 *
 *   BENCH_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/grs_bench \
 *   BENCH_ROWS=5000000 BENCH_FORMAT=csv node scripts/benchmarks/m7_export_scale_bench.cjs
 *
 * BENCH_FORMAT   csv | xlsx
 * BENCH_OUT      where to keep the generated file (default: OS temp dir)
 * BENCH_PG_ADAPTER=1   only for a Prisma client generated with engineType="client"
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const fromApi = (name) =>
  require(require.resolve(name, { paths: [path.join(__dirname, '../../apps/api')] }));
const { PrismaClient } = fromApi('@prisma/client');
const dist = path.join(__dirname, '../../apps/api/dist/src');
const { ExportJobService } = require(path.join(dist, 'jobs/export-job.service.js'));
const { UserRole } = require(path.join(dist, 'common/scope/scope.types.js'));

const URL_ =
  process.env.BENCH_DATABASE_URL ||
  'postgresql://postgres:postgres@127.0.0.1:5432/grs_bench';
const ROWS = Number(process.env.BENCH_ROWS || 5_000_000);
const FORMAT = process.env.BENCH_FORMAT === 'xlsx' ? 'xlsx' : 'csv';
const OUT = process.env.BENCH_OUT || path.join(os.tmpdir(), `grs-bench.${FORMAT}`);

function client() {
  if (process.env.BENCH_PG_ADAPTER === '1') {
    const { PrismaPg } = fromApi('@prisma/adapter-pg');
    return new PrismaClient({ adapter: new PrismaPg({ connectionString: URL_ }) });
  }
  return new PrismaClient({ datasources: { db: { url: URL_ } } });
}

async function seed(prisma, clients) {
  const households = Math.ceil(clients / 4);
  console.log(`[bench] Seeding ${households} households and ${households * 4} clients...`);
  const t0 = Date.now();

  const districtId = crypto.randomUUID();
  const profileId = crypto.randomUUID();

  await prisma.$executeRawUnsafe(
    `INSERT INTO districts (id, name_en, name_si, name_ta) VALUES ($1::uuid, 'Kandy', 'මහනුවර', 'கண்டி')`,
    districtId,
  );

  const dsIds = [crypto.randomUUID(), crypto.randomUUID()];
  for (let i = 0; i < dsIds.length; i++) {
    await prisma.$executeRawUnsafe(
      `INSERT INTO divisional_secretariats (id, district_id, name_en, name_si, name_ta, sdo_name)
       VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6)`,
      dsIds[i],
      districtId,
      `Kandy DS ${i + 1}`,
      `මහනුවර ${i + 1}`,
      `கண்டி ${i + 1}`,
      `SDO ${i + 1}`,
    );
  }

  const gnIds = [];
  for (let i = 0; i < 10; i++) {
    const gnId = crypto.randomUUID();
    gnIds.push(gnId);
    await prisma.$executeRawUnsafe(
      `INSERT INTO gn_divisions (id, ds_id, gn_number, gn_name, secretary_name, secretary_contact)
       VALUES ($1::uuid, $2::uuid, $3, $4, $5, '0771234567')`,
      gnId,
      dsIds[i % 2],
      `K${100 + i}`,
      `GN Division ${i + 1}`,
      `Secretary ${i + 1}`,
    );
  }

  const teamIds = [];
  for (let i = 0; i < 40; i++) {
    const teamId = crypto.randomUUID();
    teamIds.push(teamId);
    await prisma.$executeRawUnsafe(
      `INSERT INTO teams (id, gn_id, team_no) VALUES ($1::uuid, $2::uuid, $3)`,
      teamId,
      gnIds[i % 10],
      Math.floor(i / 10) + 1,
    );
  }

  await prisma.$executeRawUnsafe(
    `INSERT INTO profiles (id, user_code, password_hash, role, full_name, preferred_language, district_id)
     VALUES ($1::uuid, 'GRS0000000001', 'bench-hash', 'super_admin', 'Bench Super Admin', 'si', $2::uuid)`,
    profileId,
    districtId,
  );

  // Set-based SQL seed: households
  await prisma.$executeRawUnsafe(
    `
    WITH gn_arr AS (SELECT ARRAY(SELECT id FROM gn_divisions ORDER BY gn_number) AS gids),
         tm_arr AS (SELECT ARRAY(SELECT id FROM teams ORDER BY id) AS tids),
         ds_arr AS (SELECT ARRAY(SELECT id FROM divisional_secretariats ORDER BY name_en) AS dids)
    INSERT INTO households (
      id, gn_id, team_id, district_id, ds_id, serial_no, house_no, house_no_norm,
      house_leader_name, address, village_name, is_epf, is_aswesuma, target_female, target_male, created_by
    )
    SELECT
      gen_random_uuid(),
      gn_arr.gids[1 + (gs % 10)],
      tm_arr.tids[1 + (gs % 40)],
      $1::uuid,
      ds_arr.dids[1 + (gs % 2)],
      gs,
      'H-' || gs,
      'h-' || gs,
      CASE WHEN gs = 1 THEN '=SUM(1+1)' ELSE 'ශ්‍රී ලංකා ගෘහ මූලික ' || gs END,
      'No ' || gs || ', Main Road',
      'Kandy Village ' || (gs % 50),
      (gs % 3 = 0),
      (gs % 5 = 0),
      1,
      1,
      $2::uuid
    FROM generate_series(1, ${households}) AS gs, gn_arr, tm_arr, ds_arr
    `,
    districtId,
    profileId,
  );

  // Set-based SQL seed: 4 clients per household
  await prisma.$executeRawUnsafe(
    `
    INSERT INTO clients (
      id, household_id, district_id, ds_id, gn_id, team_id,
      name, name_norm, age, gender, address,
      phone_raw, phone_e164,
      highest_education, highest_vocational, interested_vocational_stream, interested_job,
      is_epf, future_hopes, info_provided_by, consent_given,
      collected_by, collected_at, client_updated_at, content_hash, created_at, created_by
    )
    SELECT
      gen_random_uuid(),
      h.id,
      h.district_id,
      h.ds_id,
      h.gn_id,
      h.team_id,
      CASE WHEN rep = 1 AND h.serial_no = 1 THEN '@CMD|evil' ELSE 'සඳුනි தமிழ் ' || h.serial_no || '-' || rep END,
      'client ' || h.serial_no || ' ' || rep,
      18 + ((h.serial_no + rep) % 30),
      CASE WHEN (rep % 2) = 0 THEN 'F'::gender ELSE 'M'::gender END,
      h.address,
      '0771234567',
      '+94771234567',
      'al',
      'nvq_3',
      'ict',
      'software_dev',
      (rep = 1),
      ARRAY['vocational_training', 'employment_local'],
      'self'::info_provided_by,
      true,
      $1::uuid,
      NOW() - ((h.serial_no * 4 + rep) * INTERVAL '1 second'),
      NOW(),
      md5(h.id::text || '-' || rep),
      NOW() - (((${households} * 4 + 5) - (h.serial_no * 4 + rep)) * INTERVAL '1 millisecond'),
      $1::uuid
    FROM households h
    CROSS JOIN generate_series(1, 4) AS rep
    `,
    profileId,
  );

  console.log(`[bench] Seeded in ${((Date.now() - t0) / 1000).toFixed(2)}s`);
  return { districtId, profileId };
}

async function main() {
  const host = new URL(URL_).hostname;
  if (host !== '127.0.0.1' && host !== 'localhost') {
    throw new Error(`Refusing to seed a non-local database: ${host}`);
  }
  process.env.DATABASE_URL = process.env.DIRECT_URL = URL_;
  const prisma = client();
  try {
    let profileId;
    if ((await prisma.client.findFirst({ select: { id: true } })) === null) {
      ({ profileId } = await seed(prisma, ROWS));
      await prisma.$executeRawUnsafe('ANALYZE');
    } else {
      profileId = (await prisma.profile.findFirstOrThrow({ where: { userCode: 'GRS0000000001' } })).id;
      console.log('[bench] Reusing the data already seeded');
    }
    const total = await prisma.client.count();

    let bytes = 0;
    const storage = {
      isConfigured: () => true,
      uploadFromFile: async (objectPath, local) => {
        bytes = (await fs.promises.stat(local)).size;
        await fs.promises.copyFile(local, OUT);
        return { path: objectPath, byteLength: bytes };
      },
      createSignedUrl: async () => ({ signedUrl: 'https://mock.local/x', expiresInSeconds: 900 }),
      deleteObject: async () => undefined,
    };
    const service = new ExportJobService(prisma, storage, undefined);
    const queued = await service.createExportForCaller(
      { userId: profileId, role: UserRole.super_admin },
      {
        kind: 'clients', reason: 'Export benchmark run',
        format: FORMAT, lang: 'si', async: true
      },
    );
    // Exports only run once somebody else approves them.
    const approver = await prisma.profile.upsert({
      where: { userCode: 'GRS9999999999' },
      update: {},
      create: { userCode: 'GRS9999999999', passwordHash: 'bench-not-for-login', role: UserRole.super_admin, fullName: 'Benchmark Approver' },
    });
    await service.approveExport({ userId: approver.id, role: UserRole.super_admin }, queued.id);


    let peakRss = 0;
    let maxLockAgeSec = 0;
    const watch = setInterval(async () => {
      peakRss = Math.max(peakRss, process.memoryUsage().rss);
      const job = await prisma.exportJob.findUnique({ where: { id: queued.id } }).catch(() => null);
      if (job && job.status === 'running' && job.lockedAt) {
        maxLockAgeSec = Math.max(maxLockAgeSec, (Date.now() - job.lockedAt.getTime()) / 1000);
      }
    }, 1000);

    const started = Date.now();
    await service.claimAndProcessNextJob(queued.id);
    const seconds = (Date.now() - started) / 1000;
    clearInterval(watch);

    const job = await prisma.exportJob.findUniqueOrThrow({ where: { id: queued.id } });
    console.log(
      JSON.stringify(
        {
          format: FORMAT,
          rowsInDatabase: total,
          status: job.status,
          error: job.error,
          attempts: job.attempts,
          seconds: Math.round(seconds),
          rowsPerSecond: Math.round(total / seconds),
          fileSizeMB: Math.round(bytes / 1048576),
          peakRssMB: Math.round(peakRss / 1048576),
          oldestLockAgeSeconds: Math.round(maxLockAgeSec),
          file: OUT,
        },
        null,
        2,
      ),
    );
    if (job.status !== 'done') process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('Benchmark failed:', err);
  process.exit(1);
});

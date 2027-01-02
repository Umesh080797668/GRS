import { Prisma, PrismaClient, UserRole } from '@prisma/client';
import * as crypto from 'crypto';
import { CredentialService } from '../auth/credential.service';
import { runInEnvironment, SHARED_ENVIRONMENT } from '../common/env/app-env';
import {
  assertTrainingDatabase,
  ENVIRONMENT_KEY,
  isTrainingOpen,
  TRAINING_MARKER,
  TrainingWindow,
} from '../common/env/training-database';
import { CANONICAL_LOOKUPS } from '../lookups/lookup.data';

const ROLES: UserRole[] = [
  'super_admin',
  'admin',
  'cg',
  'dc',
  'sda',
  'cdc_secretary',
  'team_member',
];
const HOUSEHOLDS = 100;
/** The tables that record who did what. They are copied to the archive before every wipe. */
const AUDIT_TABLES = [
  'account_audit',
  'client_audit',
  'access_log',
  'audit_ledger',
];

export interface TrainingAccount {
  userCode: string;
  role: UserRole;
}

/** training_archive is outside "public", so wipe() leaves it alone. */
async function archiveAudit(tx: Prisma.TransactionClient): Promise<void> {
  for (const table of AUDIT_TABLES) {
    await tx.$executeRawUnsafe(
      `INSERT INTO training_archive.audit (source_table, entry)
       SELECT '${table}', to_jsonb(t) FROM public."${table}" t`,
    );
  }
}

async function wipe(tx: Prisma.TransactionClient): Promise<void> {
  // training_migrations records what setup-training-database.sh has applied, so it is kept.
  const tables = await tx.$queryRaw<{ tablename: string }[]>`
    SELECT tablename::text AS tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename NOT IN ('training_migrations', '_prisma_migrations')`;
  const list = tables
    .map((t) => `"public"."${t.tablename.replace(/"/g, '""')}"`)
    .join(', ');
  // The audit ledger forbids TRUNCATE. Lifted only inside this transaction, on a database proven to be training.
  await tx.$executeRawUnsafe(
    'ALTER TABLE "public"."audit_ledger" DISABLE TRIGGER grs_ledger_no_truncate',
  );
  await tx.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
  await tx.$executeRawUnsafe(
    'ALTER TABLE "public"."audit_ledger" ENABLE TRIGGER grs_ledger_no_truncate',
  );
}

async function seed(
  tx: Prisma.TransactionClient,
  passwordHash: string,
): Promise<TrainingAccount[]> {
  await tx.lookupValue.createMany({
    data: CANONICAL_LOOKUPS.map((l) => ({
      category: l.category,
      code: l.code,
      labelEn: l.labelEn,
      labelSi: l.labelSi,
      labelTa: l.labelTa,
      sort: l.sort,
      isActive: l.isActive ?? true,
    })),
  });

  const district = await tx.district.create({
    data: {
      nameEn: 'Training District',
      nameSi: 'පුහුණු දිස්ත්‍රික්කය',
      nameTa: 'பயிற்சி மாவட்டம்',
    },
  });
  const ds = await tx.divisionalSecretariat.create({
    data: {
      districtId: district.id,
      nameEn: 'Training Division',
      nameSi: 'පුහුණු කොට්ඨාසය',
      nameTa: 'பயிற்சிப் பிரிவு',
    },
  });
  const gn = await tx.gnDivision.create({
    data: {
      dsId: ds.id,
      gnNumber: 'T-001',
      gnName: 'Training GN',
      nextSerial: HOUSEHOLDS + 1,
    },
  });
  const team = await tx.team.create({ data: { gnId: gn.id, teamNo: 1 } });

  const ids = new Map<UserRole, string>();
  const accounts: TrainingAccount[] = [];
  for (const [i, role] of ROLES.entries()) {
    const userCode = `GRS000000000${i + 1}`;
    const field = role === 'cdc_secretary' || role === 'team_member';
    const area = {
      districtId: field || role === 'dc' || role === 'sda' ? district.id : null,
      dsId: field || role === 'sda' ? ds.id : null,
      gnId: field ? gn.id : null,
      teamId: field ? team.id : null,
    };
    const profile = await tx.profile.create({
      data: {
        userCode,
        role,
        fullName: `Training ${role.replace(/_/g, ' ')}`,
        passwordHash,
        mustChangePassword: false,
        passwordChangedAt: new Date(),
        createdBy: ids.get('super_admin') ?? null,
        ...area,
      },
    });
    ids.set(role, profile.id);
    accounts.push({ userCode, role });
    if (area.districtId) {
      await tx.accountAssignment.create({
        data: {
          profileId: profile.id,
          assignedBy: ids.get('super_admin')!,
          ...area,
        },
      });
    }
    // profile_assignments allows one active row per GN division: the secretary's.
    if (role === 'cdc_secretary') {
      await tx.profileAssignment.create({
        data: { profileId: profile.id, gnId: gn.id, teamId: team.id },
      });
    }
  }
  const secretary = ids.get('cdc_secretary')!;
  const member = ids.get('team_member')!;
  await tx.gnDivision.update({
    where: { id: gn.id },
    data: { cdcSecretaryId: secretary },
  });
  await tx.team.update({
    where: { id: team.id },
    data: { leaderId: secretary, statsDirtyAt: new Date() },
  });

  const area = {
    gnId: gn.id,
    dsId: ds.id,
    districtId: district.id,
    teamId: team.id,
  };
  for (let n = 1; n <= HOUSEHOLDS; n++) {
    const household = await tx.household.create({
      data: {
        ...area,
        serialNo: n,
        houseNo: `T/${n}`,
        houseNoNorm: `t/${n}`,
        houseLeaderName: `Training Householder ${n}`,
        address: `${n} Practice Road`,
        createdBy: secretary,
      },
    });
    // Half the houses already hold a person, so there is something to look at and something left to enter.
    if (n > HOUSEHOLDS / 2) continue;
    const name = `Training Person ${n}`;
    const now = new Date();
    await tx.client.create({
      data: {
        ...area,
        householdId: household.id,
        name,
        nameNorm: name.toLowerCase(),
        age: 18 + ((n * 7) % 70),
        gender: n % 2 ? 'F' : 'M',
        infoProvidedBy: 'self',
        consentGiven: true,
        consentAt: now,
        consentVersion: 'consent.v1',
        collectedBy: member,
        collectedAt: now,
        clientUpdatedAt: now,
        createdBy: member,
        contentHash: crypto.createHash('sha256').update(name).digest('hex'),
      },
    });
  }
  // pg_cron may not run on a training database, so the totals are built once here.
  await tx.$executeRaw`SELECT refresh_dirty_team_stats()`;
  return accounts;
}

export type TrainingAction = 'provision' | 'reset' | 'cleanup';

/**
 * What the daily job should do. Inside the window the database is filled, then reset each night; outside it, any
 * practice data is removed.
 */
export function plannedAction(
  window: TrainingWindow,
  hasData: boolean,
  nightlyReset: boolean,
  now = new Date(),
): TrainingAction | null {
  if (!isTrainingOpen(window, now)) return hasData ? 'cleanup' : null;
  if (!hasData) return 'provision';
  return nightlyReset ? 'reset' : null;
}

/** Filled means it holds practice accounts. `prisma` must be connected to the training database. */
export async function hasTrainingData(prisma: PrismaClient): Promise<boolean> {
  await assertTrainingDatabase(prisma);
  return (await prisma.profile.count()) > 0;
}

/**
 * Archives the audit logs, wipes the training database and, unless this is a cleanup, fills it again.
 * `archiveFrom` drops archived entries older than that moment (the previous year's training).
 */
export async function runTraining(
  prisma: PrismaClient,
  action: TrainingAction,
  password: string,
  archiveFrom?: Date,
): Promise<TrainingAccount[]> {
  if (action !== 'cleanup' && password.length < 12)
    throw new Error('TRAINING_PASSWORD must be at least 12 characters');
  await assertTrainingDatabase(prisma);
  const passwordHash =
    action === 'cleanup'
      ? ''
      : await new CredentialService().hashUserPassword(password);
  // One transaction: a run that fails leaves the previous data and archive in place.
  return runInEnvironment(SHARED_ENVIRONMENT, () =>
    prisma.$transaction(
      async (tx) => {
        if (archiveFrom) {
          await tx.$executeRaw`DELETE FROM training_archive.audit WHERE archived_at < ${archiveFrom}`;
        }
        await archiveAudit(tx);
        await wipe(tx);
        await tx.appSetting.create({
          data: { key: ENVIRONMENT_KEY, value: TRAINING_MARKER },
        });
        return action === 'cleanup' ? [] : seed(tx, passwordHash);
      },
      { maxWait: 30_000, timeout: 300_000 },
    ),
  );
}

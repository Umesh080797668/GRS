/**
 * Wipes training databases and fills them with invented data (docs/runbooks/training-mode.md).
 *
 *   TRAINING_DATABASE_URLS=... TRAINING_PASSWORD=... pnpm --filter api training:reset [environment ...]
 *
 * With no environment named, every configured one is reset.
 */
import { PrismaClient } from '@prisma/client';
import * as dotenv from 'dotenv';
import { trainingDatabases } from '../common/env/training-database';
import { runTrainingReset } from './training-reset';

dotenv.config();

async function main(): Promise<void> {
  const databases = trainingDatabases();
  const names = process.argv.slice(2).filter((a) => a !== '--');
  const targets = names.length ? names : [...databases.keys()];
  if (!targets.length) throw new Error('Set TRAINING_DATABASE_URLS');
  for (const name of targets) {
    const url = databases.get(name);
    if (!url)
      throw new Error(
        `No training environment "${name}" in TRAINING_DATABASE_URLS`,
      );
    const prisma = new PrismaClient({ datasources: { db: { url } } });
    try {
      const accounts = await runTrainingReset(
        prisma,
        name,
        process.env.TRAINING_PASSWORD || '',
      );
      console.log(
        `Training environment "${name}" reset. Sign in with TRAINING_PASSWORD and one of:`,
      );
      for (const a of accounts) console.log(`  ${a.userCode}  ${a.role}`);
    } finally {
      await prisma.$disconnect();
    }
  }
}

main().catch((err: Error) => {
  console.error(err.message);
  process.exit(1);
});

/**
 * Wipes the training schema and fills it with invented data (docs/runbooks/training-mode.md).
 *
 *   TRAINING_DATABASE_URL=... TRAINING_PASSWORD=... pnpm --filter api training:reset
 */
import { PrismaClient } from '@prisma/client';
import * as dotenv from 'dotenv';
import { trainingDatabaseUrl } from '../common/env/training-database';
import { runTrainingReset } from './training-reset';

dotenv.config();

async function main(): Promise<void> {
  const url = trainingDatabaseUrl();
  if (!url) throw new Error('Set TRAINING_DATABASE_URL');
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  try {
    const accounts = await runTrainingReset(
      prisma,
      process.env.TRAINING_PASSWORD || '',
    );
    console.log(
      'Training data reset. Sign in with "Training mode" on, TRAINING_PASSWORD and one of:',
    );
    for (const a of accounts) console.log(`  ${a.userCode}  ${a.role}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: Error) => {
  console.error(err.message);
  process.exit(1);
});

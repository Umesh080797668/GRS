/**
 * Wipes a TRAINING database and fills it with invented data (docs/runbooks/training-mode.md).
 *
 *   APP_ENV=training DIRECT_URL=... TRAINING_PASSWORD=... pnpm --filter api training:reset
 *   ... first run on a new, empty database:  pnpm --filter api training:reset --init=<database name>
 */
import { PrismaClient } from '@prisma/client';
import * as dotenv from 'dotenv';
import { runTrainingReset } from './training-reset';

dotenv.config();

async function main(): Promise<void> {
  const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
  if (!url) throw new Error('Set DIRECT_URL to the training database');
  const init = process.argv
    .find((a) => a.startsWith('--init='))
    ?.slice('--init='.length);
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  try {
    const accounts = await runTrainingReset(prisma, {
      password: process.env.TRAINING_PASSWORD || '',
      init,
    });
    console.log(
      'Training database reset. Sign in with TRAINING_PASSWORD and one of:',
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

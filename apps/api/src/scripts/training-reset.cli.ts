/**
 * Provisions, resets and cleans up the shared training database (docs/runbooks/training-mode.md).
 *
 *   TRAINING_DATABASE_URL=... TRAINING_PASSWORD=... pnpm --filter api training <auto|provision|reset|cleanup>
 *
 * "auto" is what the daily job runs: it picks the action from TRAINING_STARTS_ON and TRAINING_ENDS_ON.
 * The schema is built first, by scripts/setup-training-database.sh.
 */
import { PrismaClient } from '@prisma/client';
import * as dotenv from 'dotenv';
import {
  trainingDatabaseUrl,
  trainingWindow,
} from '../common/env/training-database';
import {
  hasTrainingData,
  plannedAction,
  runTraining,
  TrainingAction,
} from './training-reset';

dotenv.config();

const ACTIONS = ['auto', 'provision', 'reset', 'cleanup'];

async function main(): Promise<void> {
  const requested = process.argv.slice(2).filter((a) => a !== '--')[0];
  if (!ACTIONS.includes(requested))
    throw new Error(`Name an action: ${ACTIONS.join(', ')}`);
  const url = trainingDatabaseUrl();
  if (!url) throw new Error('Set TRAINING_DATABASE_URL');
  const window = trainingWindow();
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  try {
    const hasData = await hasTrainingData(prisma);
    let action: TrainingAction | null;
    if (requested === 'auto') {
      if (!window)
        throw new Error('Set TRAINING_STARTS_ON and TRAINING_ENDS_ON');
      action = plannedAction(
        window,
        hasData,
        process.env.TRAINING_NIGHTLY_RESET !== 'false',
      );
    } else {
      action = requested as TrainingAction;
      if (action === 'provision' && hasData) action = null;
    }
    if (!action) {
      console.log('Nothing to do.');
      return;
    }
    const accounts = await runTraining(
      prisma,
      action,
      process.env.TRAINING_PASSWORD || '',
      // Starting a new training: last year's archived audit entries are no longer kept.
      action === 'provision' && window
        ? new Date(`${window.startsOn}T00:00:00+05:30`)
        : undefined,
    );
    console.log(`Training database: ${action} done.`);
    for (const a of accounts) console.log(`  ${a.userCode}  ${a.role}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: Error) => {
  console.error(err.message);
  process.exit(1);
});

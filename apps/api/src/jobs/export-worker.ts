process.env.TZ = 'Asia/Colombo';

import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { AppModule } from '../app.module';
import { ExportJobService } from './export-job.service';

/**
 * Standalone long-running export worker per Spike S7.
 * Claims queued export jobs, streams Excel/CSV rows using keyset cursors into temp files,
 * and uploads them to private Supabase Storage without holding HTTP connections open.
 *
 * Only approved jobs are claimed.
 *
 * Usage:
 *   node dist/src/jobs/export-worker.js [--job-id=<uuid>] [--max-jobs=<n>] [--poll=<seconds>]
 *
 * Without --poll it drains the queue once and exits (for cron). With --poll it keeps checking until stopped.
 */
async function main() {
  const logger = new Logger('ExportWorker');
  const args = process.argv.slice(2);
  const jobIdArg = args
    .find((a) => a.startsWith('--job-id='))
    ?.split('=')[1]
    ?.trim();
  const maxJobsArg = Number(
    args.find((a) => a.startsWith('--max-jobs='))?.split('=')[1] || 20,
  );
  const maxJobs =
    Number.isFinite(maxJobsArg) && maxJobsArg > 0 ? Math.floor(maxJobsArg) : 20;

  const pollSeconds = Number(
    args.find((a) => a.startsWith('--poll='))?.split('=')[1] || 0,
  );

  let stopping = false;
  let wake: () => void = () => undefined;
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      stopping = true;
      wake();
    });
  }

  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['log', 'warn', 'error'],
  });

  try {
    const exportJobService = app.get(ExportJobService);

    if (jobIdArg) {
      const ok = await exportJobService.claimAndProcessNextJob(jobIdArg);
      logger.log(`ExportWorker completed: processedJobs=${ok ? 1 : 0}`);
      return;
    }

    do {
      let processed = 0;
      try {
        while (!stopping && processed < maxJobs) {
          if (!(await exportJobService.claimAndProcessNextJob())) break;
          processed += 1;
        }
      } catch (err) {
        // A polling worker survives a database blip; a one-off run reports it.
        if (!(pollSeconds > 0)) throw err;
        logger.error(`Poll failed: ${err instanceof Error ? err.message : 'unknown'}`);
      }
      if (processed > 0) logger.log(`ExportWorker: processedJobs=${processed}`);
      if (pollSeconds > 0 && !stopping) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, pollSeconds * 1000);
          wake = () => {
            clearTimeout(timer);
            resolve();
          };
        });
      }
    } while (pollSeconds > 0 && !stopping);
  } finally {
    await app.close();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('ExportWorker failed:', err);
    process.exit(1);
  });
}

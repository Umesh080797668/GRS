import { NestFactory } from '@nestjs/core';
import { AppModule } from '../../apps/api/src/app.module';
import { AppService } from '../../apps/api/src/app.service';

// No cold-start target is set in the docs; override with S1_COLD_START_LIMIT_MS.
const COLD_START_LIMIT_MS = Number(process.env.S1_COLD_START_LIMIT_MS) || 5000;

async function runSpikeS1() {
  console.log('====================================================');
  console.log(' Spike S1: NestJS + Prisma Cold Start & 4.5MB Payload');
  console.log('====================================================\n');

  // 1. Measure Cold Start Time
  const t0 = performance.now();
  const app = await NestFactory.create(AppModule, { logger: false });
  const coldStartMs = Math.round(performance.now() - t0);
  console.log(`[1] NestJS Bootstrap Cold-Start Time: ${coldStartMs} ms`);

  // 2. Measure /health DB Round-Trip
  const appService = app.get(AppService);
  const health = await appService.checkHealth();
  console.log(`[2] /health Database Status: ${health.database.status} (latency: ${health.database.latencyMs} ms)`);
  console.log(`    Memory: RSS=${health.memory.rssMb} MB, HeapUsed=${health.memory.heapUsedMb} MB`);

  // 3. Test 4.5 MB Payload Handling
  console.log('\n[3] Generating 4.5 MB Payload Test...');
  const targetBytes = 4.5 * 1024 * 1024; // 4.5 MB
  const chunkSize = 1024;
  const repeatCount = Math.floor(targetBytes / chunkSize);
  const largeObject = {
    records: Array.from({ length: repeatCount }, (_, i) => ({
      id: `synthetic-${i}`,
      data: 'A'.repeat(chunkSize - 40),
    })),
  };

  const payloadString = JSON.stringify(largeObject);
  const actualBytes = Buffer.byteLength(payloadString, 'utf8');
  console.log(`    Generated payload size: ${(actualBytes / 1024 / 1024).toFixed(2)} MB (${actualBytes} bytes)`);

  const memBefore = process.memoryUsage().heapUsed;
  const parseStart = performance.now();
  const parsed = JSON.parse(payloadString);
  const parseTimeMs = Math.round(performance.now() - parseStart);
  const memAfter = process.memoryUsage().heapUsed;
  const heapDeltaMb = Math.round(((memAfter - memBefore) / 1024 / 1024) * 10) / 10;

  console.log(`    Parsing 4.5 MB payload took: ${parseTimeMs} ms (Heap delta: +${heapDeltaMb} MB)`);
  console.log(`    Records parsed successfully: ${parsed.records.length}`);

  await app.close();

  const failures: string[] = [];
  if (coldStartMs > COLD_START_LIMIT_MS) {
    failures.push(`cold start ${coldStartMs} ms is over the ${COLD_START_LIMIT_MS} ms limit`);
  }
  if (health.database.status !== 'up') {
    failures.push('database is down');
  }
  if (parsed.records.length !== repeatCount) {
    failures.push(`parsed ${parsed.records.length} of ${repeatCount} records`);
  }

  console.log('\n====================================================');
  if (failures.length > 0) {
    console.log(` Spike S1 FAILED: ${failures.join('; ')}.`);
    process.exitCode = 1;
  } else {
    console.log(` Spike S1 PASSED: Cold start within ${COLD_START_LIMIT_MS} ms, database up, 4.5MB handled.`);
  }
  console.log('====================================================');
}

runSpikeS1().catch((err) => {
  console.error('Spike S1 Failed:', err);
  process.exit(1);
});

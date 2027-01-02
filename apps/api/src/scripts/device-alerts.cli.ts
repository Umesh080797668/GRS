/**
 * Sends the device fleet alerts once (silent, stuck and outdated phones), for an external cron.
 *
 *   DEVICE_ALERTS_ENABLED=true DATABASE_URL=... SMTP_URL=... pnpm --filter api device-alerts
 */
import * as dotenv from 'dotenv';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { RateLimitService } from '../config/rate-limit.service';
import { EmailService } from '../email/email.service';
import { DeviceHealthService } from '../auth/device-health.service';
import { DeviceAlertService } from '../jobs/device-alert.service';

dotenv.config();

async function main(): Promise<void> {
  if (process.env.DEVICE_ALERTS_ENABLED !== 'true') {
    console.log('DEVICE_ALERTS_ENABLED is not true. Nothing to do.');
    return;
  }
  if (!process.env.SMTP_URL && !process.env.SMTP_HOST)
    throw new Error('Set SMTP_URL or SMTP_HOST');
  const prisma = new PrismaService();
  try {
    const alerts = new DeviceAlertService(
      prisma,
      new RateLimitService(prisma),
      new EmailService(prisma, new ConfigService()),
      new DeviceHealthService(prisma),
    );
    console.log(`Device alerts: ${await alerts.runIfDue()} area(s) alerted.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: Error) => {
  console.error(err.message);
  process.exit(1);
});

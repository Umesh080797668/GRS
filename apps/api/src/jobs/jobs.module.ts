import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AuthModule } from '../auth/auth.module';
import { LookupModule } from '../lookups/lookup.module';
import { PrismaModule } from '../prisma/prisma.module';
import { ExportJobService } from './export-job.service';
import { ExportStorageService } from './export-storage.service';
import { ExportController } from './export.controller';
import { StatsRefreshService } from './stats-refresh.service';
import { MaintenanceService } from './maintenance.service';
import { EmailModule } from '../email/email.module';
import { DailyReportService } from './daily-report.service';
import { DeviceAlertService } from './device-alert.service';
import { AppConfigModule } from '../config/app-config.module';
import { FormModule } from '../forms/form.module';

@Module({
  imports: [
    PrismaModule,
    ConfigModule,
    AuthModule,
    LookupModule,
    AppConfigModule,
    EmailModule,
    FormModule,
  ],
  controllers: [ExportController],
  providers: [
    StatsRefreshService,
    ExportStorageService,
    ExportJobService,
    MaintenanceService,
    DailyReportService,
    DeviceAlertService,
  ],
  exports: [
    StatsRefreshService,
    ExportStorageService,
    ExportJobService,
    MaintenanceService,
  ],
})
export class JobsModule { }

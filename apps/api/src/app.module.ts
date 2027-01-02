import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaModule } from './prisma/prisma.module';
import { ScopeModule } from './common/scope/scope.module';
import { AuthModule } from './auth/auth.module';
import { AccountModule } from './accounts/account.module';
import { LookupModule } from './lookups/lookup.module';
import { AreaModule } from './areas/area.module';
import { AppConfigModule } from './config/app-config.module';
import { EmailModule } from './email/email.module';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { VersionGateGuard } from './config/version-gate.guard';
import { ActivityInterceptor } from './auth/activity.interceptor';
import { ReleasesModule } from './releases/releases.module';
import { JobsModule } from './jobs/jobs.module';
import { MaintenanceInterceptor } from './jobs/maintenance.interceptor';
import { SyncModule } from './sync/sync.module';
import { HouseholdModule } from './households/household.module';
import { ClientModule } from './clients/client.module';
import { StatsModule } from './stats/stats.module';
import { ImportModule } from './imports/import.module';
import { DuplicatesModule } from './duplicates/duplicates.module';
import { BackCheckModule } from './back-checks/back-check.module';
import { FormModule } from './forms/form.module';
import { AnnouncementModule } from './announcements/announcement.module';
import { VisitModule } from './visits/visit.module';
import { SdaModule } from './sda/sda.module';
import { SecurityModule } from './common/security/security.module';
import { RateLimitGuard } from './common/security/rate-limit.guard';
import { PrivacyModule } from './privacy/privacy.module';
import { MetricsController } from './common/observability/metrics.controller';
import { IdempotencyInterceptor } from './common/idempotency/idempotency.interceptor';
import { CacheModule } from './common/cache/cache.module';
import { CacheAdminModule } from './common/cache/cache.controller';
import { AuditModule } from './audit/audit.module';
import { EnvironmentCheckService } from './common/env/environment-check.service';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env.local', '.env'],
    }),
    PrismaModule,
    CacheModule,
    CacheAdminModule,
    AuditModule,
    SecurityModule,
    PrivacyModule,
    ScopeModule,
    AuthModule,
    AccountModule,
    LookupModule,
    AreaModule,
    AppConfigModule,
    EmailModule,
    JobsModule,
    ReleasesModule,
    SyncModule,
    HouseholdModule,
    ClientModule,
    StatsModule,
    ImportModule,
    DuplicatesModule,
    SdaModule,
    BackCheckModule,
    AnnouncementModule,
    VisitModule,
    FormModule,
  ],
  controllers: [AppController, MetricsController],
  providers: [
    AppService,
    EnvironmentCheckService,
    {
      provide: APP_GUARD,
      useClass: RateLimitGuard,
    },
    {
      provide: APP_GUARD,
      useClass: VersionGateGuard,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: ActivityInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: IdempotencyInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: MaintenanceInterceptor,
    },
  ],
})
export class AppModule { }

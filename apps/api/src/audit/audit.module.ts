import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AuthModule } from '../auth/auth.module';
import { ActionLogInterceptor } from './action-log.interceptor';
import { AuditController } from './audit.controller';
import { AuditFeedService } from './audit-feed.service';

@Module({
  imports: [AuthModule],
  controllers: [AuditController],
  providers: [AuditFeedService, { provide: APP_INTERCEPTOR, useClass: ActionLogInterceptor }],
})
export class AuditModule { }

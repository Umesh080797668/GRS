import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { ScopeModule } from '../common/scope/scope.module';
import { BackCheckController } from './back-check.controller';
import { BackCheckService } from './back-check.service';

@Module({
  imports: [PrismaModule, ScopeModule],
  controllers: [BackCheckController],
  providers: [BackCheckService],
})
export class BackCheckModule {}

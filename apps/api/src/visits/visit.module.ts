import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { ScopeModule } from '../common/scope/scope.module';
import { VisitController } from './visit.controller';
import { VisitService } from './visit.service';

@Module({
  imports: [PrismaModule, ScopeModule],
  controllers: [VisitController],
  providers: [VisitService],
})
export class VisitModule { }

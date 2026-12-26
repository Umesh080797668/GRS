import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { SdaExtraService } from './sda-extra.service';
import { SdaController } from './sda.controller';
import { SdaContextService } from './sda-context.service';
import { SdaPethikadaService } from './sda-pethikada.service';
import { SdaPlanService } from './sda-plan.service';
import { SdaEntriesService } from './sda-entries.service';
import { SdaReportController } from './sda-report.controller';
import { SdaReportService } from './sda-report.service';
import { SdaAdminController } from './sda-admin.controller';
import { SdaAdminService } from './sda-admin.service';

@Module({
  imports: [PrismaModule],
  controllers: [SdaController, SdaReportController, SdaAdminController],
  providers: [
    SdaContextService,
    SdaExtraService,
    SdaPethikadaService,
    SdaPlanService,
    SdaEntriesService,
    SdaReportService,
    SdaAdminService,
  ],
})
export class SdaModule { }
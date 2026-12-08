import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { SdaController } from './sda.controller';
import { SdaContextService } from './sda-context.service';
import { SdaPethikadaService } from './sda-pethikada.service';
import { SdaPlanService } from './sda-plan.service';
import { SdaEntriesService } from './sda-entries.service';

@Module({
  imports: [PrismaModule],
  controllers: [SdaController],
  providers: [
    SdaContextService,
    SdaPethikadaService,
    SdaPlanService,
    SdaEntriesService,
  ],
})
export class SdaModule { }

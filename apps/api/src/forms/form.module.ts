import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module';
import { ScopeModule } from '../common/scope/scope.module';
import { FormController } from './form.controller';
import { FormService } from './form.service';

@Module({
  imports: [PrismaModule, ScopeModule],
  controllers: [FormController],
  providers: [FormService],
  exports: [FormService],
})
export class FormModule { }

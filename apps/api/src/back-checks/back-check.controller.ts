import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AccessLogInterceptor } from '../common/audit/access-log.interceptor';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../auth/roles.guard';
import { Roles } from '../auth/roles.decorator';
import { CurrentUser } from '../auth/current-user.decorator';
import { UserRole } from '../common/scope/scope.types';
import type { ScopeContext } from '../common/scope/scope.types';
import { BackCheckService } from './back-check.service';
import {
  CompleteBackCheckDto,
  ListBackChecksDto,
  QueueQueryDto,
  ReturnReasonsQueryDto,
  ReviewQueueDto,
  StartRoundDto,
} from './back-check.dto';

@ApiTags('back-checks')
@ApiBearerAuth()
@Controller('v1/back-checks')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.cdc_secretary, UserRole.sda, UserRole.super_admin)
export class BackCheckController {
  constructor(private readonly service: BackCheckService) { }

  @UseInterceptors(AccessLogInterceptor)
  @Get()
  list(@CurrentUser() user: ScopeContext, @Query() query: ListBackChecksDto) {
    return this.service.list(user, query);
  }

  @UseInterceptors(AccessLogInterceptor)
  @Get('queue')
  queue(@CurrentUser() user: ScopeContext, @Query() query: QueueQueryDto) {
    return this.service.queue(user, query);
  }

  @Post('queue/:clientId')
  review(
    @CurrentUser() user: ScopeContext,
    @Param('clientId', ParseUUIDPipe) clientId: string,
    @Body() dto: ReviewQueueDto,
  ) {
    return this.service.review(user, clientId, dto);
  }

  @Get('return-reasons')
  returnReasons(
    @CurrentUser() user: ScopeContext,
    @Query() query: ReturnReasonsQueryDto,
  ) {
    return this.service.returnReasons(user, query);
  }

  @Get('rounds')
  rounds(@CurrentUser() user: ScopeContext) {
    return this.service.rounds(user);
  }

  @Post('rounds')
  startRound(@CurrentUser() user: ScopeContext, @Body() dto: StartRoundDto) {
    return this.service.startRound(user, dto);
  }

  @Patch(':id')
  complete(
    @CurrentUser() user: ScopeContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CompleteBackCheckDto,
  ) {
    return this.service.complete(user, id, dto);
  }
}

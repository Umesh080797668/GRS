import { Body, Controller, Get, Logger, Post, UseGuards } from '@nestjs/common';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { Module } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { CacheService } from './cache.service';
import { JwtAuthGuard } from '../../auth/jwt-auth.guard';
import { RolesGuard } from '../../auth/roles.guard';
import { Roles } from '../../auth/roles.decorator';
import { CurrentUser } from '../../auth/current-user.decorator';
import { UserRole } from '../scope/scope.types';
import type { ScopeContext } from '../scope/scope.types';
import { RateLimit } from '../security/rate-limit.guard';
import { AuthModule } from '../../auth/auth.module';

export class InvalidateCacheDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  @Matches(/^[A-Za-z0-9_.:*-]+$/, { each: true })
  tags?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(80)
  @Matches(/^[A-Za-z0-9_.-]+$/)
  namespace?: string;

  @IsOptional()
  @IsBoolean()
  all?: boolean;
}

/**
 * Operator view of the cache. Super admin only; never returns cached values, only counters.
 * Internal ops surface: excluded from the published OpenAPI contract (remove the decorator and run
 * `UPDATE_OPENAPI=1 npx jest src/openapi` to publish it).
 */
@ApiExcludeController()
@RateLimit({ limit: 20, windowSeconds: 60, bucket: 'admin-cache' })
@Controller('v1/admin/cache')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.super_admin)
export class CacheAdminController {
  private readonly logger = new Logger(CacheAdminController.name);

  constructor(private readonly cache: CacheService) { }

  @Get()
  async status() {
    const [sharedAlive] = await Promise.all([this.cache.pingShared()]);
    return { ...this.cache.stats(), l2Reachable: sharedAlive };
  }

  @Post('invalidate')
  async invalidate(
    @CurrentUser() user: ScopeContext,
    @Body() dto: InvalidateCacheDto,
  ) {
    let propagated = true;
    const done: string[] = [];
    if (dto.all) {
      propagated = await this.cache.invalidateAll();
      done.push('all');
    }
    if (dto.namespace) {
      propagated =
        (await this.cache.invalidateNamespace(dto.namespace)) && propagated;
      done.push(`namespace:${dto.namespace}`);
    }
    if (dto.tags?.length) {
      propagated = (await this.cache.invalidateTags(dto.tags)) && propagated;
      done.push(...dto.tags.map((t) => `tag:${t}`));
    }
    this.logger.warn(
      `cache invalidation by ${user.userId}: ${done.join(', ') || 'nothing requested'}`,
    );
    return { invalidated: done, propagatedToSharedStore: propagated };
  }
}

@Module({
  imports: [AuthModule],
  controllers: [CacheAdminController],
})
export class CacheAdminModule { }

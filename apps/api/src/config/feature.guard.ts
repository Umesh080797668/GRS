import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppConfigService } from './app-config.service';

export type Feature = 'export' | 'import';
const FEATURE_KEY = 'requiredFeature';
export const RequiresFeature = (feature: Feature) =>
  SetMetadata(FEATURE_KEY, feature);

/** Refuses routes marked with @RequiresFeature while that feature is switched off. */
@Injectable()
export class FeatureGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly config: AppConfigService,
  ) { }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const feature = this.reflector.getAllAndOverride<Feature | undefined>(
      FEATURE_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!feature || (await this.config.isFeatureEnabled(feature))) return true;
    throw new ForbiddenException({
      code: 'FEATURE_DISABLED',
      message: `The ${feature} feature is switched off by an administrator`,
    });
  }
}

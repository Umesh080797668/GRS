import {
  Injectable,
  Optional,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from './roles.decorator';
import { UserRole, ScopeContext } from '../common/scope/scope.types';
import { PrismaService } from '../prisma/prisma.service';
import { entityFromRoute, entityIdFromParams, shouldLogRequest } from '../audit/action-log.interceptor';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Optional() private readonly prisma?: PrismaService,
  ) { }

  /** Guards run before interceptors, so refusals are written to the action log here. */
  canActivate(context: ExecutionContext): boolean | Promise<boolean> {
    try {
      return this.check(context);
    } catch (err) {
      const write = this.logRefusal(context);
      if (!write) throw err;
      return write.then(() => {
        throw err;
      });
    }
  }

  private logRefusal(context: ExecutionContext): Promise<void> | null {
    if (!this.prisma || process.env.ACTION_LOG_ENABLED === 'false') return null;
    const req = context.switchToHttp().getRequest();
    const actorId: unknown = req?.user?.userId;
    if (typeof actorId !== 'string') return null;
    const route = String(req.route?.path ?? req.path ?? '').slice(0, 120);
    const method = String(req.method ?? '').toUpperCase();
    if (!shouldLogRequest(method, String(req.path ?? route), process.env.ACTION_LOG_READS === 'true')) return null;
    const ua = req.headers?.['user-agent'];
    return Promise.resolve(
      this.prisma.userActionLog.create({
        data: {
          actorId,
          role: String(req.user.role ?? '').slice(0, 30),
          method,
          route,
          entity: entityFromRoute(route),
          entityId: entityIdFromParams(req.params),
          status: 403,
          outcome: 'failure',
          durationMs: 0,
          ip: typeof req.ip === 'string' ? req.ip.slice(0, 45) : null,
          userAgent: typeof ua === 'string' ? ua.slice(0, 200) : null,
          requestId: typeof req.requestId === 'string' ? req.requestId.slice(0, 64) : null,
        },
      }),
    ).then(
      () => undefined,
      () => undefined, // a logging failure must not change the response
    );
  }

  private check(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<UserRole[]>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    const req = context.switchToHttp().getRequest();
    const user: ScopeContext = req.user;

    if (user && user.scope === 'change-password') {
      const rawUrl = req.originalUrl || req.path || req.url || '';
      // Path only (no query string / fragment): see JwtStrategy.validate.
      const path = String(rawUrl).split(/[?#]/)[0].replace(/\/+$/, '');
      if (!/(^|\/)auth\/change-password$/.test(path)) {
        throw new ForbiddenException({
          code: 'SCOPE_RESTRICTED',
          message_key: 'errors.auth.password_change_required',
          message: 'Token scope is restricted to password change only',
        });
      }
    }

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    if (!user || !user.role) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_SCOPE',
        message_key: 'errors.auth.unauthorized_role',
      });
    }

    const hasRole = requiredRoles.includes(user.role);
    if (!hasRole) {
      throw new ForbiddenException({
        code: 'FORBIDDEN_SCOPE',
        message_key: 'errors.auth.insufficient_permissions',
      });
    }

    return true;
  }
}

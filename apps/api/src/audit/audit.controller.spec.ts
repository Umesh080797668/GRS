jest.mock('../prisma/prisma.service', () => ({ PrismaService: class PrismaService { } }));
import { AuditController } from './audit.controller';
import { UserRole } from '../common/scope/scope.types';

describe('AuditController protection', () => {
  it('is super_admin only, behind JWT + roles guards', () => {
    const roles = Reflect.getMetadata('roles', AuditController) as UserRole[];
    expect(roles).toEqual([UserRole.super_admin]);
    const guards = (Reflect.getMetadata('__guards__', AuditController) as Array<{ name: string }>).map((g) => g.name);
    expect(guards).toEqual(['JwtAuthGuard', 'RolesGuard']);
  });
  it('exposes read endpoints only', () => {
    const proto = AuditController.prototype as unknown as Record<string, unknown>;
    const methods = Object.getOwnPropertyNames(proto)
      .filter((n) => n !== 'constructor')
      .map((n) => Reflect.getMetadata('method', proto[n] as object) as number);
    expect(methods.every((m) => m === 0)).toBe(true); // RequestMethod.GET === 0
  });
});

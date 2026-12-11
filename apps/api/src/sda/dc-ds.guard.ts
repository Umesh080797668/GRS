import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

/** A DC works on one DS at a time (X-Ds-Id), which must be inside the DC's district. */
@Injectable()
export class DcDsGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) { }

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    if (req.user?.role !== 'dc' || /\/(ds-divisions|programmes)(\?|$)/.test(req.url)) return true;
    const id = req.headers['x-ds-id'];
    const ds = typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id) && req.user.districtId
      ? await this.prisma.divisionalSecretariat.findFirst({ where: { id, districtId: req.user.districtId } })
      : null;
    if (!ds) throw new ForbiddenException({ code: 'OUT_OF_SCOPE_DS', message: 'Select a DS division in your district' });
    req.user = { ...req.user, dsId: ds.id };
    return true;
  }
}

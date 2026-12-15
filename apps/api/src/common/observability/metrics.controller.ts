import { Controller, Get, Header, NotFoundException, Req, UnauthorizedException } from '@nestjs/common';
import { timingSafeEqual } from 'crypto';
import { registry } from './metrics';
import { SkipRateLimit } from '../security/rate-limit.guard';

/**
 * Prometheus scrape endpoint. Disabled (404) until METRICS_TOKEN is set; then it needs
 * `Authorization: Bearer <METRICS_TOKEN>`. Works with Grafana Cloud's free tier or a
 * self-hosted Prometheus / Grafana Alloy.
 */
@Controller('metrics')
export class MetricsController {
  @Get()
  @SkipRateLimit()
  @Header('Content-Type', registry.contentType)
  async scrape(@Req() req: any): Promise<string> {
    const token = process.env.METRICS_TOKEN;
    if (!token) throw new NotFoundException();
    const header = String(req.headers?.authorization ?? '');
    const given = Buffer.from(header.startsWith('Bearer ') ? header.slice(7) : '');
    const expected = Buffer.from(token);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw new UnauthorizedException();
    }
    return registry.metrics();
  }
}

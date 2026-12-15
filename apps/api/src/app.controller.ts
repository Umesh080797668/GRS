import { Controller, Get, Res } from '@nestjs/common';
import { AppService, HealthCheckResponse } from './app.service';

@Controller()
export class AppController {
  constructor(private readonly appService: AppService) { }

  @Get()
  getHello(): string {
    return this.appService.getHello();
  }

  @Get('health')
  async getHealth(): Promise<HealthCheckResponse> {
    return this.appService.checkHealth();
  }

  /** Liveness: the process is up. Never touches the database. */
  @Get('health/live')
  getLive(): { status: 'ok'; uptime: number } {
    return { status: 'ok', uptime: Math.round(process.uptime()) };
  }

  /** Readiness: can serve traffic (database reachable). 503 takes the instance out of rotation. */
  @Get('health/ready')
  async getReady(@Res({ passthrough: true }) res: any): Promise<HealthCheckResponse> {
    const health = await this.appService.checkHealth();
    if (health.status !== 'ok') res?.status?.(503);
    return health;
  }
}

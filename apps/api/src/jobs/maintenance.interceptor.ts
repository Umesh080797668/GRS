import { isTraining } from '../common/env/app-env';
import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { waitUntil } from '@vercel/functions';
import { Observable } from 'rxjs';
import { MaintenanceService } from './maintenance.service';

/** Request traffic is the scheduler, since a serverless API has no long-running process. */
@Injectable()
export class MaintenanceInterceptor implements NestInterceptor {
  constructor(private readonly maintenance: MaintenanceService) { }

  intercept(
    _context: ExecutionContext,
    next: CallHandler,
  ): Observable<unknown> {
    // Runs beside the request; waitUntil keeps a Vercel function alive until it ends.
    // A training request must not run the jobs, or use up their turn.
    if (!isTraining()) waitUntil(this.maintenance.runIfDue());
    return next.handle();
  }
}

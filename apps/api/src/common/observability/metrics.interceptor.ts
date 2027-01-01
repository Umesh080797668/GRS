import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { exceptionStatus } from '../filters/prisma-client-exception.filter';
import { httpDuration, httpRequests, syncOutcomes } from './metrics';

@Injectable()
export class MetricsInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const req = context.switchToHttp().getRequest();
    const res = context.switchToHttp().getResponse();
    const end = httpDuration.startTimer();
    const record = (status: number) => {
      // Route template (not the raw URL) keeps label cardinality bounded and free of ids.
      const route = String(req.route?.path ?? 'unmatched');
      const method = String(req.method);
      httpRequests.inc({ method, route, status: `${Math.floor(status / 100)}xx` });
      end({ method, route });
      if (route.startsWith('/v1/sync') || String(req.baseUrl || '').includes('/sync')) {
        syncOutcomes.inc({
          route,
          outcome: status >= 500 ? 'server_error' : status >= 400 ? 'client_error' : 'ok',
        });
      }
    };
    return next.handle().pipe(
      tap({
        next: () => record(res.statusCode || 200),
        error: (err) => record(exceptionStatus(err)),
      }),
    );
  }
}

import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { runInEnvironment } from './app-env';

/**
 * Restores the request's environment after a file upload: the upload parser finishes in a callback that does not
 * carry it. Put it after FileInterceptor on every upload endpoint.
 */
@Injectable()
export class RestoreModeInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const { grsEnvironment } = context
      .switchToHttp()
      .getRequest<{ grsEnvironment?: string }>();
    return new Observable((subscriber) =>
      runInEnvironment(grsEnvironment, () =>
        next.handle().subscribe(subscriber),
      ),
    );
  }
}

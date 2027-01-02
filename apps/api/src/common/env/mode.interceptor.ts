import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { DataMode, runInMode } from './app-env';

/**
 * Restores the request's mode after a file upload: the upload parser finishes in a callback that does not
 * carry it. Put it after FileInterceptor on every upload endpoint.
 */
@Injectable()
export class RestoreModeInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const { grsMode } = context
      .switchToHttp()
      .getRequest<{ grsMode?: DataMode }>();
    return new Observable((subscriber) =>
      runInMode(grsMode ?? 'live', () => next.handle().subscribe(subscriber)),
    );
  }
}

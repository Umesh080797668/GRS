process.env.TZ = 'Asia/Colombo';

// Must load before express so HTTP/Express are instrumented (no-op unless OTEL_EXPORTER_OTLP_ENDPOINT is set).
import { metricsMiddleware } from './common/observability/metrics.middleware';
import './tracing';

import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { ExpressAdapter } from '@nestjs/platform-express';
import express, { Express, Request, Response } from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';

import * as Sentry from '@sentry/node';
import { SentryEvent, SentryScrubber } from './common/logging/sentry-scrubber';
import { StructuredLoggerService } from './common/logging/structured-logger.service';
import { PrismaClientExceptionFilter } from './common/filters/prisma-client-exception.filter';
import { requestContextMiddleware } from './common/observability/request-context';
import { proxyClientIpMiddleware } from './common/security/proxy-client-ip';
import { allowedOrigins, isOriginAllowed as originMatches } from './common/security/origins';
import { modeMiddleware } from './common/env/mode.middleware';
import { PrismaService } from './prisma/prisma.service';

const expressApp: Express = express();
expressApp.set('trust proxy', 1);
let initPromise: Promise<void> | null = null;

// Initialize Sentry with PII scrubber (M1.11 / Section 12)
if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV || 'development',
    beforeSend: (event) =>
      SentryScrubber.beforeSend(
        event as SentryEvent,
      ) as unknown as typeof event,
  });
}

export async function createNestServer(server: Express) {
  server.set('trust proxy', 1);
  const logger = new StructuredLoggerService();
  const app = await NestFactory.create(AppModule, new ExpressAdapter(server), {
    logger,
  });

  // Request id first, so every log line and error report can be tied to one request.
  app.use(requestContextMiddleware);
  app.use(proxyClientIpMiddleware);
  // Bodies are parsed first: the mode can depend on them, and parsing afterwards would lose it.
  app.use(express.json(), express.urlencoded({ extended: true }));
  app.use(modeMiddleware((environment) => app.get(PrismaService).trainingReady(environment)));

  // Secure CORS policy: exact configured origins (or https://*.example.lk patterns).
  // A bare "*" is never honoured together with credentials.
  const effectiveOrigins = allowedOrigins();
  const isOriginAllowed = (origin: string): boolean => originMatches(origin, effectiveOrigins);

  // Apply Helmet with standard headers and Content Security Policy (CSP)
  app.use(helmet());
  app.use(
    helmet.contentSecurityPolicy({
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        styleSrcElem: [
          "'self'",
          "'unsafe-inline'",
          'https://fonts.googleapis.com',
        ],
        imgSrc: ["'self'", 'data:', 'blob:'],
        connectSrc: ["'self'", ...effectiveOrigins],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        objectSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    }),
  );

  app.enableCors({
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      if (!origin || isOriginAllowed(origin)) {
        callback(null, true);
      } else {
        // Disallow origin gracefully without throwing 500 unhandled errors on preflight
        callback(null, false);
      }
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS', 'PUT'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'X-App-Version',
      'X-Web-Version',
      'X-Device-ID',
      'X-Client-Type',
      'X-GRS-Mode',
      'X-Ds-Id',
      'Idempotency-Key',
      'X-Request-Id',
    ],
    exposedHeaders: [
      'X-Request-Id',
      'Retry-After',
      'Idempotent-Replayed',
      'X-RateLimit-Limit',
      'X-RateLimit-Remaining',
    ],
  });

  app.use(metricsMiddleware);

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.useGlobalFilters(new PrismaClientExceptionFilter());

  // OpenAPI Swagger Documentation (Section 6) - only exposed in non-production environments
  if (process.env.NODE_ENV !== 'production') {
    const config = new DocumentBuilder()
      .setTitle('GRS API')
      .setDescription('Global Research & Survey App API Specification')
      .setVersion('1.0.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, config);
    SwaggerModule.setup('api/docs', app, document);
  }

  await app.init();
  return app;
}

// Local standalone server startup
async function bootstrap() {
  const app = await createNestServer(expressApp);
  const port = process.env.PORT ?? 3000;
  await app.listen(port);
  console.log(`GRS API server running on port ${port}`);
}

if (
  !process.env.VERCEL &&
  process.env.NODE_ENV !== 'test' &&
  require.main === module
) {
  void bootstrap();
}

// Exported serverless function handler for Vercel
export default async function handler(req: Request, res: Response) {
  if (!initPromise) {
    initPromise = createNestServer(expressApp)
      .then(() => undefined)
      .catch((err) => {
        initPromise = null;
        throw err;
      });
  }
  await initPromise;
  expressApp(req, res);
}

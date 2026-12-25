/**
 * OpenTelemetry tracing, enabled only when OTEL_EXPORTER_OTLP_ENDPOINT is set
 * (works with Grafana Cloud free tier, SigNoz, Jaeger, or any OTLP collector).
 * Imported first in main.ts so HTTP/Express are instrumented before they load.
 *
 *   OTEL_EXPORTER_OTLP_ENDPOINT = https://collector.example/v1/traces
 *   OTEL_EXPORTER_OTLP_HEADERS  = Authorization=Basic ...   (standard OTel variable)
 *   OTEL_SERVICE_NAME           = grs-api (default)
 *   OTEL_TRACES_SAMPLER_ARG     = 0.1  (fraction of requests traced, default 0.1)
 *
 * Request bodies, headers and query strings are never recorded.
 */
if (process.env.OTEL_EXPORTER_OTLP_ENDPOINT && process.env.NODE_ENV !== 'test') {
  try {
    /* eslint-disable @typescript-eslint/no-require-imports */
    const { NodeSDK } = require('@opentelemetry/sdk-node');
    const { OTLPTraceExporter } = require('@opentelemetry/exporter-trace-otlp-http');
    const { HttpInstrumentation } = require('@opentelemetry/instrumentation-http');
    const { ExpressInstrumentation } = require('@opentelemetry/instrumentation-express');
    const { resourceFromAttributes } = require('@opentelemetry/resources');
    const { ATTR_SERVICE_NAME } = require('@opentelemetry/semantic-conventions');
    const { TraceIdRatioBasedSampler } = require('@opentelemetry/sdk-trace');
    /* eslint-enable @typescript-eslint/no-require-imports */

    const ratio = Number(process.env.OTEL_TRACES_SAMPLER_ARG ?? 0.1);
    const sdk = new NodeSDK({
      resource: resourceFromAttributes({
        [ATTR_SERVICE_NAME]: process.env.OTEL_SERVICE_NAME || 'grs-api',
      }),
      traceExporter: new OTLPTraceExporter({ url: process.env.OTEL_EXPORTER_OTLP_ENDPOINT }),
      sampler: new TraceIdRatioBasedSampler(Number.isFinite(ratio) ? ratio : 0.1),
      instrumentations: [
        new HttpInstrumentation({
          ignoreIncomingRequestHook: (req: { url?: string }) =>
            !!req.url && (req.url.startsWith('/health') || req.url.startsWith('/metrics')),
        }),
        new ExpressInstrumentation(),
      ],
    });
    sdk.start();
    process.once('SIGTERM', () => void sdk.shutdown());
  } catch (err) {
    // Tracing must never stop the API from starting.
    process.stderr.write(`tracing disabled: ${(err as Error).message}\n`);
  }
}
export { };

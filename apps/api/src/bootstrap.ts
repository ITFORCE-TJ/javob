import { type INestApplication, RequestMethod } from '@nestjs/common';
import { type NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { ApiExceptionFilter } from './common/api-exception.filter';
import { ENV } from './config/config.module';
import { type Env } from './config/env';

/**
 * Shared HTTP setup for main.ts and the e2e tests, so tests run the same pipeline as production.
 * REST lives under /api/v1; /health and /webhooks stay at the root for load balancers and Meta/Telegram.
 */
export function configureApp(app: INestApplication): void {
  const env = app.get<Env>(ENV);
  if (env.TRUST_PROXY) {
    // Behind nginx/Caddy/a load balancer: take the client IP from X-Forwarded-For (rate limits).
    (app.getHttpAdapter().getInstance() as { set(key: string, value: unknown): void }).set(
      'trust proxy',
      1,
    );
  }
  // Meta sends webhook batches of up to 1000 events; the default 100 kB JSON limit is too small.
  (app as NestExpressApplication).useBodyParser('json', { limit: '5mb' });
  app.use(helmet());
  app.enableCors({ origin: env.CORS_ORIGINS, credentials: true });
  app.setGlobalPrefix('api/v1', {
    exclude: [
      { path: 'health', method: RequestMethod.GET },
      { path: 'health/ready', method: RequestMethod.GET },
      { path: 'metrics', method: RequestMethod.GET },
      { path: 'webhooks/{*path}', method: RequestMethod.ALL },
      // Instagram / Facebook login send the browser back here (registered in the Meta app).
      { path: 'oauth/{*path}', method: RequestMethod.GET },
    ],
  });
  app.useGlobalFilters(new ApiExceptionFilter());
  app.enableShutdownHooks();
}

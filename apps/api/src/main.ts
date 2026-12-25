import './load-env';
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './bootstrap';
import { ENV } from './config/config.module';
import { type Env, parseEnv } from './config/env';
import { initSentry } from './ops/sentry';

async function bootstrap(): Promise<void> {
  initSentry(parseEnv(), 'api');
  // rawBody: Meta signs the exact request bytes (X-Hub-Signature-256), so keep them.
  const app = await NestFactory.create(AppModule, { rawBody: true, bufferLogs: true });
  configureApp(app);
  const env = app.get<Env>(ENV);
  await app.listen(env.PORT);
  Logger.log(`Javob API listening on :${env.PORT}`, 'Bootstrap');
}

void bootstrap();

import './load-env';
import 'reflect-metadata';
import { Logger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigModule } from './config/config.module';
import { PrismaModule } from './prisma/prisma.module';
import { RedisModule } from './redis/redis.module';

/**
 * Worker process: consumes BullMQ queues (ingest, ai-reply, outbound, kb-index, maintenance).
 * Week 2 adds the processors. It shares the codebase and modules with the API but runs no HTTP server.
 */
@Module({
  imports: [ConfigModule, PrismaModule, RedisModule],
})
class WorkerModule {}

async function bootstrap(): Promise<void> {
  const app = await NestFactory.createApplicationContext(WorkerModule);
  app.enableShutdownHooks();
  Logger.log('Javob worker started (no queues registered yet)', 'Worker');
}

void bootstrap();

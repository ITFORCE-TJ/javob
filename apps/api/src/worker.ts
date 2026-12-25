import './load-env';
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { startWorkers } from './worker/processors';
import { WorkerModule } from './worker/worker.module';

/**
 * Worker process: consumes the BullMQ queues (ingest, outbound, maintenance; ai-reply and kb-index
 * come with the AI layer). It shares the codebase with the API but runs no HTTP server. On SIGTERM
 * it lets running jobs finish before exiting.
 */
async function bootstrap(): Promise<void> {
  const app = await NestFactory.createApplicationContext(WorkerModule, { bufferLogs: true });
  const workers = await startWorkers(app);
  Logger.log('Javob worker started: ingest, outbound, maintenance', 'Worker');

  let stopping = false;
  const stop = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    Logger.log(`${signal}: finishing current jobs`, 'Worker');
    await workers.close();
    await app.close();
    process.exit(0);
  };
  process.on('SIGTERM', () => void stop('SIGTERM'));
  process.on('SIGINT', () => void stop('SIGINT'));
}

void bootstrap();

import { Module } from '@nestjs/common';
import { MetricsController } from './metrics.controller';
import { OpsModule } from './ops.module';

@Module({ imports: [OpsModule], controllers: [MetricsController] })
export class OpsHttpModule {}

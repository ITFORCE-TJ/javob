import { Module } from '@nestjs/common';
import { OpsService } from './ops.service';

/** Stats and alerts (API and worker). The /metrics controller is added by OpsHttpModule. */
@Module({ providers: [OpsService], exports: [OpsService] })
export class OpsModule {}

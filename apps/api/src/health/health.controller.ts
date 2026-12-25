import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import { Public } from '../auth/auth-context';
import { type HealthResponse } from '@javob/shared';
import type { Response } from 'express';
import { HealthService } from './health.service';

@Public()
@Controller('health')
export class HealthController {
  constructor(private readonly health: HealthService) {}

  @Get()
  live(): HealthResponse {
    return this.health.live();
  }

  @Get('ready')
  async ready(@Res({ passthrough: true }) res: Response): Promise<HealthResponse> {
    const result = await this.health.ready();
    if (result.status !== 'ok') res.status(HttpStatus.SERVICE_UNAVAILABLE);
    return result;
  }
}

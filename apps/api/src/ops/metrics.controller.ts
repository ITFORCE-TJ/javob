import { Controller, Get, Header, Headers, HttpStatus } from '@nestjs/common';
import { Public } from '../auth/auth-context';
import { apiError, notFound } from '../common/errors';
import { renderMetrics } from './ops-stats';
import { OpsService } from './ops.service';

/**
 * GET /metrics (no /api/v1 prefix) for Prometheus: queue depths, send results, pending webhooks,
 * channels in error. Off (404) unless METRICS_TOKEN is set; the scraper sends it as a Bearer token.
 */
@Controller('metrics')
export class MetricsController {
  constructor(private readonly ops: OpsService) {}

  @Get()
  @Public()
  @Header('Content-Type', 'text/plain; version=0.0.4; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  async metrics(@Headers('authorization') authorization?: string): Promise<string> {
    if (!this.ops.metricsEnabled) throw notFound();
    if (!this.ops.metricsTokenMatches(authorization)) {
      throw apiError(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', 'Metrics token required');
    }
    return renderMetrics(await this.ops.stats());
  }
}

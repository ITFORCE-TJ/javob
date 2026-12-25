import { Controller, Get, Query } from '@nestjs/common';
import { ANALYTICS_PERIODS, type AnalyticsSummary } from '@javob/shared';
import { z } from 'zod';
import { Auth, type AuthContext } from '../auth/auth-context';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { AnalyticsService } from './analytics.service';

const summarySchema = z.object({ days: z.enum(ANALYTICS_PERIODS).default('7') });

/** /api/v1/analytics: owners and admins see the company, operators their own work (spec). */
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get('summary')
  summary(
    @Auth() auth: AuthContext,
    @Query(new ZodValidationPipe(summarySchema)) query: z.infer<typeof summarySchema>,
  ): Promise<AnalyticsSummary> {
    return this.analytics.summary(auth, Number(query.days));
  }
}

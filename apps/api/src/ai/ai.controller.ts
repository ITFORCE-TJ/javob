import { Body, Controller, Get, Put, Query } from '@nestjs/common';
import { type AiRunItem, type AiSettingsItem } from '@javob/shared';
import { Auth, type AuthContext, Roles } from '../auth/auth-context';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import {
  type ListRunsQuery,
  listRunsSchema,
  type UpdateAiSettingsInput,
  updateAiSettingsSchema,
} from './ai-settings.schemas';
import { AiSettingsService } from './ai-settings.service';

/** /api/v1/ai: the company's AI settings and a log of recent AI decisions. */
@Controller('ai')
export class AiController {
  constructor(private readonly settings: AiSettingsService) {}

  @Get('settings')
  get(@Auth() auth: AuthContext): Promise<AiSettingsItem> {
    return this.settings.get(auth);
  }

  @Put('settings')
  @Roles('owner', 'admin')
  update(
    @Auth() auth: AuthContext,
    @Body(new ZodValidationPipe(updateAiSettingsSchema)) body: UpdateAiSettingsInput,
  ): Promise<AiSettingsItem> {
    return this.settings.update(auth, body);
  }

  @Get('runs')
  @Roles('owner', 'admin')
  runs(
    @Auth() auth: AuthContext,
    @Query(new ZodValidationPipe(listRunsSchema)) query: ListRunsQuery,
  ): Promise<AiRunItem[]> {
    return this.settings.runs(auth, query);
  }
}

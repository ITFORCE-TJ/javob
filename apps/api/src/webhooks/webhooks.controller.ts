import { Body, Controller, HttpCode, HttpStatus, Param, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { Public } from '../auth/auth-context';
import { WebhooksService } from './webhooks.service';

/**
 * /webhooks/* (outside /api/v1). Public: each channel proves itself with its own secret or
 * signature. Telegram: /webhooks/telegram/:channelId for a company's bot, /webhooks/telegram/javob
 * for the shared Telegram Business bot.
 */
@Controller('webhooks')
@Public()
export class WebhooksController {
  constructor(private readonly webhooks: WebhooksService) {}

  @Post('telegram/:target')
  @HttpCode(HttpStatus.OK)
  async telegram(
    @Param('target') target: string,
    @Req() req: Request & { rawBody?: Buffer },
    @Body() body: unknown,
  ): Promise<{ ok: true }> {
    await this.webhooks.receiveTelegram(
      target,
      { headers: req.headers, ...(req.rawBody ? { rawBody: req.rawBody } : {}) },
      body,
    );
    return { ok: true };
  }
}

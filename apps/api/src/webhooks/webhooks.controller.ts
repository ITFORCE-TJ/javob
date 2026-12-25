import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { Public } from '../auth/auth-context';
import { WebhooksService } from './webhooks.service';

/**
 * /webhooks/* (outside /api/v1). Public: each channel proves itself with its own secret or
 * signature. Telegram: /webhooks/telegram/:channelId for a company's bot, /webhooks/telegram/javob
 * for the shared Telegram Business bot. Meta: /webhooks/meta/{whatsapp|instagram|messenger}, one URL
 * per product for all companies (the channel is found from the payload).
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

  /** Meta's subscription check: echo hub.challenge when hub.verify_token matches. */
  @Get('meta/:product')
  @Header('Content-Type', 'text/plain; charset=utf-8')
  verifyMeta(
    @Param('product') product: string,
    @Query() query: Record<string, string | string[] | undefined>,
  ): string {
    return this.webhooks.verifyMetaSubscription(product, query);
  }

  @Post('meta/:product')
  @HttpCode(HttpStatus.OK)
  @Header('Content-Type', 'text/plain; charset=utf-8')
  async meta(
    @Param('product') product: string,
    @Req() req: Request & { rawBody?: Buffer },
    @Body() body: unknown,
  ): Promise<string> {
    await this.webhooks.receiveMeta(
      product,
      { headers: req.headers, ...(req.rawBody ? { rawBody: req.rawBody } : {}) },
      body,
    );
    return 'EVENT_RECEIVED';
  }
}

import { Body, Controller, Delete, Get, Param, Post, Query } from '@nestjs/common';
import {
  type ChannelItem,
  type MessengerPageOption,
  type MetaChannelsConfig,
  type OAuthStart,
  type TelegramBusinessLink,
  type WaTemplateItem,
} from '@javob/shared';
import { Auth, type AuthContext, Roles } from '../auth/auth-context';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import {
  type ConnectMessengerBody,
  type ConnectTelegramBotInput,
  type ConnectWhatsAppBody,
  connectMessengerSchema,
  connectTelegramBotSchema,
  connectWhatsAppSchema,
  messengerSelectionSchema,
} from './channels.schemas';
import { ChannelsService } from './channels.service';
import { MetaChannelsService } from './meta-channels.service';

/** /api/v1/channels. Everyone sees the list; owners and admins connect and disconnect. */
@Controller('channels')
export class ChannelsController {
  constructor(
    private readonly channels: ChannelsService,
    private readonly meta: MetaChannelsService,
  ) {}

  @Get()
  list(@Auth() auth: AuthContext): Promise<ChannelItem[]> {
    return this.channels.list(auth);
  }

  @Post('telegram')
  @Roles('owner', 'admin')
  connectTelegram(
    @Auth() auth: AuthContext,
    @Body(new ZodValidationPipe(connectTelegramBotSchema)) body: ConnectTelegramBotInput,
  ): Promise<ChannelItem> {
    return this.channels.connectTelegramBot(auth, body.token);
  }

  @Post('telegram/business-link')
  @Roles('owner', 'admin')
  businessLink(@Auth() auth: AuthContext): Promise<TelegramBusinessLink> {
    return this.channels.createBusinessLink(auth);
  }

  /** Which Meta channels this server can connect (and the public ids for Embedded Signup). */
  @Get('meta/config')
  metaConfig(): MetaChannelsConfig {
    return this.meta.config();
  }

  @Post('whatsapp')
  @Roles('owner', 'admin')
  connectWhatsApp(
    @Auth() auth: AuthContext,
    @Body(new ZodValidationPipe(connectWhatsAppSchema)) body: ConnectWhatsAppBody,
  ): Promise<ChannelItem> {
    return this.meta.connectWhatsApp(auth, body);
  }

  @Get('instagram/oauth-url')
  @Roles('owner', 'admin')
  instagramStart(@Auth() auth: AuthContext): Promise<OAuthStart> {
    return this.meta.startInstagram(auth);
  }

  @Get('messenger/oauth-url')
  @Roles('owner', 'admin')
  messengerStart(@Auth() auth: AuthContext): Promise<OAuthStart> {
    return this.meta.startMessenger(auth);
  }

  @Get('messenger/pages')
  @Roles('owner', 'admin')
  messengerPages(
    @Auth() auth: AuthContext,
    @Query(new ZodValidationPipe(messengerSelectionSchema)) q: { selection: string },
  ): Promise<MessengerPageOption[]> {
    return this.meta.messengerPages(auth, q.selection);
  }

  @Post('messenger')
  @Roles('owner', 'admin')
  connectMessenger(
    @Auth() auth: AuthContext,
    @Body(new ZodValidationPipe(connectMessengerSchema)) body: ConnectMessengerBody,
  ): Promise<ChannelItem> {
    return this.meta.connectMessengerPage(auth, body.selection, body.pageId);
  }

  /** WhatsApp message templates of the channel (approved ones can be sent after 24 hours). */
  @Get(':id/wa-templates')
  waTemplates(@Auth() auth: AuthContext, @Param('id') id: string): Promise<WaTemplateItem[]> {
    return this.meta.listWaTemplates(auth, id);
  }

  @Post(':id/wa-templates/sync')
  @Roles('owner', 'admin')
  syncWaTemplates(@Auth() auth: AuthContext, @Param('id') id: string): Promise<WaTemplateItem[]> {
    return this.meta.syncWaTemplates(auth, id);
  }

  @Delete(':id')
  @Roles('owner', 'admin')
  disconnect(@Auth() auth: AuthContext, @Param('id') id: string): Promise<ChannelItem> {
    return this.channels.disconnect(auth, id);
  }
}

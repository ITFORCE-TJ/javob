import { Body, Controller, Delete, Get, Param, Post } from '@nestjs/common';
import { type ChannelItem, type TelegramBusinessLink } from '@javob/shared';
import { Auth, type AuthContext, Roles } from '../auth/auth-context';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { type ConnectTelegramBotInput, connectTelegramBotSchema } from './channels.schemas';
import { ChannelsService } from './channels.service';

/** /api/v1/channels. Everyone sees the list; owners and admins connect and disconnect. */
@Controller('channels')
export class ChannelsController {
  constructor(private readonly channels: ChannelsService) {}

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

  @Delete(':id')
  @Roles('owner', 'admin')
  disconnect(@Auth() auth: AuthContext, @Param('id') id: string): Promise<ChannelItem> {
    return this.channels.disconnect(auth, id);
  }
}

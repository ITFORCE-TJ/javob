import { Module } from '@nestjs/common';
import { ChannelsController } from './channels.controller';
import { ChannelsService } from './channels.service';
import { MetaChannelsService } from './meta-channels.service';
import { OAuthController } from './oauth.controller';

@Module({
  controllers: [ChannelsController, OAuthController],
  providers: [ChannelsService, MetaChannelsService],
  exports: [ChannelsService],
})
export class ChannelsModule {}

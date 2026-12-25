import { Controller, Get, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Public } from '../auth/auth-context';
import { MetaChannelsService } from './meta-channels.service';

/**
 * /oauth/* (outside /api/v1): Instagram Login and Facebook Login send the browser back here with
 * `code` and our single-use `state`. The answer is always a redirect to the web app's channel
 * screen, with `connected`, `selection` or `error` in the query. Register these exact addresses in
 * the Meta app: <PUBLIC_API_URL>/oauth/instagram/callback and <PUBLIC_API_URL>/oauth/facebook/callback.
 */
@Controller('oauth')
@Public()
export class OAuthController {
  constructor(private readonly meta: MetaChannelsService) {}

  @Get('instagram/callback')
  async instagram(@Query() query: Record<string, unknown>, @Res() res: Response): Promise<void> {
    res.redirect(302, await this.meta.instagramCallback(query));
  }

  @Get('facebook/callback')
  async facebook(@Query() query: Record<string, unknown>, @Res() res: Response): Promise<void> {
    res.redirect(302, await this.meta.messengerCallback(query));
  }
}

import { Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { type RealtimeTicket } from '@javob/shared';
import { Auth, type AuthContext } from '../auth/auth-context';
import { RealtimeGateway } from './realtime.gateway';

@Controller('realtime')
export class RealtimeController {
  constructor(private readonly gateway: RealtimeGateway) {}

  /** Single-use ticket (60 s) for the Socket.IO handshake at /ws. */
  @Post('ticket')
  @HttpCode(HttpStatus.OK)
  ticket(@Auth() auth: AuthContext): Promise<RealtimeTicket> {
    return this.gateway.issueTicket(auth);
  }
}

import { type RealtimeTicket } from '@javob/shared';

/** Answer of the web app's POST /api/realtime/ticket. */
export interface RealtimeConnectInfo extends RealtimeTicket {
  /** Public API origin for the Socket.IO client. */
  url: string;
}

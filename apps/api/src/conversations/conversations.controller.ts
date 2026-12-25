import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  type ConversationDetail,
  type ConversationListItem,
  type ConversationPage,
  type MessageItem,
  type MessagePage,
} from '@javob/shared';
import { Auth, type AuthContext } from '../auth/auth-context';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import {
  type ListConversationsQuery,
  listConversationsSchema,
  type ListMessagesQuery,
  listMessagesSchema,
  type SendMessageInput,
  sendMessageSchema,
  type UpdateConversationInput,
  updateConversationSchema,
} from './conversations.schemas';
import { ConversationsService } from './conversations.service';

/** /api/v1/conversations: the inbox. Every role can read and reply. */
@Controller('conversations')
export class ConversationsController {
  constructor(private readonly conversations: ConversationsService) {}

  @Get()
  list(
    @Auth() auth: AuthContext,
    @Query(new ZodValidationPipe(listConversationsSchema)) query: ListConversationsQuery,
  ): Promise<ConversationPage> {
    return this.conversations.list(auth, query);
  }

  @Get(':id')
  get(@Auth() auth: AuthContext, @Param('id') id: string): Promise<ConversationDetail> {
    return this.conversations.get(auth, id);
  }

  @Patch(':id')
  update(
    @Auth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateConversationSchema)) body: UpdateConversationInput,
  ): Promise<ConversationDetail> {
    return this.conversations.update(auth, id, body);
  }

  @Get(':id/messages')
  messages(
    @Auth() auth: AuthContext,
    @Param('id') id: string,
    @Query(new ZodValidationPipe(listMessagesSchema)) query: ListMessagesQuery,
  ): Promise<MessagePage> {
    return this.conversations.messages(auth, id, query);
  }

  @Post(':id/messages')
  send(
    @Auth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(sendMessageSchema)) body: SendMessageInput,
  ): Promise<MessageItem> {
    return this.conversations.send(auth, id, body);
  }

  @Post(':id/read')
  @HttpCode(HttpStatus.OK)
  read(@Auth() auth: AuthContext, @Param('id') id: string): Promise<ConversationListItem> {
    return this.conversations.markRead(auth, id);
  }
}

import {
  Body,
  Controller,
  Delete,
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
  type ConversationNoteItem,
  type ConversationPage,
  type MessageItem,
  type MessagePage,
} from '@javob/shared';
import { Auth, type AuthContext } from '../auth/auth-context';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import {
  type CreateNoteInput,
  createNoteSchema,
  type ListConversationsQuery,
  listConversationsSchema,
  type ListMessagesQuery,
  listMessagesSchema,
  type SendDraftInput,
  sendDraftSchema,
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

  /** Send the AI draft, as written or with the operator's edit in `text`. */
  @Post(':id/draft/send')
  sendDraft(
    @Auth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(sendDraftSchema)) body: SendDraftInput,
  ): Promise<MessageItem> {
    return this.conversations.sendDraft(auth, id, body);
  }

  @Delete(':id/draft')
  @HttpCode(HttpStatus.NO_CONTENT)
  rejectDraft(@Auth() auth: AuthContext, @Param('id') id: string): Promise<void> {
    return this.conversations.rejectDraft(auth, id);
  }

  @Get(':id/notes')
  notes(@Auth() auth: AuthContext, @Param('id') id: string): Promise<ConversationNoteItem[]> {
    return this.conversations.listNotes(auth, id);
  }

  @Post(':id/notes')
  addNote(
    @Auth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(createNoteSchema)) body: CreateNoteInput,
  ): Promise<ConversationNoteItem> {
    return this.conversations.addNote(auth, id, body);
  }

  @Delete(':id/notes/:noteId')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteNote(
    @Auth() auth: AuthContext,
    @Param('id') id: string,
    @Param('noteId') noteId: string,
  ): Promise<void> {
    return this.conversations.deleteNote(auth, id, noteId);
  }

  @Post(':id/read')
  @HttpCode(HttpStatus.OK)
  read(@Auth() auth: AuthContext, @Param('id') id: string): Promise<ConversationListItem> {
    return this.conversations.markRead(auth, id);
  }
}

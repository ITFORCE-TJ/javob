import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { type KbDocumentItem, type KbSearchResult } from '@javob/shared';
import { Auth, type AuthContext, Roles } from '../auth/auth-context';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { MAX_KB_FILE_BYTES } from './extract';
import {
  type CreateTextDocumentInput,
  createTextDocumentSchema,
  type CreateUrlDocumentInput,
  createUrlDocumentSchema,
  type SearchQuery,
  searchQuerySchema,
  uploadFieldsSchema,
} from './knowledge.schemas';
import { KnowledgeService, type UploadedFile as KbFile } from './knowledge.service';

/** /api/v1/knowledge: documents the AI answers from. Everyone reads; owner and admin change. */
@Controller('knowledge')
export class KnowledgeController {
  constructor(private readonly knowledge: KnowledgeService) {}

  @Get('documents')
  list(@Auth() auth: AuthContext): Promise<KbDocumentItem[]> {
    return this.knowledge.list(auth);
  }

  @Post('documents/text')
  @Roles('owner', 'admin')
  createText(
    @Auth() auth: AuthContext,
    @Body(new ZodValidationPipe(createTextDocumentSchema)) body: CreateTextDocumentInput,
  ): Promise<KbDocumentItem> {
    return this.knowledge.createText(auth, body);
  }

  @Post('documents/url')
  @Roles('owner', 'admin')
  createUrl(
    @Auth() auth: AuthContext,
    @Body(new ZodValidationPipe(createUrlDocumentSchema)) body: CreateUrlDocumentInput,
  ): Promise<KbDocumentItem> {
    return this.knowledge.createUrl(auth, body);
  }

  /** multipart/form-data: `file` (PDF, DOCX, TXT, MD, CSV, HTML up to 10 MB) and optional `title`. */
  @Post('documents/file')
  @Roles('owner', 'admin')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_KB_FILE_BYTES + 1, files: 1, fields: 5 } }),
  )
  createFile(
    @Auth() auth: AuthContext,
    @UploadedFile() file: KbFile | undefined,
    @Body(new ZodValidationPipe(uploadFieldsSchema)) body: { title?: string },
  ): Promise<KbDocumentItem> {
    return this.knowledge.createFile(auth, file, body.title);
  }

  @Post('documents/:id/reindex')
  @Roles('owner', 'admin')
  @HttpCode(HttpStatus.OK)
  reindex(@Auth() auth: AuthContext, @Param('id') id: string): Promise<KbDocumentItem> {
    return this.knowledge.reindex(auth, id);
  }

  @Delete('documents/:id')
  @Roles('owner', 'admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Auth() auth: AuthContext, @Param('id') id: string): Promise<void> {
    return this.knowledge.remove(auth, id);
  }

  @Get('search')
  @Roles('owner', 'admin')
  search(
    @Auth() auth: AuthContext,
    @Query(new ZodValidationPipe(searchQuerySchema)) query: SearchQuery,
  ): Promise<KbSearchResult> {
    return this.knowledge.searchForUser(auth, query.q);
  }
}

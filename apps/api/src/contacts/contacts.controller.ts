import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { type ContactDetail, type ContactPage } from '@javob/shared';
import { Auth, type AuthContext, Roles } from '../auth/auth-context';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import {
  type ListContactsQuery,
  listContactsSchema,
  type MergeContactInput,
  mergeContactSchema,
  type UpdateContactInput,
  updateContactSchema,
} from './contacts.schemas';
import { ContactsService } from './contacts.service';

/** /api/v1/contacts: customer cards. Every role edits cards; export and deletion are for managers. */
@Controller('contacts')
export class ContactsController {
  constructor(private readonly contacts: ContactsService) {}

  @Get()
  list(
    @Auth() auth: AuthContext,
    @Query(new ZodValidationPipe(listContactsSchema)) query: ListContactsQuery,
  ): Promise<ContactPage> {
    return this.contacts.list(auth, query);
  }

  @Get('tags')
  tags(@Auth() auth: AuthContext): Promise<string[]> {
    return this.contacts.tags(auth);
  }

  @Get('export.csv')
  @Roles('owner', 'admin')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="javob-contacts.csv"')
  @Header('Cache-Control', 'no-store')
  exportCsv(@Auth() auth: AuthContext): Promise<string> {
    return this.contacts.exportCsv(auth);
  }

  @Get(':id')
  get(@Auth() auth: AuthContext, @Param('id') id: string): Promise<ContactDetail> {
    return this.contacts.get(auth, id);
  }

  @Patch(':id')
  update(
    @Auth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateContactSchema)) body: UpdateContactInput,
  ): Promise<ContactDetail> {
    return this.contacts.update(auth, id, body);
  }

  @Post(':id/merge')
  @HttpCode(HttpStatus.OK)
  merge(
    @Auth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(mergeContactSchema)) body: MergeContactInput,
  ): Promise<ContactDetail> {
    return this.contacts.merge(auth, id, body);
  }

  @Delete(':id')
  @Roles('owner', 'admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Auth() auth: AuthContext, @Param('id') id: string): Promise<void> {
    return this.contacts.remove(auth, id);
  }
}

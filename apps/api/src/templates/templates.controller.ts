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
} from '@nestjs/common';
import { type TemplateItem } from '@javob/shared';
import { Auth, type AuthContext, Roles } from '../auth/auth-context';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import {
  type CreateTemplateInput,
  createTemplateSchema,
  type UpdateTemplateInput,
  updateTemplateSchema,
} from './templates.schemas';
import { TemplatesService } from './templates.service';

/** /api/v1/templates. Everyone reads (operators insert them by hand too); owner and admin change. */
@Controller('templates')
export class TemplatesController {
  constructor(private readonly templates: TemplatesService) {}

  @Get()
  list(@Auth() auth: AuthContext): Promise<TemplateItem[]> {
    return this.templates.list(auth);
  }

  @Post()
  @Roles('owner', 'admin')
  create(
    @Auth() auth: AuthContext,
    @Body(new ZodValidationPipe(createTemplateSchema)) body: CreateTemplateInput,
  ): Promise<TemplateItem> {
    return this.templates.create(auth, body);
  }

  @Patch(':id')
  @Roles('owner', 'admin')
  update(
    @Auth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateTemplateSchema)) body: UpdateTemplateInput,
  ): Promise<TemplateItem> {
    return this.templates.update(auth, id, body);
  }

  @Delete(':id')
  @Roles('owner', 'admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Auth() auth: AuthContext, @Param('id') id: string): Promise<void> {
    return this.templates.remove(auth, id);
  }
}

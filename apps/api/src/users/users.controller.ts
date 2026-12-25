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
import { type TeamMember } from '@javob/shared';
import { Auth, type AuthContext, Roles } from '../auth/auth-context';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import {
  type CreateUserInput,
  createUserSchema,
  type UpdateUserInput,
  updateUserSchema,
} from './users.schemas';
import { UsersService } from './users.service';

/** /api/v1/users: the caller's team. Fine-grained rules live in users.policy.ts. */
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  list(@Auth() auth: AuthContext): Promise<TeamMember[]> {
    return this.users.list(auth);
  }

  @Post()
  @Roles('owner', 'admin')
  create(
    @Auth() auth: AuthContext,
    @Body(new ZodValidationPipe(createUserSchema)) body: CreateUserInput,
  ): Promise<TeamMember> {
    return this.users.create(auth, body);
  }

  @Patch(':id')
  update(
    @Auth() auth: AuthContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateUserSchema)) body: UpdateUserInput,
  ): Promise<TeamMember> {
    return this.users.update(auth, id, body);
  }

  @Delete(':id')
  @Roles('owner', 'admin')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Auth() auth: AuthContext, @Param('id') id: string): Promise<void> {
    return this.users.remove(auth, id);
  }
}

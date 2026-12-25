import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Patch } from '@nestjs/common';
import { type PlanUsage, type TeamSettings } from '@javob/shared';
import { Auth, type AuthContext, Roles } from '../auth/auth-context';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import {
  type DeleteCompanyInput,
  deleteCompanySchema,
  type UpdateTeamSettingsInput,
  updateTeamSettingsSchema,
} from './company.schemas';
import { CompanyService } from './company.service';

/** /api/v1/company: plan usage (everyone sees it), team settings (owners and admins change them). */
@Controller('company')
export class CompanyController {
  constructor(private readonly company: CompanyService) {}

  @Get('usage')
  usage(@Auth() auth: AuthContext): Promise<PlanUsage> {
    return this.company.usage(auth);
  }

  @Get('team-settings')
  teamSettings(@Auth() auth: AuthContext): Promise<TeamSettings> {
    return this.company.teamSettings(auth);
  }

  /** The owner deletes the company and all its data (spec: only the owner). */
  @Delete()
  @Roles('owner')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @Auth() auth: AuthContext,
    @Body(new ZodValidationPipe(deleteCompanySchema)) body: DeleteCompanyInput,
  ): Promise<void> {
    return this.company.remove(auth, body);
  }

  @Patch('team-settings')
  @Roles('owner', 'admin')
  updateTeamSettings(
    @Auth() auth: AuthContext,
    @Body(new ZodValidationPipe(updateTeamSettingsSchema)) body: UpdateTeamSettingsInput,
  ): Promise<TeamSettings> {
    return this.company.updateTeamSettings(auth, body);
  }
}

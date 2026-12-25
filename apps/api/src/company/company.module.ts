import { Module } from '@nestjs/common';
import { ChannelsModule } from '../channels/channels.module';
import { AssignmentModule } from '../team/team.module';
import { CompanyController } from './company.controller';
import { CompanyService } from './company.service';

@Module({
  imports: [AssignmentModule, ChannelsModule],
  controllers: [CompanyController],
  providers: [CompanyService],
})
export class CompanyModule {}

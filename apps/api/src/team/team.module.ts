import { Module } from '@nestjs/common';
import { AssignmentService } from './assignment.service';

/** Assignment for both processes (API and worker). Presence is global (PresenceModule). */
@Module({ providers: [AssignmentService], exports: [AssignmentService] })
export class AssignmentModule {}

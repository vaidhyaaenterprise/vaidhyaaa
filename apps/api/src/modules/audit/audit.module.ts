import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { JobInfrastructureModule } from '../../common/jobs/job-infrastructure.module';
import { DatabaseModule } from '../database/database.module';
import { DoctorActivityController } from './doctor-activity.controller';
import { DoctorActivityService } from './doctor-activity.service';
import { DoctorActivityInterceptor } from './doctor-activity.interceptor';
import { DoctorActivityRetentionController } from './doctor-activity-retention.controller';
import { DoctorActivityRetentionService } from './doctor-activity-retention.service';
import { PortalActivityController } from './portal-activity.controller';
import { PortalActivityService } from './portal-activity.service';
import { PortalActivityInterceptor } from './portal-activity.interceptor';

@Module({
  imports: [DatabaseModule, JobInfrastructureModule],
  controllers: [DoctorActivityController, DoctorActivityRetentionController, PortalActivityController],
  providers: [DoctorActivityService, DoctorActivityRetentionService, PortalActivityService,
    { provide: APP_INTERCEPTOR, useClass: DoctorActivityInterceptor },
    { provide: APP_INTERCEPTOR, useClass: PortalActivityInterceptor }],
  exports: [DoctorActivityService, PortalActivityService],
})
export class AuditModule {}

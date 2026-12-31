import { Module } from '@nestjs/common';

import { NotificationModule } from '../notification/notification.module';
import { NotificationSchedulerController } from '../notification/notification-scheduler.controller';
import { ClinicSetupModule } from '../clinic-setup/clinic-setup.module';
import { SlotsModule } from '../slots/slots.module';
import { CallInboxModule } from '../call-inbox/call-inbox.module';
import { AppointmentModule } from '../appointment/appointment.module';

@Module({
  imports: [NotificationModule, ClinicSetupModule, SlotsModule, CallInboxModule, AppointmentModule],
  controllers: [NotificationSchedulerController],
  exports: [NotificationModule, SlotsModule],
})
export class JobsModule {}

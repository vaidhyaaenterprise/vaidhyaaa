import { Module, forwardRef } from '@nestjs/common';

import { AdaptersModule } from '../../common/adapters/adapters.module';
import { JobInfrastructureModule } from '../../common/jobs/job-infrastructure.module';
import { DatabaseModule } from '../database/database.module';
import { KnowledgeModule } from '../knowledge/knowledge.module';
import { EmailModule } from '../email/email.module';

import {
  DailyClinicReportStubService,
  KnowledgeDocxParserService,
  KnowledgeUploadService,
} from './background-job-handlers.service';
import { NotificationDeliveryService } from './notification-delivery.service';
import { NotificationJobsRegistrar } from './notification-jobs.registrar';
import { NotificationOutboxService } from './notification-outbox.service';
import { RecordingCleanupService } from './recording-cleanup.service';
import { TranscriptCleanupService } from './transcript-cleanup.service';
import { AppointmentWhatsAppService } from './appointment-whatsapp.service';
import { NotificationSchedulerService } from './notification-scheduler.service';
import { NotificationSchedulerController } from './notification-scheduler.controller';
import { NotificationPreferencesService } from './notification-preferences.service';
import { NotificationPreferencesController } from './notification-preferences.controller';
import { AppAnnouncementsService } from './app-announcements.service';
import { AppAnnouncementsController } from './app-announcements.controller';
import { EvolutionWebhookService } from './evolution-webhook.service';
import { EvolutionWebhookController } from './evolution-webhook.controller';
import { UserManagementEmailService } from './user-management-email.service';

@Module({
  imports: [
    DatabaseModule,
    AdaptersModule,
    JobInfrastructureModule,
    EmailModule,
    forwardRef(() => KnowledgeModule),
  ],
  controllers: [
    EvolutionWebhookController,
    NotificationSchedulerController,
    NotificationPreferencesController,
    AppAnnouncementsController,
  ],
  providers: [
    UserManagementEmailService,
    EvolutionWebhookService,
    AppointmentWhatsAppService,
    NotificationSchedulerService,
    NotificationPreferencesService,
    AppAnnouncementsService,
    NotificationOutboxService,
    NotificationDeliveryService,
    RecordingCleanupService,
    TranscriptCleanupService,
    KnowledgeDocxParserService,
    KnowledgeUploadService,
    DailyClinicReportStubService,
    NotificationJobsRegistrar,
  ],
  exports: [
    UserManagementEmailService,
    AppointmentWhatsAppService,
    NotificationSchedulerService,
    NotificationOutboxService,
    NotificationDeliveryService,
    NotificationJobsRegistrar,
    KnowledgeUploadService,
    RecordingCleanupService,
    TranscriptCleanupService,
  ],
})
export class NotificationModule {}
